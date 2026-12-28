// routes/listingRoutes.js
import { Router } from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { User } from "../models/User.js";
import {
  getListings,
  getListingByIdOrSlug,
  createListing,
  updateListing,
  deleteListingSafe,
} from "../controllers/listingController.js";
import { requireAuth, requireRole, verifyJWT } from "../middleware/authMiddleware.js";

const router = Router();

const AUTH_BASE_URL = (
  process.env.BETTER_AUTH_URL || "http://localhost:5000"
).replace(/\/+$/, "");
const JWKS_URL =
  process.env.BETTER_AUTH_JWKS_URL || `${AUTH_BASE_URL}/api/auth/jwks`;
const jwks = createRemoteJWKSet(new URL(JWKS_URL));

async function optionalVerifyJWT(req, res, next) {
  const authHeader = req.headers.authorization || "";
  if (!authHeader.startsWith("Bearer ")) return next();

  try {
    const token = authHeader.slice(7).trim();
    if (!token) return next();

    const { payload } = await jwtVerify(token, jwks);
    const orConditions = [];
    if (payload.sub) orConditions.push({ authUserId: payload.sub });
    if (payload.email) orConditions.push({ email: payload.email.toLowerCase() });
    if (!orConditions.length) return next();

    const user = await User.findOne({ $or: orConditions }).lean();
    if (user && !user.isBanned) {
      req.user = user;
    }
  } catch {
    // ignore invalid optional token for public routes
  }
  next();
}

router.get("/", optionalVerifyJWT, getListings);
router.get("/:idOrSlug", getListingByIdOrSlug);
router.post("/", requireAuth, requireRole("seller", "admin"), createListing);
router.patch("/:id", verifyJWT, updateListing);
router.delete("/:id", verifyJWT, deleteListingSafe);

export default router;