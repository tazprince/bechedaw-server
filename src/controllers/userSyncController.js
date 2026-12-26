import { User } from "../models/User.js";

export async function syncUserProfile(req, res, next) {
  try {
    const { authUserId, email, name, image } = req.body;
    if (!authUserId || !email) {
      return res.status(400).json({ message: "authUserId and email are required" });
    }

    const user = await User.findOneAndUpdate(
      { authUserId },
      {
        $setOnInsert: {
          authUserId,
          role: "buyer",
          isVerifiedSeller: false,
        },
        $set: {
          email: email.toLowerCase().trim(),
          name: name?.trim() || email.split("@")[0],
          ...(image ? { image } : {}),
        },
      },
      { upsert: true, new: true }
    );

    return res.status(200).json({ user });
  } catch (err) {
    next(err);
  }
}