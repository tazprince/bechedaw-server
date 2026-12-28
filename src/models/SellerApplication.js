import mongoose from "mongoose";

const sellerApplicationSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },
    shopName: { type: String, required: true, trim: true },
    businessType: { type: String, default: "individual", trim: true },
    phone: { type: String, required: true, trim: true },
    nidOrLicense: { type: String, default: "", trim: true },
    reason: { type: String, default: "", trim: true },
    status: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
      index: true,
    },
    adminNote: { type: String, default: "", trim: true },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    reviewedAt: { type: Date },
  },
  { timestamps: true }
);

export const SellerApplication =
  mongoose.models.SellerApplication ||
  mongoose.model("SellerApplication", sellerApplicationSchema);