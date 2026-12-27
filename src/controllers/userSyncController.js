import { User } from "../models/User.js";
import { SellerApplication } from "../models/SellerApplication.js";

export async function syncUserProfile(req, res, next) {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};

    const resolvedAuthUserId =
      body.authUserId ||
      req.authPayload?.sub ||
      req.user?.authUserId ||
      req.user?.id ||
      req.authUserId;

    const resolvedEmail = (
      body.email ||
      req.authPayload?.email ||
      req.user?.email ||
      ""
    )
      .trim()
      .toLowerCase();

    const resolvedName = (
      body.name ||
      req.authPayload?.name ||
      req.user?.name ||
      ""
    ).trim();

    const resolvedImage =
      body.image || req.authPayload?.image || req.user?.image || "";
    const wantsSeller = body.requestedRole === "seller";
    const businessName = (body.businessName || "").trim();

    if (!resolvedAuthUserId && !resolvedEmail) {
      return res.status(400).json({
        success: false,
        message: "authUserId or email is required",
      });
    }

    const filter = resolvedEmail
      ? { email: resolvedEmail }
      : { authUserId: resolvedAuthUserId };

    const existing = await User.findOne(filter).lean();

    // Existing admin/approved seller-কে downgrade করা যাবে না
    const nextRole =
      existing?.role === "admin"
        ? "admin"
        : existing?.role === "seller" && existing?.sellerStatus === "approved"
          ? "seller"
          : wantsSeller
            ? "seller"
            : existing?.role || "buyer";

    const nextSellerStatus =
      existing?.sellerStatus === "approved"
        ? "approved"
        : wantsSeller
          ? "pending"
          : existing?.sellerStatus || "none";

    const user = await User.findOneAndUpdate(
      filter,
      {
        $setOnInsert: {
          isVerifiedSeller: false,
          isBanned: false,
        },
        $set: {
          ...(resolvedAuthUserId ? { authUserId: resolvedAuthUserId } : {}),
          ...(resolvedEmail ? { email: resolvedEmail } : {}),
          name:
            resolvedName ||
            (resolvedEmail ? resolvedEmail.split("@")[0] : "Member"),
          ...(resolvedImage ? { image: resolvedImage } : {}),
          ...(businessName ? { shopName: businessName } : {}),
          role: nextRole,
          sellerStatus: nextSellerStatus,
        },
      },
      {
        upsert: true,
        returnDocument: "after",
        runValidators: true,
        setDefaultsOnInsert: true,
      }
    ).lean();

    // Register-এর সময় Sell সিলেক্ট করলে Admin Pending Queue-তে application তৈরি করো
    if (wantsSeller && user?._id) {
      await SellerApplication.findOneAndUpdate(
        { user: user._id },
        {
          $setOnInsert: {
            user: user._id,
            status: "pending",
            adminNote: "",
          },
          $set: {
            shopName: businessName || `${user.name}'s Shop`,
            businessType: "individual",
            phone: user.phone || "N/A",
            reason: "Registered as Seller",
          },
        },
        { upsert: true, returnDocument: "after" }
      );
    }

    return res.status(200).json({
      success: true,
      message: "User profile synced successfully",
      user,
    });
  } catch (err) {
    next(err);
  }
}

export async function updateMe(req, res, next) {
  try {
    const userId = req.user?._id;
    if (!userId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const body = req.body && typeof req.body === "object" ? req.body : {};
    const update = {};

    if (typeof body.name === "string" && body.name.trim()) {
      update.name = body.name.trim();
    }
    if (typeof body.phone === "string") {
      update.phone = body.phone.trim();
    }
    if (typeof body.address === "string") {
      update.address = body.address.trim();
    }
    if (typeof body.image === "string") {
      update.image = body.image.trim();
    }

    // Seller business profile fields (allowed if seller/admin or already set)
    if (typeof body.shopName === "string") {
      update.shopName = body.shopName.trim();
    }
    const bioValue =
      typeof body.businessDescription === "string"
        ? body.businessDescription
        : typeof body.bio === "string"
          ? body.bio
          : null;
    if (bioValue !== null) {
      update.bio = bioValue.trim();
    }

    const updated = await User.findByIdAndUpdate(
      userId,
      { $set: update },
      { new: true, runValidators: true }
    ).lean();

    if (!updated) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    return res.status(200).json({
      success: true,
      message: "Profile updated",
      user: updated,
    });
  } catch (err) {
    next(err);
  }
}