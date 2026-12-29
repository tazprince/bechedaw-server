import { Router } from "express";
import {
  verifyJWT,
  requireRole,
  requireApprovedSeller,
} from "../middleware/authMiddleware.js";
import {
  createCheckoutSession,
  verifyCheckoutSession,
  getMyOrders,
  getSellerSales,
  getOrderById,
  getOrderReceipt,
  markOrderDelivered,
} from "../controllers/orderController.js";
import {
  updateOrderStatus,
  refundOrder,
} from "../controllers/orderLifecycleController.js";

const router = Router();

router.post(
  "/checkout",
  verifyJWT,
  requireRole("buyer"),
  createCheckoutSession
);

router.post("/verify-payment", verifyJWT, verifyCheckoutSession);
router.get("/my", verifyJWT, getMyOrders);
router.get("/sales", verifyJWT, requireApprovedSeller, getSellerSales);
router.get("/:id/receipt", verifyJWT, getOrderReceipt);
router.get("/:id", verifyJWT, getOrderById);

router.patch(
  "/:id/status",
  verifyJWT,
  requireApprovedSeller,
  updateOrderStatus
);
router.patch("/:id/deliver", verifyJWT, markOrderDelivered);
router.post("/:id/refund", verifyJWT, requireRole("admin"), refundOrder);

export default router;