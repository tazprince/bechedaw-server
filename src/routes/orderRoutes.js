import { Router } from "express";
import { verifyJWT } from "../middleware/authMiddleware.js";
import {
  createCheckoutSession,
  getMyOrders,
  getOrderById,
} from "../controllers/orderController.js";

const router = Router();

router.post("/checkout", verifyJWT, createCheckoutSession);
router.get("/my", verifyJWT, getMyOrders);
router.get("/:id", verifyJWT, getOrderById);

export default router;
