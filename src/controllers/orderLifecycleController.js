import mongoose from "mongoose";
import { stripe } from "../config/stripe.js";
import { Order } from "../models/Order.js";
import { Payment } from "../models/Payment.js";
import { Listing } from "../models/Listing.js";

const ALLOWED_TRANSITIONS = {
  placed: ["processing", "cancelled"],
  processing: ["shipped", "cancelled"],
  shipped: ["delivered"],
  delivered: [],
  cancelled: [],
  refunded: [],
};

export async function updateOrderStatus(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid order id" });
    }

    const status = String(
      req.body?.status || req.body?.orderStatus || ""
    ).trim();
    const allowed = ["processing", "shipped", "delivered", "cancelled"];
    if (!allowed.includes(status)) {
      return res.status(400).json({ message: "Invalid order status" });
    }

    const order = await Order.findById(id);
    if (!order) return res.status(404).json({ message: "Order not found" });

    const uid = String(req.user._id);
    const isSeller = String(order.seller) === uid;
    const isBuyer = String(order.buyer) === uid;
    const isAdmin = req.user.role === "admin";

    if (status === "shipped" && !isSeller && !isAdmin) {
      return res
        .status(403)
        .json({ message: "Only seller or admin can mark shipped" });
    }

    if (status === "delivered" && !isBuyer && !isSeller && !isAdmin) {
      return res.status(403).json({ message: "Forbidden" });
    }

    if (status === "cancelled") {
      if (order.paymentStatus === "paid" && !isAdmin) {
        return res
          .status(400)
          .json({ message: "Paid orders require admin refund" });
      }
      if (!isBuyer && !isSeller && !isAdmin) {
        return res.status(403).json({ message: "Forbidden" });
      }
    }

    const nextAllowed = ALLOWED_TRANSITIONS[order.orderStatus] || [];
    if (!isAdmin && !nextAllowed.includes(status)) {
      return res.status(400).json({
        message: `Cannot transition order from ${order.orderStatus} to ${status}`,
      });
    }

    if (status === "shipped" && order.paymentStatus !== "paid") {
      return res.status(400).json({
        message: "Order must be paid before marking as shipped",
      });
    }

    order.orderStatus = status;
    if (status === "shipped" && !order.shippedAt) order.shippedAt = new Date();
    if (status === "delivered" && !order.deliveredAt) {
      order.deliveredAt = new Date();
    }
    if (status === "cancelled" && !order.cancelledAt) {
      order.cancelledAt = new Date();
    }
    await order.save();

    return res.json({ order });
  } catch (err) {
    next(err);
  }
}

export async function refundOrder(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: "Invalid order id" });
    }

    const order = await Order.findById(id);
    if (!order) return res.status(404).json({ message: "Order not found" });

    if (order.paymentStatus === "refunded") {
      return res.status(409).json({ message: "Order already refunded" });
    }

    if (order.paymentStatus !== "paid" || !order.stripePaymentIntentId) {
      return res
        .status(400)
        .json({ message: "Order is not eligible for Stripe refund" });
    }

    let refundId = `re_local_${order._id}`;
    let refundStatus = "succeeded";

    if (!String(order.stripePaymentIntentId).startsWith("pi_session_")) {
      const refund = await stripe.refunds.create({
        payment_intent: order.stripePaymentIntentId,
      });
      refundId = refund.id;
      refundStatus = refund.status;
    }

    order.paymentStatus = "refunded";
    order.orderStatus = "refunded";
    order.refundedAt = new Date();
    await order.save();

    if (order.listing) {
      await Listing.findByIdAndUpdate(order.listing, {
        $inc: { stock: order.quantity || 1 },
      }).catch(() => {});
    }

    await Payment.findOneAndUpdate(
      { order: order._id },
      {
        status: "refunded",
        rawMetadata: { refundId, status: refundStatus },
      }
    );

    return res.json({ refunded: true, refundId, order });
  } catch (err) {
    next(err);
  }
}