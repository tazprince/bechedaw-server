import mongoose from "mongoose";
import { User } from "../models/User.js";
import { Listing } from "../models/Listing.js";
import { Order } from "../models/Order.js";
import { SellerApplication } from "../models/SellerApplication.js";

export async function getUserStats(userId) {
  const oid = new mongoose.Types.ObjectId(userId);

  const [orderSummary, userDoc] = await Promise.all([
    Order.aggregate([
      { $match: { buyer: oid } },
      {
        $group: {
          _id: null,
          totalOrders: { $sum: 1 },
          totalSpent: {
            $sum: {
              $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$totalAmount", 0],
            },
          },
          deliveredOrders: {
            $sum: { $cond: [{ $eq: ["$orderStatus", "delivered"] }, 1, 0] },
          },
        },
      },
      {
        $project: {
          _id: 0,
          totalOrders: 1,
          totalSpent: 1,
          deliveredOrders: 1,
        },
      },
    ]),
    User.findById(oid).select("wishlist").lean(),
  ]);

  return {
    totalOrders: orderSummary[0]?.totalOrders || 0,
    totalSpent: orderSummary[0]?.totalSpent || 0,
    deliveredOrders: orderSummary[0]?.deliveredOrders || 0,
    wishlistCount: userDoc?.wishlist?.length || 0,
  };
}

export async function getSellerStats(sellerId) {
  const oid = new mongoose.Types.ObjectId(sellerId);

  const [listingStatusDist, salesSummary, monthlyRevenue] = await Promise.all([
    Listing.aggregate([
      { $match: { seller: oid } },
      { $group: { _id: "$status", count: { $sum: 1 } } },
      { $project: { _id: 0, status: "$_id", count: 1 } },
    ]),
    Order.aggregate([
      { $match: { seller: oid } },
      {
        $group: {
          _id: null,
          totalOrdersReceived: { $sum: 1 },
          totalRevenue: {
            $sum: {
              $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$totalAmount", 0],
            },
          },
          pendingShipments: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$paymentStatus", "paid"] },
                    { $in: ["$orderStatus", ["placed", "processing"]] },
                  ],
                },
                1,
                0,
              ],
            },
          },
        },
      },
      {
        $project: {
          _id: 0,
          totalOrdersReceived: 1,
          totalRevenue: 1,
          pendingShipments: 1,
        },
      },
    ]),
    Order.aggregate([
      { $match: { seller: oid, paymentStatus: "paid" } },
      {
        $group: {
          _id: {
            year: { $year: "$createdAt" },
            month: { $month: "$createdAt" },
          },
          revenue: { $sum: "$totalAmount" },
          orders: { $sum: 1 },
        },
      },
      { $sort: { "_id.year": 1, "_id.month": 1 } },
      {
        $project: {
          _id: 0,
          year: "$_id.year",
          month: "$_id.month",
          revenue: 1,
          orders: 1,
        },
      },
    ]),
  ]);

  return {
    listingStatusDist,
    summary: salesSummary[0] || {
      totalOrdersReceived: 0,
      totalRevenue: 0,
      pendingShipments: 0,
    },
    monthlyRevenue,
  };
}

export async function getAdminStats() {
  const [
    userAgg,
    sellerAppAgg,
    listingStatusDist,
    popularCategories,
    orderStats,
    monthlyTrends,
    monthlyListingTrends,
  ] = await Promise.all([
    User.aggregate([
      {
        $facet: {
          byRole: [
            { $group: { _id: "$role", count: { $sum: 1 } } },
            { $project: { _id: 0, role: "$_id", count: 1 } },
          ],
          total: [{ $count: "totalUsers" }],
        },
      },
    ]),
    SellerApplication.aggregate([
      {
        $group: {
          _id: "$status",
          count: { $sum: 1 },
        },
      },
      { $project: { _id: 0, status: "$_id", count: 1 } },
    ]),
    Listing.aggregate([
      { $group: { _id: "$status", count: { $sum: 1 } } },
      { $project: { _id: 0, status: "$_id", count: 1 } },
    ]),
    Listing.aggregate([
      { $group: { _id: "$category", listingCount: { $sum: 1 } } },
      {
        $lookup: {
          from: "categories",
          localField: "_id",
          foreignField: "_id",
          as: "categoryInfo",
        },
      },
      { $unwind: { path: "$categoryInfo", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          _id: 0,
          categoryId: "$_id",
          name: { $ifNull: ["$categoryInfo.name", "Uncategorized"] },
          listingCount: 1,
        },
      },
      { $sort: { listingCount: -1 } },
      { $limit: 6 },
    ]),
    Order.aggregate([
      {
        $group: {
          _id: null,
          totalOrders: { $sum: 1 },
          totalRevenue: {
            $sum: {
              $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$totalAmount", 0],
            },
          },
        },
      },
      { $project: { _id: 0, totalOrders: 1, totalRevenue: 1 } },
    ]),
    Order.aggregate([
      {
        $group: {
          _id: {
            year: { $year: "$createdAt" },
            month: { $month: "$createdAt" },
          },
          orders: { $sum: 1 },
          revenue: {
            $sum: {
              $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$totalAmount", 0],
            },
          },
        },
      },
      { $sort: { "_id.year": 1, "_id.month": 1 } },
      {
        $project: {
          _id: 0,
          year: "$_id.year",
          month: "$_id.month",
          orders: 1,
          revenue: 1,
        },
      },
    ]),
    Listing.aggregate([
      {
        $group: {
          _id: {
            year: { $year: "$createdAt" },
            month: { $month: "$createdAt" },
          },
          listings: { $sum: 1 },
        },
      },
      { $sort: { "_id.year": 1, "_id.month": 1 } },
      {
        $project: {
          _id: 0,
          year: "$_id.year",
          month: "$_id.month",
          listings: 1,
        },
      },
    ]),
  ]);

  const userCounts = userAgg?.[0]?.byRole || [];
  const totalUsers = userAgg?.[0]?.total?.[0]?.totalUsers || 0;

  const pendingSellers =
    sellerAppAgg.find((s) => s.status === "pending")?.count || 0;
  const approvedSellers =
    sellerAppAgg.find((s) => s.status === "approved")?.count || 0;

  const listingMap = Object.fromEntries(
    listingStatusDist.map((item) => [item.status, item.count])
  );
  const totalListings = listingStatusDist.reduce(
    (sum, item) => sum + (item.count || 0),
    0
  );

  const orderSummary = orderStats[0] || { totalOrders: 0, totalRevenue: 0 };

  return {
    totalUsers,
    userCounts,
    sellerSummary: {
      pending: pendingSellers,
      approved: approvedSellers,
      total: pendingSellers + approvedSellers,
    },
    listingSummary: {
      total: totalListings,
      active: listingMap.active || listingMap.approved || 0,
      pending: listingMap.pending || 0,
      sold: listingMap.sold || 0,
    },
    listingStatusDist,
    popularCategories,
    orderSummary,
    totalRevenue: orderSummary.totalRevenue || 0,
    monthlyTrends,
    monthlyListingTrends,
    pendingSellerApps: pendingSellers,
    pendingSellers,
  };
}