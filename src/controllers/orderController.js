import { stripe } from "../config/stripe.js";
import { Listing } from "../models/Listing.js";
import { Order } from "../models/Order.js";
import { Payment } from "../models/Payment.js";

export async function createCheckoutSession(req, res, next) {
  try {
    // RBAC: Admin অ্যাকাউন্ট দিয়ে কেনাকাটা/checkout ব্লক
    if (req.user?.role === "admin") {
      return res.status(403).json({
        message: "Admin accounts cannot purchase listings",
      });
    }

    const { listingId, quantity = 1, shippingAddress = {} } = req.body;
    const qty = Math.max(1, Number(quantity) || 1);

    if (!listingId) {
      return res.status(400).json({ message: "listingId is required" });
    }

    const listing = await Listing.findById(listingId);
    if (!listing) {
      return res.status(404).json({ message: "Listing not found" });
    }

    if (["sold", "archived", "rejected"].includes(listing.status)) {
      return res
        .status(400)
        .json({ message: "Listing is not available for purchase" });
    }

    if (String(listing.seller) === String(req.user._id)) {
      return res
        .status(400)
        .json({ message: "You cannot buy your own listing" });
    }

    if ((listing.stock ?? 0) < qty) {
      return res.status(400).json({ message: "Insufficient stock" });
    }

    const unitPrice = Number(listing.price);
    const totalAmount = unitPrice * qty;
    const currency = (listing.currency || "BDT").toLowerCase();

    const order = await Order.create({
      buyer: req.user._id,
      seller: listing.seller,
      listing: listing._id,
      quantity: qty,
      unitPrice,
      totalAmount,
      currency: listing.currency || "BDT",
      shippingAddress,
      paymentStatus: "pending",
      orderStatus: "placed",
    });

    const clientUrl = process.env.CLIENT_URL || "http://localhost:3000";

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      client_reference_id: String(order._id),
      metadata: {
        orderId: String(order._id),
        buyerId: String(req.user._id),
        sellerId: String(listing.seller),
        listingId: String(listing._id),
      },
      line_items: [
        {
          price_data: {
            currency,
            product_data: {
              name: listing.title,
              description:
                listing.description?.slice(0, 200) || "Bechedaw listing",
            },
            unit_amount: Math.round(unitPrice * 100),
          },
          quantity: qty,
        },
      ],
      success_url: `${clientUrl}/dashboard/user/orders/${order._id}?payment=success`,
      cancel_url: `${clientUrl}/checkout/${listing._id}?payment=cancelled`,
    });

    order.stripeSessionId = session.id;
    await order.save();

    await Payment.create({
      order: order._id,
      buyer: req.user._id,
      provider: "stripe",
      stripeSessionId: session.id,
      amount: totalAmount,
      currency: listing.currency || "BDT",
      status: "pending",
    });

    return res.status(201).json({
      orderId: order._id,
      checkoutUrl: session.url,
      sessionId: session.id,
    });
  } catch (err) {
    next(err);
  }
}

export async function getMyOrders(req, res, next) {
  try {
    const orders = await Order.find({ buyer: req.user._id })
      .populate("listing", "title slug images price")
      .populate("seller", "name shopName")
      .sort({ createdAt: -1 })
      .lean();

    res.json({ orders });
  } catch (err) {
    next(err);
  }
}

export async function getOrderById(req, res, next) {
  try {
    const order = await Order.findById(req.params.id)
      .populate("listing", "title slug images price")
      .populate("buyer", "name email")
      .populate("seller", "name shopName")
      .lean();

    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    const uid = String(req.user._id);
    const isOwner =
      String(order.buyer?._id || order.buyer) === uid ||
      String(order.seller?._id || order.seller) === uid ||
      req.user.role === "admin";

    if (!isOwner) {
      return res.status(403).json({ message: "Forbidden" });
    }

    res.json({ order });
  } catch (err) {
    next(err);
  }
}

export async function markOrderDelivered(req, res, next) {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    if (String(order.buyer) !== String(req.user._id)) {
      return res
        .status(403)
        .json({ message: "Only the buyer can mark an order as delivered" });
    }

    order.orderStatus = "delivered";
    order.deliveredAt = new Date();
    await order.save();

    res.json({ order });
  } catch (err) {
    next(err);
  }
}