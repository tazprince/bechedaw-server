import { Router } from "express";
import {
  getListings,
  getListingByIdOrSlug,
  createListing,
} from "../controllers/listingController.js";
import { requireAuth, requireRole } from "../middleware/authMiddleware.js";

const router = Router();

router.get("/", getListings);
router.get("/:idOrSlug", getListingByIdOrSlug);
router.post("/", requireAuth, requireRole("seller", "admin"), createListing);

export default router;