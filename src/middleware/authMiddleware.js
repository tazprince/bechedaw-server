import { createRemoteJWKSet, jwtVerify } from "jose";
import { User } from "../models/User.js";

const AUTH_BASE_URL = (
  process.env.BETTER_AUTH_URL || "http://localhost:5000"
).replace(/\/+$/, "");

const JWKS_URL =
  process.env.BETTER_AUTH_JWKS_URL || `${AUTH_BASE_URL}/api/auth/jwks`;

const jwks = createRemoteJWKSet(new URL(JWKS_URL));

export async function verifyJWT(req, res, next) {
  try {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : null;

    if (!token) {
      return res.status(401).json({ message: "Authentication token missing" });
    }

    const verifyOptions = {};
    if (process.env.BETTER_AUTH_VERIFY_ISSUER === "true") {
      verifyOptions.issuer = AUTH_BASE_URL;
      verifyOptions.audience = AUTH_BASE_URL;
    }

    const { payload } = await jwtVerify(token, jwks, verifyOptions);

    const authUserId = payload.sub;
    const email = payload.email?.toLowerCase();

    if (!authUserId && !email) {
      return res.status(401).json({ message: "Invalid token payload" });
    }

    const orConditions = [];
    if (authUserId) orConditions.push({ authUserId });
    if (email) orConditions.push({ email });

    const user = await User.findOne({ $or: orConditions }).lean();
    if (!user) {
      return res.status(401).json({ message: "User profile not found" });
    }

    if (user.isBanned) {
      return res.status(403).json({
        code: "USER_BANNED",
        message: user.banReason
          ? `Account suspended: ${user.banReason}`
          : "Your account has been banned",
      });
    }

    req.authPayload = payload;
    req.user = user;
    next();
  } catch (err) {
    console.error("JWT_VERIFY_ERROR:", err?.code || err?.name, err?.message);
    return res.status(401).json({ message: "Invalid or expired JWT token" });
  }
}

export const requireAuth = verifyJWT;

export function rejectBannedUser(req, res, next) {
  if (req.user?.isBanned) {
    return res.status(403).json({
      code: "USER_BANNED",
      message: req.user.banReason
        ? `Account suspended: ${req.user.banReason}`
        : "Your account has been suspended by an admin.",
    });
  }
  next();
}

export function requireRole(...allowedRoles) {
  const normalizedAllowed = allowedRoles.map((r) => String(r).toLowerCase());
  return (req, res, next) => {
    const role = String(req.user?.role || "").toLowerCase();
    if (!req.user || !normalizedAllowed.includes(role)) {
      return res.status(403).json({ message: "Access denied for your role" });
    }
    next();
  };
}

export function requireApprovedSeller(req, res, next) {
  const role = String(req.user?.role || "").toLowerCase();
  if (role === "admin") return next();

  const sellerStatus = String(req.user?.sellerStatus || "").toLowerCase();
  const isApproved =
    role === "seller" &&
    (sellerStatus === "approved" || req.user?.isVerifiedSeller === true);

  if (!isApproved) {
    return res.status(403).json({
      message:
        "Seller account must be approved by admin before accessing this resource",
    });
  }
  next();
}