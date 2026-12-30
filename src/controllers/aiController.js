import { getGeminiClient } from "../config/gemini.js";
import { Listing } from "../models/Listing.js";
import { Category } from "../models/Category.js";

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
  if (
    explicitBudget !== undefined &&
    explicitBudget !== null &&
    explicitBudget !== ""
  ) {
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

function sanitizeHistory(rawHistory) {
  if (!Array.isArray(rawHistory)) return [];
  return rawHistory
    .slice(-6)
    .map((m) => ({
      role: m?.role === "user" ? "user" : "assistant",
      text: String(m?.text || "").trim().slice(0, 600),
    }))
    .filter((m) => m.text.length > 0);
}

function isFaqOrPolicyQuery(message) {
  const q = String(message || "").toLowerCase();
  return /payment|pay|stripe|refund|review|rating|sell|seller|buy|order|condition|warranty|policy|faq|কিভাবে|পেমেন্ট|রিভিউ|বিক্রি|কিনব|কন্ডিশন/.test(
    q
  );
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
    const { message, budgetBDT, history } = req.body;
    if (!message?.trim()) {
      return res.status(400).json({ message: "message is required" });
    }

    const effectiveBudget = extractBudgetFromMessage(message, budgetBDT);
    const keywords = extractKeywords(message);
    const safeHistory = sanitizeHistory(history);
    const isFaq = isFaqOrPolicyQuery(message);

    const baseFilter = { status: { $in: ["active", "approved"] } };

    const [rawCandidates, categories] = await Promise.all([
      Listing.find(baseFilter)
        .populate("category", "name slug")
        .select("title slug price condition location category stock")
        .sort({ createdAt: -1 })
        .limit(50)
        .lean(),
      Category.find({ isActive: { $ne: false } })
        .select("name slug")
        .limit(20)
        .lean()
        .catch(() => []),
    ]);

    let candidates = rawCandidates;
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
    const recommendations =
      matched.length > 0
        ? matched.slice(0, 4)
        : !isFaq && effectiveBudget
          ? ranked.slice(0, 3)
          : [];

    const safeContext = contextListings.map((item) => ({
      id: String(item._id),
      title: item.title,
      slug: item.slug,
      price: item.price,
      condition: item.condition,
      location: item.location,
      category: item.category?.name || "General",
      inStock: Number(item.stock ?? 1) > 0,
    }));

    const categoryNames = categories.map((c) => c.name).filter(Boolean);

    const ai = getGeminiClient();
    if (!ai) {
      return res.status(200).json({
        reply: isFaq
          ? "Bechedaw-তে কন্ডিশন (new, like-new, used, refurbished), অর্ডার/পেমেন্ট, এবং রিভিউ সিস্টেম রয়েছে। বিস্তারিত জানতে প্রোডাক্ট পেজ ও ড্যাশবোর্ড দেখুন।"
          : "AI key সেট নেই, তবে বাজেট/ক্যাটাগরি অনুযায়ী নিচের লিস্টিংগুলো দেখতে পারেন।",
        recommendations: isFaq ? [] : recommendations,
        suggestedCategories: categoryNames.slice(0, 6),
      });
    }

    const historyBlock = safeHistory.length
      ? safeHistory
          .map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.text}`)
          .join("\n")
      : "None";

    const prompt = `You are Bechedaw Assistant, the official shopping assistant for Bechedaw.com.
Reply clearly and concisely in the user's language (Bangla, Banglish, or English).

STRICT GROUNDING RULES:
- Never invent listings, prices, stock availability, sellers, or URLs.
- Only recommend items present in Available listings JSON. If no exact match exists, say so honestly and suggest closest categories or budget adjustments.
- For platform questions, use these facts:
  * Valid listing conditions: new, like-new, used, refurbished.
  * Buying: browse listings, check condition & location, place order, complete checkout.
  * Selling: apply as a seller, get admin approval, create listings (pending admin review).
  * Payments & Refunds: online payments are tracked per order; refunds (when eligible) are handled via order/admin review.
  * Reviews: buyers can leave ratings and reviews on listings; abusive reviews can be moderated by admins.

Recent conversation:
${historyBlock}

User query: ${message.trim()}
Budget BDT: ${effectiveBudget || "any"}
Available categories: ${JSON.stringify(categoryNames)}
Available listings JSON: ${JSON.stringify(safeContext)}`;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: prompt,
    });

    return res.json({
      reply:
        response.text?.trim() ||
        "এই মুহূর্তে উত্তর তৈরি করা যায়নি, অনুগ্রহ করে আবার চেষ্টা করুন।",
      recommendations,
      suggestedCategories: categoryNames.slice(0, 6),
    });
  } catch (err) {
    next(err);
  }
}