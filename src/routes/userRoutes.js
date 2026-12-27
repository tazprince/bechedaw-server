import { Router } from "express";
import { syncUserProfile, updateMe } from "../controllers/userSyncController.js";
import { requireAuth } from "../middleware/authMiddleware.js";

const router = Router();

router.post("/sync", syncUserProfile);
router.get("/me", requireAuth, (req, res) => {
  res.json({ user: req.user });
});
router.patch("/me", requireAuth, updateMe);
router.put("/me", requireAuth, updateMe);

export default router;