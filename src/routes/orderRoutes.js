import { Router } from "express";
import { verifyJWT, requireRole } from "../middleware/authMiddleware.js";
import {
  createCheckoutSession,
  verifyCheckoutSession,
  getMyOrders,
  getSellerSales,
  getOrderById,
  markOrderDelivered,
} from "../controllers/orderController.js";
import {
  updateOrderStatus,
  refundOrder,
} from "../controllers/orderLifecycleController.js";

const router = Router();

// Admin order করতে পারবে না; শুধু buyer/seller checkout করতে পারবে
router.post(
  "/checkout",
  verifyJWT,
  requireRole("buyer", "seller"),
  createCheckoutSession
);

router.post("/verify-payment", verifyJWT, verifyCheckoutSession);
router.get("/my", verifyJWT, getMyOrders);
router.get("/sales", verifyJWT, requireRole("seller", "admin"), getSellerSales);
router.get("/:id", verifyJWT, getOrderById);

router.patch(
  "/:id/status",
  verifyJWT,
  requireRole("seller", "admin"),
  updateOrderStatus
);
router.patch("/:id/deliver", verifyJWT, markOrderDelivered);
router.post("/:id/refund", verifyJWT, requireRole("admin"), refundOrder);

export default router;