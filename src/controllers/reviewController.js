import mongoose from "mongoose";
import { Review } from "../models/Review.js";
import { Order } from "../models/Order.js";
import { Listing } from "../models/Listing.js";
import { User } from "../models/User.js";

async function recalculateListingRatings(listingId, sellerId) {
  const listingObjectId = new mongoose.Types.ObjectId(listingId);

  const stats = await Review.aggregate([
    { $match: { listing: listingObjectId } },
    {
      $group: {
        _id: "$listing",
        ratingAvg: { $avg: "$rating" },
        reviewCount: { $sum: 1 },
      },
    },
  ]);

  const stat = stats[0] || { ratingAvg: 0, reviewCount: 0 };
  const roundedAvg = Number((stat.ratingAvg || 0).toFixed(1));

  await Listing.findByIdAndUpdate(listingId, {
    ratingAvg: roundedAvg,
    reviewCount: stat.reviewCount,
  }).catch(() => {});

  if (sellerId && mongoose.isValidObjectId(sellerId)) {
    const sellerStats = await Review.aggregate([
      { $match: { seller: new mongoose.Types.ObjectId(sellerId) } },
      {
        $group: {
          _id: "$seller",
          ratingAvg: { $avg: "$rating" },
          reviewCount: { $sum: 1 },
        },
      },
    ]);

    const sStat = sellerStats[0] || { ratingAvg: 0, reviewCount: 0 };
    await User.findByIdAndUpdate(sellerId, {
      ratingAvg: Number((sStat.ratingAvg || 0).toFixed(1)),
      reviewCount: sStat.reviewCount,
    }).catch(() => {});
  }
}

export async function createReview(req, res, next) {
  try {
    const { orderId, rating, comment = "" } = req.body;
    const numericRating = Number(rating);

    if (
      !orderId ||
      !mongoose.isValidObjectId(orderId) ||
      !numericRating ||
      numericRating < 1 ||
      numericRating > 5
    ) {
      return res
        .status(400)
        .json({ message: "Valid orderId and rating (1-5) required" });
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    if (String(order.buyer) !== String(req.user._id)) {
      return res
        .status(403)
        .json({ message: "Only the buyer can review this order" });
    }

    if (order.orderStatus !== "delivered") {
      return res
        .status(400)
        .json({ message: "Review is allowed only after delivery" });
    }

    const existing = await Review.findOne({
      listing: order.listing,
      reviewer: req.user._id,
    });
    if (existing) {
      return res
        .status(409)
        .json({ message: "You already reviewed this listing" });
    }

    const review = await Review.create({
      order: order._id,
      seller: order.seller,
      listing: order.listing,
      reviewer: req.user._id,
      rating: numericRating,
      comment: String(comment).trim(),
    });

    await Order.findByIdAndUpdate(order._id, { $set: { hasReview: true } }).catch(
      () => {}
    );

    await recalculateListingRatings(order.listing, order.seller);

    return res.status(201).json({ review });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({ message: "Duplicate review not allowed" });
    }
    next(err);
  }
}

export async function getListingReviews(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.listingId)) {
      return res.status(400).json({ message: "Invalid listingId" });
    }

    const reviews = await Review.find({ listing: req.params.listingId })
      .populate("reviewer", "name image")
      .sort({ createdAt: -1 })
      .lean();
    res.json({ reviews });
  } catch (err) {
    next(err);
  }
}

export async function getMyReviews(req, res, next) {
  try {
    const reviews = await Review.find({ reviewer: req.user._id })
      .populate("listing", "title slug images price")
      .populate("seller", "name businessName shopName")
      .sort({ createdAt: -1 })
      .lean();
    res.json({ reviews });
  } catch (err) {
    next(err);
  }
}

export async function getAllReviewsAdmin(req, res, next) {
  try {
    const reviews = await Review.find({})
      .populate("listing", "title")
      .populate("reviewer", "name email")
      .populate("seller", "name businessName shopName")
      .sort({ createdAt: -1 })
      .lean();
    res.json({ reviews });
  } catch (err) {
    next(err);
  }
}

export async function deleteReviewAdmin(req, res, next) {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: "Invalid review id" });
    }

    const review = await Review.findByIdAndDelete(req.params.id);
    if (!review) {
      return res.status(404).json({ message: "Review not found" });
    }

    await Order.findOneAndUpdate(
      { listing: review.listing, buyer: review.reviewer },
      { $set: { hasReview: false } }
    ).catch(() => {});

    await recalculateListingRatings(review.listing, review.seller);
    res.json({ deleted: true, id: review._id });
  } catch (err) {
    next(err);
  }
}