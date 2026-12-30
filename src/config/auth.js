import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { jwt } from "better-auth/plugins";
import mongoose from "mongoose";
import { connectDB } from "./db.js";

await connectDB();

const db = mongoose.connection.db;

const trustedOrigins = [
  process.env.CLIENT_URL,
  process.env.SERVER_URL,
]
  .filter(Boolean)
  .flatMap((url) => url.split(","))
  .map((url) => url.trim())
  .filter(Boolean);

export const auth = betterAuth({
  database: mongodbAdapter(db),

  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: process.env.BETTER_AUTH_URL,

  trustedOrigins,

  emailAndPassword: {
    enabled: true,
  },

  plugins: [
    jwt({
      jwt: {
        issuer: process.env.BETTER_AUTH_URL,
        audience: process.env.BETTER_AUTH_URL,
        expirationTime: "7d",
      },
    }),
  ],

  advanced: {
    defaultCookieAttributes: {
      sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
      secure: process.env.NODE_ENV === "production",
      httpOnly: true,
    },
  },
});
