import request from "supertest";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { createApp } from "../src/app";
import { prisma } from "../src/services/prisma";
import { config } from "../src/config";

jest.mock("../src/services/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
  },
}));

const app = createApp();

describe("Task 6: User Profile Get & Update API Tests", () => {
  const token = jwt.sign(
    { userId: "user-1", email: "user1@example.com", role: "STUDENT" },
    config.jwtSecret,
    { expiresIn: "1h" }
  );

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("GET /api/users/me returns authenticated user profile", async () => {
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({
      id: "user-1",
      name: "Alice Student",
      email: "user1@example.com",
      role: "STUDENT",
      createdAt: new Date("2026-01-15T00:00:00Z"),
      updatedAt: new Date("2026-01-15T00:00:00Z"),
    });

    const res = await request(app)
      .get("/api/users/me")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.user.name).toBe("Alice Student");
    expect(res.body.user.createdAt).toBeDefined();
  });

  it("PATCH /api/users/me updates display name and returns updated user", async () => {
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({
      id: "user-1",
      name: "Alice Student",
      email: "user1@example.com",
      role: "STUDENT",
      passwordHash: "hashed",
    });

    (prisma.user.update as jest.Mock).mockResolvedValue({
      id: "user-1",
      name: "Alice Updated",
      email: "user1@example.com",
      role: "STUDENT",
      createdAt: new Date("2026-01-15T00:00:00Z"),
      updatedAt: new Date("2026-12-01T00:00:00Z"),
    });

    const res = await request(app)
      .patch("/api/users/me")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "  Alice Updated  " });

    expect(res.status).toBe(200);
    expect(res.body.user.name).toBe("Alice Updated");
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "user-1" },
        data: { name: "Alice Updated" },
      })
    );
  });

  it("PATCH /api/users/me rejects incorrect currentPassword when changing password", async () => {
    const hash = await bcrypt.hash("CorrectPass123", 10);
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({
      id: "user-1",
      name: "Alice Student",
      email: "user1@example.com",
      role: "STUDENT",
      passwordHash: hash,
    });

    const res = await request(app)
      .patch("/api/users/me")
      .set("Authorization", `Bearer ${token}`)
      .send({
        currentPassword: "WrongPassword",
        newPassword: "NewSecurePassword123",
      });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/incorrect/i);
    expect(prisma.user.update).not.toHaveBeenCalled();
  });
});
