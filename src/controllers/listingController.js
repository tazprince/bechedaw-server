import { Listing } from "../models/Listing.js";
import { Category } from "../models/Category.js";
import { Order } from "../models/Order.js";

function toSlug(text = "") {
  return `${text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")}-${Date.now().toString(36)}`;
}

export async function getListings(req, res, next) {
  try {
    const {
      q = "",
      category,
      condition,
      minPrice,
      maxPrice,
      sort = "newest",
      page = 1,
      limit = 12,
    } = req.query;

    const filter = { status: "active" };

    if (q.trim()) {
      filter.$text = { $search: q.trim() };
    }

    if (category) {
      const catDoc = await Category.findOne({
        $or: [{ slug: category }, ...(category.match(/^[0-9a-fA-F]{24}$/) ? [{ _id: category }] : [])],
      });
      if (catDoc) filter.category = catDoc._id;
    }

    if (condition) {
      filter.condition = condition;
    }

    if (minPrice || maxPrice) {
      filter.price = {};
      if (minPrice) filter.price.$gte = Number(minPrice);
      if (maxPrice) filter.price.$lte = Number(maxPrice);
    }

    const sortMap = {
      newest: { createdAt: -1 },
      price_asc: { price: 1 },
      price_desc: { price: -1 },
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
    const query = idOrSlug.match(/^[0-9a-fA-F]{24}$/)
      ? { _id: idOrSlug }
      : { slug: idOrSlug };

    const listing = await Listing.findOne(query)
      .populate("category", "name slug icon")
      .populate("seller", "name shopName bio isVerifiedSeller image");

    if (!listing) {
      return res.status(404).json({ message: "Listing not found" });
    }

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
      images = [],
      condition = "new",
      stock = 1,
      location = "Dhaka",
      tags = [],
    } = req.body;

    if (!title || !description || price === undefined || !category) {
      return res.status(400).json({ message: "Missing required fields" });
    }

    const listing = await Listing.create({
      title: title.trim(),
      slug: toSlug(title),
      description: description.trim(),
      price: Number(price),
      category,
      seller: req.user._id,
      images,
      condition,
      stock: Number(stock),
      location,
      tags: Array.isArray(tags) ? tags : [],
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

    const isOwner =
      String(listing.seller) === String(req.user._id);

    if (!isOwner && req.user.role !== "admin") {
      return res.status(403).json({ message: "Forbidden" });
    }

    const allowedFields = [
      "title",
      "description",
      "price",
      "category",
      "images",
      "condition",
      "stock",
      "location",
      "tags",
    ];

    for (const key of allowedFields) {
      if (req.body[key] !== undefined) {
        listing[key] =
          key === "price" || key === "stock"
            ? Number(req.body[key])
            : req.body[key];
      }
    }

    await listing.save();

    return res.json({ listing });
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

    const isOwner =
      String(listing.seller) === String(req.user._id);

    if (!isOwner && req.user.role !== "admin") {
      return res.status(403).json({ message: "Forbidden" });
    }

    const hasOrders = await Order.exists({
      listing: listing._id,
    });

    if (hasOrders) {
      listing.status = "archived";

      await listing.save();

      return res.json({
        archived: true,
        listing,
      });
    }

    await listing.deleteOne();

    return res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
}