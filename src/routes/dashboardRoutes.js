import { Router } from "express";
import { verifyJWT, requireRole } from "../middleware/authMiddleware.js";
import {
  createReview,
  getListingReviews,
} from "../controllers/reviewController.js";
import {
  applyForSeller,
  getMySellerApplication,
  getSellerApplications,
  getAdminUsers,
  getAdminListings,
  reviewSellerApplication,
  toggleBanUser,
  promoteUserToSeller,
  moderateListing,
  deleteCategorySafe,
  getDashboardStats,
} from "../controllers/adminController.js";

const router = Router();

router.get("/stats", verifyJWT, getDashboardStats);

router.get("/reviews/:listingId", getListingReviews);
router.post("/reviews", verifyJWT, createReview);

router.get("/seller-application/me", verifyJWT, getMySellerApplication);
router.post("/seller-application", verifyJWT, applyForSeller);

router.get(
  "/admin/seller-applications",
  verifyJWT,
  requireRole("admin"),
  getSellerApplications
);
router.patch(
  "/admin/seller-applications/:id",
  verifyJWT,
  requireRole("admin"),
  reviewSellerApplication
);
router.get("/admin/users", verifyJWT, requireRole("admin"), getAdminUsers);
router.get("/admin/listings", verifyJWT, requireRole("admin"), getAdminListings);
router.patch(
  "/admin/users/:id/ban",
  verifyJWT,
  requireRole("admin"),
  toggleBanUser
);
router.patch(
  "/admin/users/:id/promote-seller",
  verifyJWT,
  requireRole("admin"),
  promoteUserToSeller
);
router.patch(
  "/admin/listings/:id",
  verifyJWT,
  requireRole("admin"),
  moderateListing
);
router.patch(
  "/admin/listings/:id/status",
  verifyJWT,
  requireRole("admin"),
  moderateListing
);
router.delete(
  "/admin/categories/:id",
  verifyJWT,
  requireRole("admin"),
  deleteCategorySafe
);

export default router;