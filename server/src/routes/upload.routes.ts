import express, { Router } from "express";
import { uploadImage } from "../controllers/upload.controller";
import { authenticateJWT } from "../middlewares/auth";
import { createAuthRecoveryLimiter } from "../middlewares/rateLimit";
import { MAX_IMAGE_SIZE_BYTES } from "../services/imageValidation";

const router = Router();
const uploadLimiter = createAuthRecoveryLimiter(20);

router.post(
  "/image",
  authenticateJWT,
  uploadLimiter,
  express.raw({
    type: "*/*",
    limit: MAX_IMAGE_SIZE_BYTES + 1024,
  }),
  uploadImage
);

export default router;
