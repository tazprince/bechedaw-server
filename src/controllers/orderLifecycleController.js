import { stripe } from "../config/stripe.js";
import { Order } from "../models/Order.js";
import { Payment } from "../models/Payment.js";

export async function updateOrderStatus(req, res, next) {
  try {
    const { status } = req.body;
    const allowed = ["processing", "shipped", "delivered", "cancelled"];
    if (!allowed.includes(status)) {
      return res.status(400).json({ message: "Invalid order status" });
    }

    const order = await Order.findById(req.params.id);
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

    order.orderStatus = status;
    await order.save();

    return res.json({ order });
  } catch (err) {
    next(err);
  }
}

export async function refundOrder(req, res, next) {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) return res.status(404).json({ message: "Order not found" });

    if (order.paymentStatus === "refunded") {
      return res.status(409).json({ message: "Order already refunded" });
    }

    if (order.paymentStatus !== "paid" || !order.stripePaymentIntentId) {
      return res
        .status(400)
        .json({ message: "Order is not eligible for Stripe refund" });
    }

    const refund = await stripe.refunds.create({
      payment_intent: order.stripePaymentIntentId,
    });

    order.paymentStatus = "refunded";
    order.orderStatus = "cancelled";
    await order.save();

    await Payment.findOneAndUpdate(
      { order: order._id },
      {
        status: "refunded",
        rawMetadata: { refundId: refund.id, status: refund.status },
      },
    );

    return res.json({ refunded: true, refundId: refund.id, order });
  } catch (err) {
    next(err);
  }
}
