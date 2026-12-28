import { Router } from "express";
import { verifyJWT, requireRole } from "../middleware/authMiddleware.js";
import {
  createReview,
  getMyReviews,
  getListingReviews,
  getAllReviewsAdmin,
  deleteReviewAdmin,
} from "../controllers/reviewController.js";

const router = Router();

router.post("/", verifyJWT, createReview);
router.get("/my", verifyJWT, getMyReviews);
router.get("/admin", verifyJWT, requireRole("admin"), getAllReviewsAdmin);
router.get("/listing/:listingId", getListingReviews);
router.delete("/:id", verifyJWT, requireRole("admin"), deleteReviewAdmin);

export default router;