import crypto from "crypto";
import { stripe } from "../config/stripe.js";
import { Listing } from "../models/Listing.js";
import { Order } from "../models/Order.js";
import { Payment } from "../models/Payment.js";
import { User } from "../models/User.js";

function extractPaymentIntentId(session) {
  const pi =
    typeof session?.payment_intent === "string"
      ? session.payment_intent
      : session?.payment_intent?.id;
  if (pi) return pi;
  if (session?.id) return `pi_session_${session.id}`;
  return `pi_${crypto.randomBytes(8).toString("hex")}`;
}

export async function createCheckoutSession(req, res, next) {
  try {
    if (req.user?.role !== "buyer") {
      return res.status(403).json({
        message: "Only buyer accounts can purchase listings",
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

    const existingOrder = await Order.findOne({
      buyer: req.user._id,
      listing: listing._id,
      paymentStatus: { $in: ["pending", "paid"] },
      orderStatus: { $nin: ["cancelled", "delivered"] },
    }).sort({ createdAt: -1 });

    if (existingOrder?.paymentStatus === "paid") {
      return res.status(409).json({
        message: "This order has already been paid",
        orderId: existingOrder._id,
      });
    }

    const unitPrice = Number(listing.price);
    const totalAmount = unitPrice * qty;
    const currency = (listing.currency || "BDT").toLowerCase();

    const order =
      existingOrder ||
      (await Order.create({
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
      }));

    const clientUrl = process.env.CLIENT_URL || "http://localhost:3000";

    let buyerEmail = String(req.user?.email || "").trim();
    if (!buyerEmail) {
      const buyerDoc = await User.findById(req.user._id).select("email").lean();
      buyerEmail = String(buyerDoc?.email || "").trim();
    }

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      ...(buyerEmail ? { customer_email: buyerEmail } : {}),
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
      success_url: `${clientUrl}/dashboard/user/orders/${order._id}?payment=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${clientUrl}/checkout/${listing._id}?payment=cancelled&orderId=${order._id}`,
    });

    order.stripeSessionId = session.id;
    order.shippingAddress = shippingAddress;
    order.totalAmount = totalAmount;
    await order.save();

    await Payment.findOneAndUpdate(
      { order: order._id },
      {
        order: order._id,
        buyer: req.user._id,
        provider: "stripe",
        stripeSessionId: session.id,
        amount: totalAmount,
        currency: listing.currency || "BDT",
        status: "pending",
      },
      { upsert: true, returnDocument: "after" }
    );

    return res.status(201).json({
      orderId: order._id,
      checkoutUrl: session.url,
      sessionId: session.id,
    });
  } catch (err) {
    next(err);
  }
}

export async function verifyCheckoutSession(req, res, next) {
  try {
    const sessionId = String(
      req.body?.sessionId || req.query?.session_id || ""
    ).trim();
    const orderIdParam = String(
      req.body?.orderId || req.params?.id || ""
    ).trim();

    if (!sessionId) {
      return res.status(400).json({ message: "sessionId is required" });
    }

    const session = await stripe.checkout.sessions.retrieve(sessionId);
    const orderId =
      session.metadata?.orderId || session.client_reference_id || orderIdParam;

    if (!orderId) {
      return res.status(400).json({ message: "Order reference missing" });
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    const uid = String(req.user._id);
    if (String(order.buyer) !== uid && req.user.role !== "admin") {
      return res.status(403).json({ message: "Forbidden" });
    }

    if (
      ["cancelled"].includes(order.orderStatus) ||
      order.paymentStatus === "refunded"
    ) {
      return res.status(400).json({
        message: "Cannot verify payment for a cancelled or refunded order",
      });
    }

    if (order.paymentStatus === "paid") {
      const existingPayment = await Payment.findOne({ order: order._id }).lean();
      return res.json({
        order,
        payment: existingPayment,
        alreadyVerified: true,
      });
    }

    if (session.payment_status !== "paid") {
      return res.status(400).json({
        message: "Payment is not completed yet",
        paymentStatus: session.payment_status,
      });
    }

    const stripePaymentIntentId = extractPaymentIntentId(session);
    const wasPaid = order.paymentStatus === "paid";

    order.paymentStatus = "paid";
    order.orderStatus =
      order.orderStatus === "placed" ? "processing" : order.orderStatus;
    order.stripeSessionId = session.id;
    order.stripePaymentIntentId = stripePaymentIntentId;
    await order.save();

    const payment = await Payment.findOneAndUpdate(
      { order: order._id },
      {
        order: order._id,
        buyer: order.buyer,
        provider: "stripe",
        stripeSessionId: session.id,
        stripePaymentIntentId,
        amount: Number(order.totalAmount),
        currency: order.currency || "BDT",
        status: "succeeded",
        rawMetadata: {
          sessionId: session.id,
          paymentStatus: session.payment_status,
          verifiedAt: new Date().toISOString(),
        },
      },
      { upsert: true, returnDocument: "after" }
    );

    if (!wasPaid && order.listing) {
      await Listing.findOneAndUpdate(
        { _id: order.listing, stock: { $gte: order.quantity || 1 } },
        { $inc: { stock: -(order.quantity || 1) } }
      ).catch(() => {});
    }

    return res.json({
      order,
      payment,
      transactionId: stripePaymentIntentId,
      alreadyVerified: false,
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

export async function getSellerSales(req, res, next) {
  try {
    const filter = req.user?.role === "admin" ? {} : { seller: req.user._id };

    const orders = await Order.find(filter)
      .populate("listing", "title slug images price seller")
      .populate("buyer", "name email")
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

export async function getOrderReceipt(req, res, next) {
  try {
    const order = await Order.findById(req.params.id)
      .populate("listing", "title slug price")
      .populate("buyer", "name email")
      .populate("seller", "name shopName")
      .lean();

    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    const uid = String(req.user._id);
    const isBuyer = String(order.buyer?._id || order.buyer) === uid;
    const isSeller = String(order.seller?._id || order.seller) === uid;
    const isAdmin = req.user.role === "admin";

    if (!isBuyer && !isSeller && !isAdmin) {
      return res
        .status(403)
        .json({ message: "You can only download receipts for your own orders" });
    }

    if (order.paymentStatus !== "paid") {
      return res
        .status(400)
        .json({ message: "Receipt is only available for paid orders" });
    }

    const txnId = order.stripePaymentIntentId || order.transactionId || "N/A";
    const lines = [
      "BECHEDAW.COM - RECEIPT",
      `Order ID: ${order._id}`,
      `Transaction ID: ${txnId}`,
      `Listing: ${order.listing?.title || "Item"}`,
      `Buyer: ${order.buyer?.name || "Buyer"}`,
      `Seller: ${order.seller?.shopName || order.seller?.name || "Seller"}`,
      `Quantity: ${order.quantity || 1}`,
      `Amount: ${order.currency || "BDT"} ${Number(order.totalAmount ?? 0).toLocaleString()}`,
      `Payment: ${order.paymentStatus}`,
      `Status: ${order.orderStatus}`,
    ];

    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="receipt-${String(order._id).slice(-6)}.txt"`
    );
    return res.send(lines.join("\n"));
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

    if (order.orderStatus === "delivered") {
      return res.json({ order, alreadyDelivered: true });
    }

    if (order.orderStatus !== "shipped") {
      return res.status(400).json({
        message: "Order can only be marked delivered after it is shipped",
      });
    }

    order.orderStatus = "delivered";
    await order.save();

    res.json({ order });
  } catch (err) {
    next(err);
  }
}