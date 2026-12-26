import { createRemoteJWKSet, jwtVerify } from "jose";
import User from "../models/User.js";

const jwks = createRemoteJWKSet(new URL(process.env.BETTER_AUTH_JWKS_URL));

export async function verifyJWT(req, res, next) {
  try {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;

    if (!token) {
      return res.status(401).json({ message: "Authentication token missing" });
    }

    const { payload } = await jwtVerify(token, jwks, {
      issuer: process.env.BETTER_AUTH_URL,
      audience: process.env.BETTER_AUTH_URL,
    });

    const email = payload.email;
    if (!email) {
      return res.status(401).json({ message: "Invalid token payload" });
    }

    const user = await User.findOne({ email: email.toLowerCase() }).lean();
    if (!user) {
      return res.status(401).json({ message: "User profile not found" });
    }
    if (user.isBanned) {
      return res.status(403).json({ message: "Your account has been banned" });
    }

    req.user = user;
    next();
  } catch (err) {
    return res.status(401).json({ message: "Invalid or expired JWT token" });
  }
}

export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ message: "Access denied for your role" });
    }
    next();
  };
}

export function requireApprovedSeller(req, res, next) {
  if (req.user?.role !== "seller" || req.user?.sellerStatus !== "approved") {
    return res.status(403).json({
      message: "Seller account must be approved by admin before accessing this resource",
    });
  }
  next();
}