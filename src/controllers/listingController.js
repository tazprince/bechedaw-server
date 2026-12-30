import mongoose from "mongoose";
import { Listing } from "../models/Listing.js";
import { Category } from "../models/Category.js";
import { Order } from "../models/Order.js";

const VALID_CONDITIONS = ["new", "like-new", "used", "refurbished"];

function normalizeCondition(rawCondition, fallback = "new") {
  const normalized = String(rawCondition || "")
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/g, "-");

  if (VALID_CONDITIONS.includes(normalized)) {
    return normalized;
  }

  if (normalized === "good" || normalized === "fair") {
    return "used";
  }

  return fallback;
}

function toSlug(text = "") {
  return `${text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")}-${Date.now().toString(36)}`;
}

function isValidObjectId(value = "") {
  return /^[0-9a-fA-F]{24}$/.test(String(value).trim());
}

function escapeRegex(value = "") {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function resolveCategoryId({ category, categoryId, categoryName }) {
  const rawId = categoryId || category;

  if (rawId && isValidObjectId(rawId)) {
    const existing = await Category.findById(rawId).select("_id");
    if (existing) return existing._id;
  }

  const lookupName = (
    categoryName ||
    (!isValidObjectId(rawId) ? rawId : "") ||
    ""
  )
    .toString()
    .trim();

  if (!lookupName) return null;

  const escaped = escapeRegex(lookupName);
  const found = await Category.findOne({
    $or: [
      { slug: lookupName.toLowerCase() },
      { name: new RegExp(`^${escaped}$`, "i") },
    ],
  }).select("_id");

  if (found) return found._id;

  const created = await Category.create({
    name: lookupName,
    slug: toSlug(lookupName),
    isActive: true,
  });

  return created._id;
}

export async function getListings(req, res, next) {
  try {
    const {
      q = "",
      location = "",
      category,
      condition,
      minPrice,
      maxPrice,
      sort = "newest",
      page = 1,
      limit = 12,
      mine,
    } = req.query;

    const filter = {};

    if (mine === "true") {
      if (!req.user?._id) {
        return res.status(401).json({ message: "Authentication required" });
      }
      filter.seller = req.user._id;
    } else {
      filter.status = { $in: ["active", "approved"] };
    }

    if (String(q || "").trim()) {
      const regex = new RegExp(escapeRegex(String(q).trim()), "i");
      filter.$or = [
        { title: regex },
        { description: regex },
        { location: regex },
        { tags: regex },
      ];
    }

    if (String(location || "").trim()) {
      filter.location = new RegExp(escapeRegex(String(location).trim()), "i");
    }

    if (category) {
      const catDoc = await Category.findOne({
        $or: [
          { slug: category },
          ...(isValidObjectId(category) ? [{ _id: category }] : []),
        ],
      });
      if (catDoc) filter.category = catDoc._id;
    }

    if (condition) {
      filter.condition = normalizeCondition(condition, condition);
    }

    const parsedMin =
      minPrice !== undefined && String(minPrice).trim() !== ""
        ? Number(minPrice)
        : NaN;
    const parsedMax =
      maxPrice !== undefined && String(maxPrice).trim() !== ""
        ? Number(maxPrice)
        : NaN;

    if (Number.isFinite(parsedMin) || Number.isFinite(parsedMax)) {
      filter.price = {};
      if (Number.isFinite(parsedMin)) filter.price.$gte = parsedMin;
      if (Number.isFinite(parsedMax)) filter.price.$lte = parsedMax;
    }

    const sortMap = {
      newest: { createdAt: -1 },
      price_asc: { price: 1 },
      price_desc: { price: -1 },
      views_desc: { views: -1, createdAt: -1 },
      rating: { ratingAvg: -1, reviewCount: -1 },
    };

    const pageNum = Math.max(1, Number(page) || 1);
    const limitNum = Math.min(50, Math.max(1, Number(limit) || 12));
    const skip = (pageNum - 1) * limitNum;

    const [items, total] = await Promise.all([
      Listing.find(filter)
        .populate("category", "name slug icon")
        .populate("seller", "name shopName isVerifiedSeller image")
        .sort(sortMap[sort] || sortMap.newest)
        .skip(skip)
        .limit(limitNum),
      Listing.countDocuments(filter),
    ]);

    res.json({
      items,
      listings: items,
      pagination: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum),
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getListingByIdOrSlug(req, res, next) {
  try {
    const { idOrSlug } = req.params;
    const query = isValidObjectId(idOrSlug)
      ? { _id: idOrSlug }
      : { slug: idOrSlug };

    const existing = await Listing.findOne(query).select("_id seller");
    if (!existing) {
      return res.status(404).json({ message: "Listing not found" });
    }

    const shouldIncrement =
      !req.user?._id || String(existing.seller) !== String(req.user._id);

    const listing = shouldIncrement
      ? await Listing.findByIdAndUpdate(
          existing._id,
          { $inc: { views: 1 } },
          { new: true }
        )
          .populate("category", "name slug icon")
          .populate("seller", "name shopName bio isVerifiedSeller image")
      : await Listing.findById(existing._id)
          .populate("category", "name slug icon")
          .populate("seller", "name shopName bio isVerifiedSeller image");

    res.json({ listing });
  } catch (err) {
    next(err);
  }
}

export async function createListing(req, res, next) {
  try {
    const {
      title,
      description,
      price,
      category,
      categoryId,
      categoryName,
      images = [],
      condition = "new",
      stock = 1,
      location = "Dhaka",
      tags = [],
    } = req.body;

    if (
      !title ||
      !description ||
      price === undefined ||
      Number.isNaN(Number(price))
    ) {
      return res.status(400).json({ message: "Missing required fields" });
    }

    const resolvedCategory = await resolveCategoryId({
      category,
      categoryId,
      categoryName,
    });

    if (!resolvedCategory) {
      return res.status(400).json({ message: "Missing required fields" });
    }

    const allowedStatuses = Listing.schema.path("status")?.enumValues || [];
    const initialStatus = allowedStatuses.includes("pending")
      ? "pending"
      : allowedStatuses.includes("draft")
        ? "draft"
        : undefined;

    const listing = await Listing.create({
      title: title.trim(),
      slug: toSlug(title),
      description: description.trim(),
      price: Number(price),
      category: resolvedCategory,
      seller: req.user._id,
      images: Array.isArray(images) ? images : [],
      condition: normalizeCondition(condition, "new"),
      stock: Number(stock) || 1,
      location: String(location || "Dhaka").trim(),
      tags: Array.isArray(tags) ? tags : [],
      ...(initialStatus ? { status: initialStatus } : {}),
    });

    res.status(201).json({ listing });
  } catch (err) {
    next(err);
  }
}

export async function updateListing(req, res, next) {
  try {
    const listing = await Listing.findById(req.params.id);

    if (!listing) {
      return res.status(404).json({ message: "Listing not found" });
    }

    const isOwner = String(listing.seller) === String(req.user._id);

    if (!isOwner && req.user.role !== "admin") {
      return res.status(403).json({ message: "Forbidden" });
    }

    const setPayload = {};
    const contentFields = [
      "title",
      "description",
      "price",
      "category",
      "images",
      "condition",
      "location",
      "tags",
    ];
    const allowedFields = [...contentFields, "stock"];

    let contentChanged = false;

    for (const key of allowedFields) {
      if (req.body[key] !== undefined) {
        if (key === "category" && isValidObjectId(req.body[key])) {
          const nextCat = new mongoose.Types.ObjectId(req.body[key]);
          if (String(listing.category) !== String(nextCat)) {
            contentChanged = true;
          }
          setPayload[key] = nextCat;
        } else if (key === "condition") {
          const nextCondition = normalizeCondition(
            req.body[key],
            listing.condition || "new"
          );
          if (listing.condition !== nextCondition) {
            contentChanged = true;
          }
          setPayload[key] = nextCondition;
        } else if (key === "price" || key === "stock") {
          const nextNum = Number(req.body[key]);
          if (contentFields.includes(key) && Number(listing[key]) !== nextNum) {
            contentChanged = true;
          }
          setPayload[key] = nextNum;
        } else {
          if (
            contentFields.includes(key) &&
            JSON.stringify(listing[key]) !== JSON.stringify(req.body[key])
          ) {
            contentChanged = true;
          }
          setPayload[key] = req.body[key];
        }
      }
    }

    const allowedStatuses = Listing.schema.path("status")?.enumValues || [];

    if (
      req.user.role !== "admin" &&
      contentChanged &&
      listing.status !== "archived"
    ) {
      if (allowedStatuses.includes("pending")) {
        setPayload.status = "pending";
      }
    } else if (
      allowedStatuses.length &&
      listing.status &&
      !allowedStatuses.includes(listing.status)
    ) {
      if (listing.status === "approved" && allowedStatuses.includes("active")) {
        setPayload.status = "active";
      } else {
        setPayload.status = allowedStatuses[0];
      }
    }

    const updated = await Listing.findByIdAndUpdate(
      req.params.id,
      { $set: setPayload },
      { new: true, runValidators: false }
    );

    return res.json({ listing: updated });
  } catch (err) {
    next(err);
  }
}

export async function deleteListingSafe(req, res, next) {
  try {
    const listing = await Listing.findById(req.params.id);

    if (!listing) {
      return res.status(404).json({ message: "Listing not found" });
    }

    const isOwner = String(listing.seller) === String(req.user._id);

    if (!isOwner && req.user.role !== "admin") {
      return res.status(403).json({ message: "Forbidden" });
    }

    const hasOrders = await Order.exists({
      listing: listing._id,
    });

    if (hasOrders) {
      const archived = await Listing.findByIdAndUpdate(
        req.params.id,
        { $set: { status: "archived" } },
        { new: true, runValidators: false }
      );

      return res.json({
        archived: true,
        listing: archived,
      });
    }

    await listing.deleteOne();

    return res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
}