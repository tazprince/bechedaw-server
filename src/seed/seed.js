import "dotenv/config";
import mongoose from "mongoose";
import { connectDB } from "../config/db.js";
import { User } from "../models/User.js";
import { Category } from "../models/Category.js";
import { Listing } from "../models/Listing.js";

async function seed() {
  await connectDB();

  const categoriesData = [
    { name: "Electronics", slug: "electronics", icon: "Laptop", description: "Gadgets, phones & accessories" },
    { name: "Fashion", slug: "fashion", icon: "Shirt", description: "Clothing, shoes & wearables" },
    { name: "Home & Living", slug: "home-living", icon: "Home", description: "Furniture, decor & kitchen" },
    { name: "Books & Courses", slug: "books-courses", icon: "BookOpen", description: "Study materials & guides" },
    { name: "Gaming", slug: "gaming", icon: "Gamepad2", description: "Consoles, gear & accounts" },
  ];

  const categories = [];
  for (const cat of categoriesData) {
    const doc = await Category.findOneAndUpdate(
      { slug: cat.slug },
      { $setOnInsert: cat },
      { upsert: true, new: true }
    );
    categories.push(doc);
  }

  const seller = await User.findOneAndUpdate(
    { authUserId: "seed-seller-1" },
    {
      $setOnInsert: {
        authUserId: "seed-seller-1",
        email: "seller@bechedaw.com",
        name: "Bechedaw Verified Seller",
        role: "seller",
        isVerifiedSeller: true,
        shopName: "Bechedaw Official Store",
      },
    },
    { upsert: true, new: true }
  );

  await User.findOneAndUpdate(
    { authUserId: "seed-admin-1" },
    {
      $setOnInsert: {
        authUserId: "seed-admin-1",
        email: "admin@bechedaw.com",
        name: "Bechedaw Admin",
        role: "admin",
        isVerifiedSeller: true,
      },
    },
    { upsert: true, new: true }
  );

  const sampleListings = [
    {
      title: "Mechanical Keyboard 75% Wireless",
      slug: "mechanical-keyboard-75-wireless",
      description: "Hot-swappable wireless mechanical keyboard for coding and gaming.",
      price: 4800,
      category: categories[0]._id,
      seller: seller._id,
      images: ["https://placehold.co/600x400?text=Keyboard"],
      condition: "like-new",
      stock: 5,
      location: "Dhaka",
      tags: ["keyboard", "wireless", "mechanical"],
      isFeatured: true,
    },
    {
      title: "Minimalist Cotton Hoodie",
      slug: "minimalist-cotton-hoodie",
      description: "Heavyweight fleece hoodie, comfortable for winter.",
      price: 1650,
      category: categories[1]._id,
      seller: seller._id,
      images: ["https://placehold.co/600x400?text=Hoodie"],
      condition: "new",
      stock: 12,
      location: "Chattogram",
      tags: ["hoodie", "winter", "fashion"],
      isFeatured: true,
    },
    {
      title: "Warm LED Desk Lamp",
      slug: "warm-led-desk-lamp",
      description: "Eye-care dimmable study lamp with USB charging.",
      price: 1200,
      category: categories[2]._id,
      seller: seller._id,
      images: ["https://placehold.co/600x400?text=Desk+Lamp"],
      condition: "new",
      stock: 8,
      location: "Sylhet",
      tags: ["lamp", "desk", "study"],
    },
  ];

  for (const item of sampleListings) {
    await Listing.findOneAndUpdate(
      { slug: item.slug },
      { $setOnInsert: item },
      { upsert: true, new: true }
    );
  }

  console.log("Seed completed");
  await mongoose.disconnect();
}

seed().catch((err) => {
  console.error("SEED_ERROR:", err);
  process.exit(1);
});