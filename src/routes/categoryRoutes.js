import { Router } from "express";
import { Category } from "../models/Category.js";

const router = Router();

const JUNK_NAME_PATTERNS = [
  /\bconsectetur\b/i,
  /\bconsequatur\b/i,
  /\bcorporis\b/i,
  /\bnostrud\b/i,
  /\bquod\b/i,
  /\bvelit\b/i,
  /\blorem\b/i,
  /\bipsum\b/i,
];

function isJunkCategoryName(name = "") {
  const trimmed = String(name || "").trim();
  if (!trimmed) return true;
  return JUNK_NAME_PATTERNS.some((rx) => rx.test(trimmed));
}

router.get("/", async (req, res, next) => {
  try {
    const includeRaw = req.query.includeRaw === "true";
    const query = includeRaw ? {} : { isActive: { $ne: false } };

    const rawCategories = await Category.find(query).sort({ name: 1 }).lean();
    const categories = includeRaw
      ? rawCategories
      : rawCategories.filter((cat) => !isJunkCategoryName(cat?.name));

    res.json({ categories });
  } catch (err) {
    next(err);
  }
});

export default router;