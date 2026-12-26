import { Router } from "express";
import { verifyJWT } from "../middleware/authMiddleware.js";
import {
  createCheckoutSession,
  getMyOrders,
  getOrderById,
} from "../controllers/orderController.js";
import {
  updateOrderStatus,
  refundOrder,
} from "../controllers/orderLifecycleController.js";
import { requireRole } from "../middleware/authMiddleware.js";

const router = Router();

router.post("/checkout", verifyJWT, createCheckoutSession);
router.get("/my", verifyJWT, getMyOrders);
router.get("/:id", verifyJWT, getOrderById);

router.patch("/:id/status", verifyJWT, updateOrderStatus);
router.post("/:id/refund", verifyJWT, requireRole("admin"), refundOrder);

export default router;
