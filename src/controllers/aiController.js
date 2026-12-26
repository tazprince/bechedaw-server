import { getGeminiClient } from "../config/gemini.js";
import { Listing } from "../models/Listing.js";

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

    const filter = { status: { $in: ["active", "approved"] } };
    if (budgetBDT) filter.price = { $lte: Number(budgetBDT) };

    const candidates = await Listing.find(filter)
      .select("title slug price condition location")
      .limit(8)
      .lean();

    const ai = getGeminiClient();
    if (!ai) {
      return res.status(200).json({
        reply:
          "AI key সেট নেই, তবে বাজেট/ক্যাটাগরি অনুযায়ী নিচের লিস্টিংগুলো দেখতে পারেন।",
        recommendations: candidates.slice(0, 4),
      });
    }

    const prompt = `You are Bechedaw.com's helpful marketplace assistant. Reply briefly in Bangla or English matching the user's language.
User query: ${message.trim()}
Budget BDT: ${budgetBDT || "any"}
Available listings JSON: ${JSON.stringify(candidates)}`;

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: prompt,
    });

    return res.json({
      reply: response.text?.trim() || "",
      recommendations: candidates.slice(0, 4),
    });
  } catch (err) {
    next(err);
  }
}
