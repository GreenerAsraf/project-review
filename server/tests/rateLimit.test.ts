import request from "supertest";
import jwt from "jsonwebtoken";
import { createApp } from "../src/app";
import { prisma } from "../src/services/prisma";
import { config } from "../src/config";

jest.mock("../src/services/prisma", () => {
  const mockPrisma: Record<string, unknown> = {
    user: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    submission: {
      findUnique: jest.fn(),
    },
    projectComment: {
      create: jest.fn(),
    },
    notification: {
      create: jest.fn(),
    },
  };
  mockPrisma.$transaction = jest.fn(async (fn: (tx: typeof mockPrisma) => Promise<unknown>) =>
    fn(mockPrisma)
  );
  return { prisma: mockPrisma };
});

const app = createApp();

describe("Task 11: User-Scoped Rate Limiting & 429 Retry-After Tests", () => {
  const userAToken = jwt.sign(
    { userId: "rate-user-a", email: "a@example.com", role: "STUDENT" },
    config.jwtSecret,
    { expiresIn: "1h" }
  );

  const userBToken = jwt.sign(
    { userId: "rate-user-b", email: "b@example.com", role: "STUDENT" },
    config.jwtSecret,
    { expiresIn: "1h" }
  );

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("enforces profileUpdateLimiter on PATCH /api/users/me (429 + Retry-After) without blocking another user on same IP", async () => {
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({
      id: "rate-user-a",
      name: "User A",
      email: "a@example.com",
      role: "STUDENT",
      passwordHash: "hash",
    });
    (prisma.user.update as jest.Mock).mockResolvedValue({
      id: "rate-user-a",
      name: "User A Updated",
      email: "a@example.com",
      role: "STUDENT",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // Exhaust User A's 15-request budget
    for (let i = 0; i < 15; i++) {
      const res = await request(app)
        .patch("/api/users/me")
        .set("Authorization", `Bearer ${userAToken}`)
        .send({ name: "User A Updated" });
      expect(res.status).toBe(200);
    }

    // 16th request for User A returns 429 with Retry-After header
    const blockedRes = await request(app)
      .patch("/api/users/me")
      .set("Authorization", `Bearer ${userAToken}`)
      .send({ name: "User A Blocked" });

    expect(blockedRes.status).toBe(429);
    expect(blockedRes.headers["retry-after"]).toBeDefined();
    expect(blockedRes.body.message).toMatch(/too many profile update/i);

    // User B on the exact same IP is NOT blocked
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({
      id: "rate-user-b",
      name: "User B",
      email: "b@example.com",
      role: "STUDENT",
      passwordHash: "hash",
    });
    (prisma.user.update as jest.Mock).mockResolvedValue({
      id: "rate-user-b",
      name: "User B Updated",
      email: "b@example.com",
      role: "STUDENT",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const userBRes = await request(app)
      .patch("/api/users/me")
      .set("Authorization", `Bearer ${userBToken}`)
      .send({ name: "User B Updated" });

    expect(userBRes.status).toBe(200);
  });

  it("enforces commentLimiter on POST /api/submissions/:id/comments with 429 + Retry-After", async () => {
    (prisma.submission.findUnique as jest.Mock).mockResolvedValue({
      id: "sub-approved",
      status: "APPROVED",
    });
    (prisma.projectComment.create as jest.Mock).mockResolvedValue({
      id: "c-1",
      content: "Nice!",
      createdAt: new Date(),
      userId: "rate-user-a",
      user: { id: "rate-user-a", name: "User A", role: "STUDENT" },
    });

    for (let i = 0; i < 20; i++) {
      const res = await request(app)
        .post("/api/submissions/sub-approved/comments")
        .set("Authorization", `Bearer ${userAToken}`)
        .send({ content: "Nice project!" });
      expect(res.status).toBe(201);
    }

    const blocked = await request(app)
      .post("/api/submissions/sub-approved/comments")
      .set("Authorization", `Bearer ${userAToken}`)
      .send({ content: "Spam comment" });

    expect(blocked.status).toBe(429);
    expect(blocked.headers["retry-after"]).toBeDefined();
  });
});
