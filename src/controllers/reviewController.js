import { Review } from "../models/Review.js";
import { Order } from "../models/Order.js";
import { Listing } from "../models/Listing.js";

export async function createReview(req, res, next) {
  try {
    const { orderId, rating, comment = "" } = req.body;
    const numericRating = Number(rating);

    if (!orderId || !numericRating || numericRating < 1 || numericRating > 5) {
      return res.status(400).json({ message: "Valid orderId and rating (1-5) required" });
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    if (String(order.buyer) !== String(req.user._id)) {
      return res.status(403).json({ message: "Only the buyer can review this order" });
    }

    if (order.orderStatus !== "delivered") {
      return res.status(400).json({ message: "Review is allowed only after delivery" });
    }

    const existing = await Review.findOne({
      listing: order.listing,
      reviewer: req.user._id,
    });
    if (existing) {
      return res.status(409).json({ message: "You already reviewed this listing" });
    }

    const review = await Review.create({
      listing: order.listing,
      reviewer: req.user._id,
      rating: numericRating,
      comment: comment.trim(),
    });

    const stats = await Review.aggregate([
      { $match: { listing: order.listing } },
      {
        $group: {
          _id: "$listing",
          ratingAvg: { $avg: "$rating" },
          reviewCount: { $sum: 1 },
        },
      },
    ]);

    if (stats[0]) {
      await Listing.findByIdAndUpdate(order.listing, {
        ratingAvg: Number(stats[0].ratingAvg.toFixed(1)),
        reviewCount: stats[0].reviewCount,
      });
    }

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
    const reviews = await Review.find({ listing: req.params.listingId })
      .populate("reviewer", "name image")
      .sort({ createdAt: -1 })
      .lean();
    res.json({ reviews });
  } catch (err) {
    next(err);
  }
}