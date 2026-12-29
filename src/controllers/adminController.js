import { SellerApplication } from "../models/SellerApplication.js";
import { User } from "../models/User.js";
import { Listing } from "../models/Listing.js";
import { Order } from "../models/Order.js";
import { Payment } from "../models/Payment.js";
import { Category } from "../models/Category.js";
import { Review } from "../models/Review.js";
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
    if (req.query.status && req.query.status !== "all") {
      filter.status = req.query.status;
    }

    const applications = await SellerApplication.find(filter)
      .populate("user", "name email role sellerStatus isBanned banReason")
      .sort({ createdAt: -1 })
      .lean();

    res.json({ applications });
  } catch (err) {
    next(err);
  }
}

export async function getAdminUsers(req, res, next) {
  try {
    const users = await User.find()
      .select("-__v")
      .sort({ createdAt: -1 })
      .lean();

    res.json({ users });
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
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const target = await User.findById(req.params.id);
    if (!target) {
      return res.status(404).json({ message: "User not found" });
    }

    if (target.role === "admin") {
      return res
        .status(403)
        .json({ message: "Cannot ban an admin account" });
    }

    const nextBanned =
      typeof body.isBanned === "boolean" ? body.isBanned : !target.isBanned;

    target.isBanned = nextBanned;
    target.bannedAt = nextBanned ? new Date() : null;
    target.banReason = nextBanned
      ? String(body.reason || body.banReason || "Blocked by admin").trim()
      : "";

    await target.save();

    const safeUser = target.toObject();
    delete safeUser.__v;

    res.json({ user: safeUser });
  } catch (err) {
    next(err);
  }
}

export async function promoteUserToSeller(req, res, next) {
  try {
    const target = await User.findById(req.params.id);
    if (!target) {
      return res.status(404).json({ message: "User not found" });
    }

    if (target.role === "admin") {
      return res
        .status(400)
        .json({ message: "Admin account cannot be converted to seller" });
    }

    target.role = "seller";
    target.sellerStatus = "approved";
    target.isVerifiedSeller = true;
    if (!target.shopName) {
      target.shopName = `${target.name || "Seller"}'s Shop`;
    }
    await target.save();

    await SellerApplication.findOneAndUpdate(
      { user: target._id },
      {
        status: "approved",
        adminNote: "Promoted directly by admin",
        reviewedBy: req.user._id,
        reviewedAt: new Date(),
      },
      { upsert: true }
    );

    const safeUser = target.toObject();
    delete safeUser.__v;

    res.json({ user: safeUser });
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

export async function getAdminOrders(req, res, next) {
  try {
    const filter = {};
    if (req.query.status && req.query.status !== "all") {
      filter.orderStatus = req.query.status;
    }
    const orders = await Order.find(filter)
      .populate("listing", "title price")
      .populate("buyer", "name email")
      .populate("seller", "name shopName")
      .sort({ createdAt: -1 })
      .lean();
    res.json({ orders });
  } catch (err) {
    next(err);
  }
}

export async function refundAdminOrder(req, res, next) {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }
    if (order.paymentStatus !== "paid") {
      return res
        .status(400)
        .json({ message: "Only paid orders can be marked as refunded" });
    }

    order.paymentStatus = "refunded";
    order.orderStatus = "refunded";
    await order.save();

    await Payment.findOneAndUpdate(
      { order: order._id },
      { status: "refunded" }
    );

    res.json({ order });
  } catch (err) {
    next(err);
  }
}

export async function getAdminTransactions(req, res, next) {
  try {
    const filter = {};
    if (req.query.status && req.query.status !== "all") {
      filter.status = req.query.status;
    }
    const transactions = await Payment.find(filter)
      .populate("order", "totalAmount orderStatus paymentStatus")
      .populate("buyer", "name email")
      .sort({ createdAt: -1 })
      .lean();
    res.json({ transactions });
  } catch (err) {
    next(err);
  }
}

export async function getAdminReviews(req, res, next) {
  try {
    const filter = {};
    if (req.query.rating && req.query.rating !== "all") {
      filter.rating = Number(req.query.rating);
    }
    const reviews = await Review.find(filter)
      .populate("listing", "title")
      .populate("reviewer", "name email")
      .sort({ createdAt: -1 })
      .lean();
    res.json({ reviews });
  } catch (err) {
    next(err);
  }
}

export async function deleteAdminReview(req, res, next) {
  try {
    const deleted = await Review.findByIdAndDelete(req.params.id);
    if (!deleted) {
      return res.status(404).json({ message: "Review not found" });
    }

    const stats = await Review.aggregate([
      { $match: { listing: deleted.listing } },
      {
        $group: {
          _id: "$listing",
          ratingAvg: { $avg: "$rating" },
          reviewCount: { $sum: 1 },
        },
      },
    ]);

    await Listing.findByIdAndUpdate(deleted.listing, {
      ratingAvg: stats[0] ? Number(stats[0].ratingAvg.toFixed(1)) : 0,
      reviewCount: stats[0]?.reviewCount || 0,
    });

    res.json({ deleted: true });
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
      const [
        stats,
        orders,
        payments,
        applications,
        paidOrderAgg,
        succeededPayAgg,
      ] = await Promise.all([
        getAdminStats(),
        Order.find().sort({ createdAt: -1 }).limit(20).lean(),
        Payment.find().sort({ createdAt: -1 }).limit(20).lean(),
        SellerApplication.find()
          .populate("user", "name email role")
          .sort({ createdAt: -1 })
          .lean(),
        Order.aggregate([
          { $match: { paymentStatus: "paid" } },
          { $group: { _id: null, total: { $sum: "$totalAmount" } } },
        ]),
        Payment.aggregate([
          { $match: { status: "succeeded" } },
          { $group: { _id: null, total: { $sum: "$amount" } } },
        ]),
      ]);

      const fallbackRevenue =
        paidOrderAgg?.[0]?.total ?? succeededPayAgg?.[0]?.total ?? 0;

      const resolvedRevenue =
        stats?.orderSummary?.totalRevenue ??
        stats?.totalRevenue ??
        stats?.revenue ??
        stats?.totalSales ??
        fallbackRevenue;

      const mergedStats = {
        ...(stats && typeof stats === "object" ? stats : {}),
        orderSummary: {
          totalOrders: stats?.orderSummary?.totalOrders ?? orders.length,
          totalRevenue: resolvedRevenue,
        },
        totalRevenue: resolvedRevenue,
      };

      return res.json({
        stats: mergedStats,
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