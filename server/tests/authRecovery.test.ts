import crypto from "crypto";
import bcrypt from "bcryptjs";
import request from "supertest";
import { createApp } from "../src/app";
import { prisma } from "../src/services/prisma";
import { emailService } from "../src/services/email.service";

const mockTx = {
  user: {
    update: jest.fn(),
  },
  authToken: {
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  },
};

jest.mock("../src/services/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    authToken: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    $transaction: jest.fn(async (fn: (tx: typeof mockTx) => Promise<unknown>) =>
      fn(mockTx)
    ),
  },
}));

const app = createApp();

describe("Task 8: Email Verification & Password Reset Security Tests", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (prisma.$transaction as jest.Mock).mockImplementation(
      async (fn: (tx: typeof mockTx) => Promise<unknown>) => fn(mockTx)
    );
  });

  describe("Anti-Enumeration", () => {
    it("forgot-password returns generic 200 even when email does not exist", async () => {
      const spy = jest
        .spyOn(emailService, "sendPasswordResetEmail")
        .mockResolvedValue();
      (prisma.user.findUnique as jest.Mock).mockResolvedValue(null);

      const res = await request(app)
        .post("/api/auth/forgot-password")
        .send({ email: "nonexistent@example.com" });

      expect(res.status).toBe(200);
      expect(res.body.message).toMatch(/if an account exists/i);
      expect(spy).not.toHaveBeenCalled();
      expect(mockTx.authToken.create).not.toHaveBeenCalled();
    });

    it("resend-verification returns generic 200 when email does not exist or is already verified", async () => {
      const spy = jest
        .spyOn(emailService, "sendVerificationEmail")
        .mockResolvedValue();

      (prisma.user.findUnique as jest.Mock).mockResolvedValueOnce(null);
      const res1 = await request(app)
        .post("/api/auth/resend-verification")
        .send({ email: "missing@example.com" });
      expect(res1.status).toBe(200);

      (prisma.user.findUnique as jest.Mock).mockResolvedValueOnce({
        id: "u-1",
        name: "Verified User",
        email: "verified@example.com",
        emailVerified: true,
      });
      const res2 = await request(app)
        .post("/api/auth/resend-verification")
        .send({ email: "verified@example.com" });
      expect(res2.status).toBe(200);
      expect(spy).not.toHaveBeenCalled();
    });
  });

  describe("Token Hashing & Invalidation", () => {
    it("stores SHA-256 hash instead of raw token and invalidates prior reset tokens", async () => {
      let sentUrl = "";
      jest
        .spyOn(emailService, "sendPasswordResetEmail")
        .mockImplementation(async (_to, _name, url) => {
          sentUrl = url;
        });

      (prisma.user.findUnique as jest.Mock).mockResolvedValue({
        id: "user-1",
        name: "Alice",
        email: "alice@example.com",
      });

      const res = await request(app)
        .post("/api/auth/forgot-password")
        .send({ email: "alice@example.com" });

      expect(res.status).toBe(200);
      expect(mockTx.authToken.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            userId: "user-1",
            type: "PASSWORD_RESET",
            usedAt: null,
          }),
        })
      );

      const rawToken = new URL(sentUrl).searchParams.get("token") || "";
      expect(rawToken).toHaveLength(64);
      const expectedHash = crypto.createHash("sha256").update(rawToken).digest("hex");

      expect(mockTx.authToken.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: "user-1",
            type: "PASSWORD_RESET",
            tokenHash: expectedHash,
          }),
        })
      );
      expect(mockTx.authToken.create).not.toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            tokenHash: rawToken,
          }),
        })
      );
    });
  });

  describe("Email Verification & Password Reset Execution", () => {
    it("verifies email and marks token used so it cannot be reused", async () => {
      const rawToken = "a".repeat(64);
      const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");

      (prisma.authToken.findUnique as jest.Mock).mockResolvedValueOnce({
        id: "tok-1",
        userId: "user-1",
        type: "EMAIL_VERIFICATION",
        tokenHash,
        expiresAt: new Date(Date.now() + 60_000),
        usedAt: null,
      });

      const res = await request(app)
        .post("/api/auth/verify-email")
        .send({ token: rawToken });

      expect(res.status).toBe(200);
      expect(mockTx.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "user-1" },
          data: expect.objectContaining({ emailVerified: true }),
        })
      );
      expect(mockTx.authToken.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "tok-1" },
          data: expect.objectContaining({ usedAt: expect.any(Date) }),
        })
      );

      // Replay attempt with usedAt populated
      (prisma.authToken.findUnique as jest.Mock).mockResolvedValueOnce({
        id: "tok-1",
        userId: "user-1",
        type: "EMAIL_VERIFICATION",
        tokenHash,
        expiresAt: new Date(Date.now() + 60_000),
        usedAt: new Date(),
      });

      const replayRes = await request(app)
        .post("/api/auth/verify-email")
        .send({ token: rawToken });
      expect(replayRes.status).toBe(400);
    });

    it("rejects expired password reset tokens", async () => {
      const rawToken = "b".repeat(64);
      (prisma.authToken.findUnique as jest.Mock).mockResolvedValue({
        id: "tok-exp",
        userId: "user-1",
        type: "PASSWORD_RESET",
        tokenHash: crypto.createHash("sha256").update(rawToken).digest("hex"),
        expiresAt: new Date(Date.now() - 10_000),
        usedAt: null,
      });

      const res = await request(app)
        .post("/api/auth/reset-password")
        .send({ token: rawToken, newPassword: "NewPassword123!" });

      expect(res.status).toBe(400);
      expect(mockTx.user.update).not.toHaveBeenCalled();
    });

    it("hashes new password with bcrypt and marks reset token used", async () => {
      const rawToken = "c".repeat(64);
      (prisma.authToken.findUnique as jest.Mock).mockResolvedValue({
        id: "tok-reset",
        userId: "user-1",
        type: "PASSWORD_RESET",
        tokenHash: crypto.createHash("sha256").update(rawToken).digest("hex"),
        expiresAt: new Date(Date.now() + 60_000),
        usedAt: null,
      });

      const res = await request(app)
        .post("/api/auth/reset-password")
        .send({ token: rawToken, newPassword: "NewStrongPassword99!" });

      expect(res.status).toBe(200);
      const updateCall = mockTx.user.update.mock.calls[0][0];
      expect(updateCall.where).toEqual({ id: "user-1" });
      const passwordMatches = await bcrypt.compare(
        "NewStrongPassword99!",
        updateCall.data.passwordHash
      );
      expect(passwordMatches).toBe(true);
      expect(mockTx.authToken.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "tok-reset" },
          data: expect.objectContaining({ usedAt: expect.any(Date) }),
        })
      );
    });
  });
});
