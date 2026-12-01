import { Router } from "express";
import {
  register,
  login,
  getMe,
  verifyEmail,
  resendVerification,
  forgotPassword,
  resetPassword,
} from "../controllers/auth.controller";
import { validateRequest } from "../middlewares/validate";
import { authenticateJWT, requireRole } from "../middlewares/auth";
import {
  registerSchema,
  loginSchema,
  verifyEmailSchema,
  resendVerificationSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
} from "../schemas";
import { authLimiter, createAuthRecoveryLimiter } from "../middlewares/rateLimit";

const router = Router();
const verifyEmailLimiter = createAuthRecoveryLimiter(10);
const resendVerificationLimiter = createAuthRecoveryLimiter(5);
const forgotPasswordLimiter = createAuthRecoveryLimiter(5);
const resetPasswordLimiter = createAuthRecoveryLimiter(10);

// Public routes with rate limiting and schema validation
router.post("/register", authLimiter, validateRequest(registerSchema), register);
router.post("/login", authLimiter, validateRequest(loginSchema), login);

// Email verification & password recovery routes (strict per-endpoint rate limiting)
router.post(
  "/verify-email",
  verifyEmailLimiter,
  validateRequest(verifyEmailSchema),
  verifyEmail
);
router.post(
  "/resend-verification",
  resendVerificationLimiter,
  validateRequest(resendVerificationSchema),
  resendVerification
);
router.post(
  "/forgot-password",
  forgotPasswordLimiter,
  validateRequest(forgotPasswordSchema),
  forgotPassword
);
router.post(
  "/reset-password",
  resetPasswordLimiter,
  validateRequest(resetPasswordSchema),
  resetPassword
);

// Protected profile route
router.get("/me", authenticateJWT, getMe);

// Dedicated mentor route for RBAC testing and verification
router.get(
  "/mentor-only",
  authenticateJWT,
  requireRole(["MENTOR"]),
  (_req, res) => {
    res.status(200).json({ message: "Welcome to the mentor exclusive area" });
  }
);

export default router;
