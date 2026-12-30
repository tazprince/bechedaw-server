import mongoose from "mongoose";

const listingSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true },
    description: { type: String, required: true },
    price: { type: Number, required: true, min: 0 },
    currency: { type: String, default: "BDT" },
    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Category",
      required: true,
      index: true,
    },
    seller: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    images: [{ type: String }],
    condition: {
      type: String,
      enum: ["new", "like-new", "used", "refurbished"],
      default: "new",
      trim: true,
      lowercase: true,
    },
    stock: { type: Number, default: 1, min: 0 },
    views: { type: Number, default: 0, min: 0 },
    location: { type: String, default: "Dhaka" },
    tags: [{ type: String, lowercase: true, trim: true }],
    ratingAvg: { type: Number, default: 0, min: 0, max: 5 },
    reviewCount: { type: Number, default: 0, min: 0 },
    status: {
      type: String,
      enum: ["active", "sold", "draft", "archived"],
      default: "active",
      index: true,
    },
    isFeatured: { type: Boolean, default: false },
  },
  { timestamps: true }
);

listingSchema.index({ title: "text", description: "text", tags: "text" });

export const Listing =
  mongoose.models.Listing || mongoose.model("Listing", listingSchema);