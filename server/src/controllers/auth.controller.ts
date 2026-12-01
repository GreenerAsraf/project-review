import { Request, Response } from "express";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { prisma } from "../services/prisma";
import { config } from "../config";
import { emailService } from "../services/email.service";
import {
  RegisterInput,
  LoginInput,
  VerifyEmailInput,
  ResendVerificationInput,
  ForgotPasswordInput,
  ResetPasswordInput,
} from "../schemas";
import { AuthenticatedRequest } from "../middlewares/auth";

const BCRYPT_SALT_ROUNDS = 12;
const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000; // 1 hour

function hashToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

function generateSecureToken(): { rawToken: string; tokenHash: string } {
  const rawToken = crypto.randomBytes(32).toString("hex");
  return { rawToken, tokenHash: hashToken(rawToken) };
}

export const register = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, email, password } = req.body as RegisterInput;

    const existingUser = await prisma.user.findUnique({
      where: { email },
    });

    if (existingUser) {
      res.status(409).json({ message: "An account with this email already exists" });
      return;
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);

    // Security rule: Public signup always assigns STUDENT role.
    // Client cannot override role or id.
    const user = await prisma.user.create({
      data: {
        name,
        email,
        passwordHash,
        role: "STUDENT",
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        avatarUrl: true,
        emailVerified: true,
        createdAt: true,
      },
    });

    // Issue email verification token if authToken delegate is available; never log raw token
    try {
      if (prisma.authToken) {
        const { rawToken, tokenHash } = generateSecureToken();
        await prisma.authToken.create({
          data: {
            userId: user.id,
            type: "EMAIL_VERIFICATION",
            tokenHash,
            expiresAt: new Date(Date.now() + EMAIL_VERIFICATION_TTL_MS),
          },
        });
        const verifyUrl = `${config.clientUrl}/verify-email?token=${rawToken}`;
        await emailService.sendVerificationEmail(user.email, user.name, verifyUrl);
      }
    } catch (emailErr) {
      console.error("Verification email dispatch warning:", emailErr);
    }

    const token = jwt.sign(
      { userId: user.id, email: user.email, role: user.role },
      config.jwtSecret,
      { expiresIn: config.jwtExpiresIn } as jwt.SignOptions
    );

    res.status(201).json({
      message: "Student account registered successfully",
      user,
      token,
    });
  } catch (error) {
    console.error("Register error:", error);
    res.status(500).json({ message: "An unexpected error occurred. Please try again later." });
  }
};

export const login = async (req: Request, res: Response): Promise<void> => {
  try {
    const { email, password } = req.body as LoginInput;

    const user = await prisma.user.findUnique({
      where: { email },
    });

    // Constant-time check or generic message to prevent user enumeration
    if (!user) {
      res.status(401).json({ message: "Invalid email or password" });
      return;
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      res.status(401).json({ message: "Invalid email or password" });
      return;
    }

    const token = jwt.sign(
      { userId: user.id, email: user.email, role: user.role },
      config.jwtSecret,
      { expiresIn: config.jwtExpiresIn } as jwt.SignOptions
    );

    res.status(200).json({
      message: "Login successful",
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        avatarUrl: user.avatarUrl,
        emailVerified: user.emailVerified,
        createdAt: user.createdAt,
      },
      token,
    });
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({ message: "An unexpected error occurred. Please try again later." });
  }
};

export const getMe = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    // Identity derived exclusively from verified JWT token
    if (!req.user) {
      res.status(401).json({ message: "Authentication required" });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { id: req.user.userId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        avatarUrl: true,
        emailVerified: true,
        createdAt: true,
      },
    });

    if (!user) {
      res.status(404).json({ message: "User account not found" });
      return;
    }

    res.status(200).json({ user });
  } catch (error) {
    console.error("GetMe error:", error);
    res.status(500).json({ message: "An unexpected error occurred. Please try again later." });
  }
};

export const verifyEmail = async (req: Request, res: Response): Promise<void> => {
  try {
    const { token } = req.body as VerifyEmailInput;
    const tokenHash = hashToken(token);

    const record = await prisma.authToken.findUnique({
      where: { tokenHash },
    });

    if (
      !record ||
      record.type !== "EMAIL_VERIFICATION" ||
      record.usedAt !== null ||
      record.expiresAt <= new Date()
    ) {
      res.status(400).json({ message: "Verification link is invalid or has expired." });
      return;
    }

    const now = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: record.userId },
        data: {
          emailVerified: true,
          emailVerifiedAt: now,
        },
      });

      await tx.authToken.update({
        where: { id: record.id },
        data: { usedAt: now },
      });

      // Invalidate any other unused verification tokens for this user
      await tx.authToken.updateMany({
        where: {
          userId: record.userId,
          type: "EMAIL_VERIFICATION",
          usedAt: null,
          id: { not: record.id },
        },
        data: { usedAt: now },
      });
    });

    res.status(200).json({ message: "Email address verified successfully." });
  } catch (error) {
    console.error("Verify email error:", error);
    res.status(500).json({ message: "Failed to verify email address." });
  }
};

