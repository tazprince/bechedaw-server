import { stripe } from "../config/stripe.js";
import { Payment } from "../models/Payment.js";
import { Order } from "../models/Order.js";
import { Listing } from "../models/Listing.js";

export async function handleStripeWebhook(req, res) {
  const sig = req.headers["stripe-signature"];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!webhookSecret) {
    return res.status(500).json({ message: "STRIPE_WEBHOOK_SECRET is not configured" });
  }

  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret);
  } catch (err) {
    console.error("WEBHOOK_SIGNATURE_ERROR:", err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  try {
    if (event.type === "checkout.session.completed") {
      const session = event.data.object;
      const sessionId = session.id;
      const orderId = session.metadata?.orderId || session.client_reference_id;

      // Idempotency check by event or session
      const existingEventPayment = await Payment.findOne({ stripeEventId: event.id });
      if (existingEventPayment) {
        return res.status(200).json({ received: true, duplicate: true });
      }

      const payment = await Payment.findOne({ stripeSessionId: sessionId });
      if (payment && payment.status === "succeeded") {
        return res.status(200).json({ received: true, alreadyPaid: true });
      }

      const order = orderId ? await Order.findById(orderId) : null;
      if (!order) {
        return res.status(200).json({ received: true, warning: "Order not found" });
      }

      const paymentIntentId =
        typeof session.payment_intent === "string"
          ? session.payment_intent
          : session.payment_intent?.id || "";

      if (payment) {
        payment.stripeEventId = event.id;
        payment.stripePaymentIntentId = paymentIntentId;
        payment.status = "succeeded";
        payment.rawMetadata = { sessionId, orderId };
        await payment.save();
      } else {
        await Payment.create({
          order: order._id,
          buyer: order.buyer,
          provider: "stripe",
          stripeEventId: event.id,
          stripeSessionId: sessionId,
          stripePaymentIntentId: paymentIntentId,
          amount: order.totalAmount,
          currency: order.currency || "BDT",
          status: "succeeded",
          rawMetadata: { sessionId, orderId },
        });
      }

      if (order.paymentStatus !== "paid") {
        order.paymentStatus = "paid";
        order.orderStatus = "processing";
        order.stripeSessionId = sessionId;
        order.stripePaymentIntentId = paymentIntentId;
        await order.save();

        const listing = await Listing.findById(order.listing);
        if (listing) {
          const nextStock = Math.max(0, (listing.stock ?? 1) - (order.quantity || 1));
          listing.stock = nextStock;
          if (nextStock === 0) listing.status = "sold";
          await listing.save();
        }
      }
    }

    return res.status(200).json({ received: true });
  } catch (err) {
    console.error("WEBHOOK_HANDLER_ERROR:", err);
    return res.status(500).json({ message: "Webhook processing failed" });
  }
}