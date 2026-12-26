import { Router } from "express";
import { syncUserProfile } from "../controllers/userSyncController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();

router.post("/sync", syncUserProfile);
router.get("/me", requireAuth, (req, res) => {
  res.json({ user: req.user });
});

export default router;