export const resendVerification = async (
  req: Request,
  res: Response
): Promise<void> => {
  const genericResponse = {
    message:
      "If an unverified account exists for that email, a verification link has been sent.",
  };

  try {
    const { email } = req.body as ResendVerificationInput;

    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, name: true, email: true, emailVerified: true },
    });

    // Anti-enumeration: Always return generic 200 regardless of account existence/status
    if (!user || user.emailVerified) {
      res.status(200).json(genericResponse);
      return;
    }

    const { rawToken, tokenHash } = generateSecureToken();
    const now = new Date();

    await prisma.$transaction(async (tx) => {
      await tx.authToken.updateMany({
        where: {
          userId: user.id,
          type: "EMAIL_VERIFICATION",
          usedAt: null,
        },
        data: { usedAt: now },
      });

      await tx.authToken.create({
        data: {
          userId: user.id,
          type: "EMAIL_VERIFICATION",
          tokenHash,
          expiresAt: new Date(Date.now() + EMAIL_VERIFICATION_TTL_MS),
        },
      });
    });

    const verifyUrl = `${config.clientUrl}/verify-email?token=${rawToken}`;
    await emailService.sendVerificationEmail(user.email, user.name, verifyUrl);

    res.status(200).json(genericResponse);
  } catch (error) {
    console.error("Resend verification error:", error);
    res.status(200).json(genericResponse);
  }
};

export const forgotPassword = async (req: Request, res: Response): Promise<void> => {
  const genericResponse = {
    message:
      "If an account exists for that email, a password reset link has been sent.",
  };

  try {
    const { email } = req.body as ForgotPasswordInput;

    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, name: true, email: true },
    });

    // Anti-enumeration: Never disclose whether email is registered
    if (!user) {
      res.status(200).json(genericResponse);
      return;
    }

    const { rawToken, tokenHash } = generateSecureToken();
    const now = new Date();

    await prisma.$transaction(async (tx) => {
      // Invalidate previous unused reset tokens for this user
      await tx.authToken.updateMany({
        where: {
          userId: user.id,
          type: "PASSWORD_RESET",
          usedAt: null,
        },
        data: { usedAt: now },
      });

      await tx.authToken.create({
        data: {
          userId: user.id,
          type: "PASSWORD_RESET",
          tokenHash,
          expiresAt: new Date(Date.now() + PASSWORD_RESET_TTL_MS),
        },
      });
    });

    const resetUrl = `${config.clientUrl}/reset-password?token=${rawToken}`;
    await emailService.sendPasswordResetEmail(user.email, user.name, resetUrl);

    res.status(200).json(genericResponse);
  } catch (error) {
    console.error("Forgot password error:", error);
    res.status(200).json(genericResponse);
  }
};

export const resetPassword = async (req: Request, res: Response): Promise<void> => {
  try {
    const { token, newPassword } = req.body as ResetPasswordInput;
    const tokenHash = hashToken(token);

    const record = await prisma.authToken.findUnique({
      where: { tokenHash },
    });

    if (
      !record ||
      record.type !== "PASSWORD_RESET" ||
      record.usedAt !== null ||
      record.expiresAt <= new Date()
    ) {
      res.status(400).json({ message: "Password reset link is invalid or has expired." });
      return;
    }

    const passwordHash = await bcrypt.hash(newPassword, BCRYPT_SALT_ROUNDS);
    const now = new Date();

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: record.userId },
        data: { passwordHash },
      });

      await tx.authToken.update({
        where: { id: record.id },
        data: { usedAt: now },
      });

      // Invalidate any other unused reset tokens for this user
      await tx.authToken.updateMany({
        where: {
          userId: record.userId,
          type: "PASSWORD_RESET",
          usedAt: null,
          id: { not: record.id },
        },
        data: { usedAt: now },
      });
    });

    res.status(200).json({ message: "Password has been reset successfully. You may now sign in." });
  } catch (error) {
    console.error("Reset password error:", error);
    res.status(500).json({ message: "Failed to reset password. Please try again later." });
  }
};
