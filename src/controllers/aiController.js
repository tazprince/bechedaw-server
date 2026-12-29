import { getGeminiClient } from "../config/gemini.js";
import { Listing } from "../models/Listing.js";

function normalizeDigits(str) {
  const banglaMap = {
    "০": "0",
    "১": "1",
    "২": "2",
    "৩": "3",
    "৪": "4",
    "৫": "5",
    "৬": "6",
    "৭": "7",
    "৮": "8",
    "৯": "9",
  };
  return String(str || "").replace(/[০-৯]/g, (d) => banglaMap[d] || d);
}

function extractBudgetFromMessage(message, explicitBudget) {
  if (explicitBudget !== undefined && explicitBudget !== null && explicitBudget !== "") {
    const num = Number(explicitBudget);
    if (Number.isFinite(num) && num > 0) return num;
  }
  const normalized = normalizeDigits(message);
  const match = normalized.match(
    /(?:under|below|max|within|budget|বাজেট|মধ্যে|ভিতরে)\s*(?:bdt|tk|৳|টাকা)?\s*(\d[\d,]*)|(\d[\d,]*)\s*(?:bdt|tk|৳|টাকার?)/i
  );
  const raw = match?.[1] || match?.[2];
  if (!raw) return null;
  const parsed = Number(raw.replace(/,/g, ""));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function extractKeywords(message) {
  const stopWords = new Set([
    "i",
    "need",
    "want",
    "looking",
    "for",
    "a",
    "an",
    "the",
    "in",
    "under",
    "below",
    "bdt",
    "tk",
    "or",
    "and",
    "with",
    "used",
    "new",
    "refurbished",
    "like-new",
    "please",
    "show",
    "me",
    "হ্যালো",
    "আছে",
    "কি",
    "কী",
    "ভালো",
    "মধ্যে",
    "টাকার",
    "টাকা",
  ]);

  return normalizeDigits(message)
    .toLowerCase()
    .replace(/[^a-z0-9\u0980-\u09ff\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !stopWords.has(w));
}

function rankListings(listings, keywords, budgetBDT) {
  return [...listings]
    .map((item) => {
      const haystack = `${item.title || ""} ${item.condition || ""} ${
        item.location || ""
      } ${item.category?.name || ""}`.toLowerCase();
      const price = Number(item.price || 0);

      let score = 0;
      for (const kw of keywords) {
        if (haystack.includes(kw)) score += 10;
      }
      if (budgetBDT && price <= budgetBDT) score += 5;
      if (budgetBDT && price > budgetBDT) score -= 3;

      return { item, score, price };
    })
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.price - b.price;
    })
    .map((entry) => entry.item);
}

export async function generateListingDraft(req, res, next) {
  try {
    const {
      title,
      condition = "used",
      location = "Dhaka",
      notes = "",
    } = req.body;
    if (!title?.trim()) {
      return res.status(400).json({ message: "title is required" });
    }

    const ai = getGeminiClient();
    if (!ai) {
      return res.status(503).json({
        message: "GEMINI_API_KEY is not configured",
        fallback: {
          description:
            `${title.trim()} (${condition}) available in ${location}. ${notes}`.trim(),
          tags: [condition.toLowerCase(), location.toLowerCase()],
        },
      });
    }

    const prompt = `Create a concise marketplace listing draft in JSON only with keys: description (string), suggestedPriceBDT (number), tags (array of 3-5 short strings).
Item: ${title.trim()}
Condition: ${condition}
Location: ${location}
Notes: ${notes}`;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: prompt,
      config: { responseMimeType: "application/json" },
    });

    let draft;
    try {
      draft = JSON.parse(response.text || "{}");
    } catch {
      draft = { description: response.text?.trim() || "", tags: [] };
    }

    return res.json({ draft });
  } catch (err) {
    next(err);
  }
}

export async function shoppingAssistant(req, res, next) {
  try {
    const { message, budgetBDT } = req.body;
    if (!message?.trim()) {
      return res.status(400).json({ message: "message is required" });
    }

    const effectiveBudget = extractBudgetFromMessage(message, budgetBDT);
    const keywords = extractKeywords(message);

    const baseFilter = { status: { $in: ["active", "approved"] } };

    let candidates = await Listing.find(baseFilter)
      .populate("category", "name")
      .select("title slug price condition location category")
      .sort({ createdAt: -1 })
      .limit(40)
      .lean();

    if (effectiveBudget) {
      const withinBudget = candidates.filter(
        (item) => Number(item.price || 0) <= effectiveBudget
      );
      if (withinBudget.length) {
        candidates = withinBudget;
      }
    }

    const ranked = rankListings(candidates, keywords, effectiveBudget);
    const matched = ranked.filter((item) => {
      const haystack = `${item.title || ""} ${item.condition || ""} ${
        item.location || ""
      } ${item.category?.name || ""}`.toLowerCase();
      return keywords.some((kw) => haystack.includes(kw));
    });

    const contextListings = (matched.length ? matched : ranked).slice(0, 8);
    // Only surface recommendations when keywords match; otherwise keep empty to avoid unrelated chips
    const recommendations = matched.length ? matched.slice(0, 4) : [];

    const ai = getGeminiClient();
    if (!ai) {
      return res.status(200).json({
        reply:
          "AI key সেট নেই, তবে বাজেট/ক্যাটাগরি অনুযায়ী নিচের লিস্টিংগুলো দেখতে পারেন।",
        recommendations: recommendations.length ? recommendations : contextListings.slice(0, 4),
      });
    }

    const safeContext = contextListings.map((item) => ({
      title: item.title,
      slug: item.slug,
      price: item.price,
      condition: item.condition,
      location: item.location,
      category: item.category?.name || "General",
    }));

    const prompt = `You are Bechedaw.com's helpful marketplace assistant. Reply briefly in Bangla or English matching the user's language.
Do not invent listings, prices, or availability. Note location differences if a matching item is in another city.
User query: ${message.trim()}
Budget BDT: ${effectiveBudget || "any"}
Available listings JSON: ${JSON.stringify(safeContext)}`;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: prompt,
    });

    return res.json({
      reply: response.text?.trim() || "",
      recommendations,
    });
  } catch (err) {
    next(err);
  }
}