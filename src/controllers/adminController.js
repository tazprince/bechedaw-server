import { SellerApplication } from "../models/SellerApplication.js";
import { User } from "../models/User.js";
import { Listing } from "../models/Listing.js";
import { Order } from "../models/Order.js";
import { Payment } from "../models/Payment.js";
import { Category } from "../models/Category.js";
import {
  getAdminStats,
  getSellerStats,
  getUserStats,
} from "../pipelines/statsPipelines.js";

export async function applyForSeller(req, res, next) {
  try {
    const shopName = (req.body.shopName || req.body.businessName || "").trim();
    const phone = (req.body.phone || req.user?.phone || "N/A").trim();
    const businessType = req.body.businessType || "individual";
    const nidOrLicense = (req.body.nidOrLicense || "").trim();
    const reason = (
      req.body.reason ||
      req.body.businessDescription ||
      ""
    ).trim();

    if (!shopName) {
      return res.status(400).json({ message: "shopName is required" });
    }

    const existing = await SellerApplication.findOne({ user: req.user._id });
    if (existing && existing.status === "pending") {
      return res.status(409).json({
        message: "Application already pending",
        application: existing,
      });
    }

    const application = await SellerApplication.findOneAndUpdate(
      { user: req.user._id },
      {
        shopName,
        businessType,
        phone,
        nidOrLicense,
        reason,
        status: "pending",
        adminNote: "",
      },
      { upsert: true, returnDocument: "after" }
    );

    res.status(201).json({ application });
  } catch (err) {
    next(err);
  }
}

export async function getMySellerApplication(req, res, next) {
  try {
    const application = await SellerApplication.findOne({
      user: req.user._id,
    }).lean();
    res.json({ application: application || null });
  } catch (err) {
    next(err);
  }
}

export async function getSellerApplications(req, res, next) {
  try {
    const filter = {};
    if (req.query.status) filter.status = req.query.status;

    const applications = await SellerApplication.find(filter)
      .populate("user", "name email role sellerStatus")
      .sort({ createdAt: -1 })
      .lean();

    res.json({ applications });
  } catch (err) {
    next(err);
  }
}

export async function getAdminListings(req, res, next) {
  try {
    const listings = await Listing.find()
      .populate("seller", "name email shopName")
      .sort({ createdAt: -1 })
      .lean();

    res.json({ listings });
  } catch (err) {
    next(err);
  }
}

export async function reviewSellerApplication(req, res, next) {
  try {
    const { status, adminNote = "" } = req.body;
    if (!["approved", "rejected"].includes(status)) {
      return res
        .status(400)
        .json({ message: "status must be approved or rejected" });
    }

    const appDoc = await SellerApplication.findByIdAndUpdate(
      req.params.id,
      {
        status,
        adminNote,
        reviewedBy: req.user._id,
        reviewedAt: new Date(),
      },
      { returnDocument: "after" }
    );

    if (!appDoc) {
      return res.status(404).json({ message: "Application not found" });
    }

    if (status === "approved") {
      await User.findByIdAndUpdate(appDoc.user, {
        role: "seller",
        isVerifiedSeller: true,
        sellerStatus: "approved",
        shopName: appDoc.shopName,
      });
    } else {
      await User.findByIdAndUpdate(appDoc.user, {
        sellerStatus: "rejected",
        isVerifiedSeller: false,
      });
    }

    res.json({ application: appDoc });
  } catch (err) {
    next(err);
  }
}

export async function toggleBanUser(req, res, next) {
  try {
    const { isBanned } = req.body;
    const user = await User.findByIdAndUpdate(
      req.params.id,
      { isBanned: Boolean(isBanned) },
      { returnDocument: "after" }
    ).select("-__v");

    if (!user) return res.status(404).json({ message: "User not found" });
    res.json({ user });
  } catch (err) {
    next(err);
  }
}

export async function moderateListing(req, res, next) {
  try {
    const { status, isFeatured } = req.body;
    const update = {};
    if (status) update.status = status;
    if (typeof isFeatured === "boolean") update.isFeatured = isFeatured;

    const listing = await Listing.findByIdAndUpdate(req.params.id, update, {
      returnDocument: "after",
    });
    if (!listing) return res.status(404).json({ message: "Listing not found" });
    res.json({ listing });
  } catch (err) {
    next(err);
  }
}

export async function deleteCategorySafe(req, res, next) {
  try {
    const linkedCount = await Listing.countDocuments({ category: req.params.id });
    if (linkedCount > 0) {
      return res.status(409).json({
        message: "Cannot delete category with existing listings",
        linkedCount,
      });
    }
    const deleted = await Category.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ message: "Category not found" });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
}

export async function getDashboardStats(req, res, next) {
  try {
    if (req.user.role === "admin") {
      const [stats, orders, payments, applications] = await Promise.all([
        getAdminStats(),
        Order.find().sort({ createdAt: -1 }).limit(20).lean(),
        Payment.find().sort({ createdAt: -1 }).limit(20).lean(),
        SellerApplication.find()
          .populate("user", "name email role")
          .sort({ createdAt: -1 })
          .lean(),
      ]);
      return res.json({
        stats,
        recentOrders: orders,
        recentPayments: payments,
        applications,
      });
    }
    if (req.user.role === "seller") {
      const stats = await getSellerStats(req.user._id);
      return res.json({ stats });
    }
    const stats = await getUserStats(req.user._id);
    return res.json({ stats });
  } catch (err) {
    next(err);
  }
}