import { Router } from "express";
import mongoose from "mongoose";
import { Category } from "../models/Category.js";
import { verifyJWT, requireRole } from "../middleware/authMiddleware.js";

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

function toBaseSlug(name = "") {
  return (
    String(name || "")
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "") || `category-${Date.now().toString(36)}`
  );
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

router.post("/", verifyJWT, requireRole("admin"), async (req, res, next) => {
  try {
    const name = String(req.body?.name || "").trim();
    const description = String(req.body?.description || "").trim();
    const icon = String(req.body?.icon || "Tag").trim() || "Tag";

    if (!name) {
      return res.status(400).json({ message: "Category name is required" });
    }

    const baseSlug = toBaseSlug(name);
    const existing = await Category.findOne({
      $or: [{ name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") }, { slug: baseSlug }],
    });

    if (existing) {
      existing.name = name;
      existing.description = description || existing.description;
      existing.icon = icon;
      existing.isActive = true;
      await existing.save();
      return res.status(200).json({ category: existing });
    }

    const category = await Category.create({
      name,
      slug: baseSlug,
      description,
      icon,
      isActive: true,
    });

    return res.status(201).json({ category });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({ message: "Category already exists" });
    }
    next(err);
  }
});

router.patch("/:id", verifyJWT, requireRole("admin"), async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid category id" });
    }

    const category = await Category.findById(id);
    if (!category) {
      return res.status(404).json({ message: "Category not found" });
    }

    if (req.body?.name !== undefined) {
      const nextName = String(req.body.name).trim();
      if (!nextName) {
        return res.status(400).json({ message: "Category name is required" });
      }
      category.name = nextName;
    }

    if (req.body?.description !== undefined) {
      category.description = String(req.body.description).trim();
    }

    if (req.body?.icon !== undefined) {
      category.icon = String(req.body.icon).trim() || "Tag";
    }

    if (req.body?.isActive !== undefined) {
      category.isActive = Boolean(req.body.isActive);
    }

    await category.save();
    return res.json({ category });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({ message: "Category name already in use" });
    }
    next(err);
  }
});

export default router;