import { Router } from "express";
import {
  getListings,
  getListingByIdOrSlug,
  createListing,
  updateListing,
  deleteListingSafe,
} from "../controllers/listingController.js";
import { requireAuth, requireRole, verifyJWT } from "../middleware/authMiddleware.js";

const router = Router();

router.get("/", getListings);
router.get("/:idOrSlug", getListingByIdOrSlug);
router.post("/", requireAuth, requireRole("seller", "admin"), createListing);
router.patch("/:id", verifyJWT, updateListing);
router.delete("/:id", verifyJWT, deleteListingSafe);

export default router;