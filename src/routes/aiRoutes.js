import { Router } from "express";
import { verifyJWT, requireRole, requireApprovedSeller } from "../middleware/authMiddleware.js";
import {
  generateListingDraft,
  shoppingAssistant,
} from "../controllers/aiController.js";

const router = Router();

router.post(
  "/listing-draft",
  verifyJWT,
  requireRole("seller", "admin"),
  requireApprovedSeller,
  generateListingDraft
);
router.post("/assistant", verifyJWT, shoppingAssistant);

export default router;