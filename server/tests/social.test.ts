import request from "supertest";
import jwt from "jsonwebtoken";
import { createApp } from "../src/app";
import { prisma } from "../src/services/prisma";
import { config } from "../src/config";

const mockTx = {
  projectLike: {
    findUnique: jest.fn(),
    create: jest.fn(),
    deleteMany: jest.fn(),
    count: jest.fn(),
  },
  projectComment: {
    create: jest.fn(),
  },
  notification: {
    create: jest.fn(),
  },
};

jest.mock("../src/services/prisma", () => ({
  prisma: {
    submission: {
      findUnique: jest.fn(),
    },
    projectLike: {
      findUnique: jest.fn(),
      create: jest.fn(),
      delete: jest.fn(),
      deleteMany: jest.fn(),
      count: jest.fn(),
    },
    projectComment: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      delete: jest.fn(),
    },
    notification: {
      create: jest.fn(),
    },
    $transaction: jest.fn(async (fn: (tx: typeof mockTx) => Promise<unknown>) =>
      fn(mockTx)
    ),
  },
}));

const app = createApp();

describe("Task 2: Approved Project Interaction Restrictions & Social Tests", () => {
  const studentToken = jwt.sign(
    { userId: "student-1", email: "student1@example.com", role: "STUDENT" },
    config.jwtSecret,
    { expiresIn: "1h" }
  );

  const otherStudentToken = jwt.sign(
    { userId: "student-2", email: "student2@example.com", role: "STUDENT" },
    config.jwtSecret,
    { expiresIn: "1h" }
  );

  const mentorToken = jwt.sign(
    { userId: "mentor-1", email: "mentor@example.com", role: "MENTOR" },
    config.jwtSecret,
    { expiresIn: "1h" }
  );

  beforeEach(() => {
    jest.clearAllMocks();
    (prisma.$transaction as jest.Mock).mockImplementation(
      async (fn: (tx: typeof mockTx) => Promise<unknown>) => fn(mockTx)
    );
  });

  describe("Authentication & Authorization Guards", () => {
    it("rejects unauthenticated like attempts with 401", async () => {
      const res = await request(app).post("/api/submissions/sub-1/like");
      expect(res.status).toBe(401);
    });

    it("rejects unauthenticated comment attempts with 401", async () => {
      const res = await request(app)
        .post("/api/submissions/sub-1/comments")
        .send({ content: "Nice project!" });
      expect(res.status).toBe(401);
    });

    it("rejects likes on PENDING submissions with 403 Forbidden", async () => {
      (prisma.submission.findUnique as jest.Mock).mockResolvedValue({
        id: "sub-pending",
        status: "PENDING",
      });

      const res = await request(app)
        .post("/api/submissions/sub-pending/like")
        .set("Authorization", `Bearer ${studentToken}`);

      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/approved/i);
      expect(mockTx.projectLike.create).not.toHaveBeenCalled();
    });

    it("rejects likes on REJECTED submissions with 403 Forbidden", async () => {
      (prisma.submission.findUnique as jest.Mock).mockResolvedValue({
        id: "sub-rejected",
        status: "REJECTED",
      });

      const res = await request(app)
        .post("/api/submissions/sub-rejected/like")
        .set("Authorization", `Bearer ${mentorToken}`);

      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/approved/i);
    });

    it("rejects comments on PENDING submissions with 403 Forbidden", async () => {
      (prisma.submission.findUnique as jest.Mock).mockResolvedValue({
        id: "sub-pending",
        status: "PENDING",
      });

      const res = await request(app)
        .post("/api/submissions/sub-pending/comments")
        .set("Authorization", `Bearer ${studentToken}`)
        .send({ content: "Cannot comment before approval" });

      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/approved/i);
      expect(mockTx.projectComment.create).not.toHaveBeenCalled();
    });

    it("rejects comments on REJECTED submissions with 403 Forbidden", async () => {
      (prisma.submission.findUnique as jest.Mock).mockResolvedValue({
        id: "sub-rejected",
        status: "REJECTED",
      });

      const res = await request(app)
        .post("/api/submissions/sub-rejected/comments")
        .set("Authorization", `Bearer ${studentToken}`)
        .send({ content: "Cannot comment on rejected work" });

      expect(res.status).toBe(403);
    });

    it("blocks public comment listing for non-approved submissions with 403", async () => {
      (prisma.submission.findUnique as jest.Mock).mockResolvedValue({
        id: "sub-pending",
        status: "PENDING",
      });

      const res = await request(app).get("/api/public/submissions/sub-pending/comments");
      expect(res.status).toBe(403);
      expect(prisma.projectComment.findMany).not.toHaveBeenCalled();
    });
  });

  describe("Approved Submission Likes & Concurrency", () => {
    it("allows liking an APPROVED project and returns updated count", async () => {
      (prisma.submission.findUnique as jest.Mock).mockResolvedValue({
        id: "sub-approved",
        status: "APPROVED",
      });
      mockTx.projectLike.findUnique.mockResolvedValue(null);
      mockTx.projectLike.create.mockResolvedValue({ id: "like-1" });
      mockTx.projectLike.count.mockResolvedValue(1);

      const res = await request(app)
        .post("/api/submissions/sub-approved/like")
        .set("Authorization", `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        message: "Project liked",
        isLiked: true,
        likesCount: 1,
      });
    });

    it("allows unliking an already-liked APPROVED project", async () => {
      (prisma.submission.findUnique as jest.Mock).mockResolvedValue({
        id: "sub-approved",
        status: "APPROVED",
      });
      mockTx.projectLike.findUnique.mockResolvedValue({ id: "like-1" });
      mockTx.projectLike.deleteMany.mockResolvedValue({ count: 1 });
      mockTx.projectLike.count.mockResolvedValue(0);

      const res = await request(app)
        .post("/api/submissions/sub-approved/like")
        .set("Authorization", `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        message: "Project unliked",
        isLiked: false,
        likesCount: 0,
      });
    });

    it("handles concurrent double-like race condition (P2002) without duplicate or 500", async () => {
      (prisma.submission.findUnique as jest.Mock).mockResolvedValue({
        id: "sub-approved",
        status: "APPROVED",
      });
      mockTx.projectLike.findUnique.mockResolvedValue(null);
      mockTx.projectLike.create.mockRejectedValue({ code: "P2002" });
      mockTx.projectLike.count.mockResolvedValue(1);

      const res = await request(app)
        .post("/api/submissions/sub-approved/like")
        .set("Authorization", `Bearer ${studentToken}`);

      expect(res.status).toBe(200);
      expect(res.body.isLiked).toBe(true);
      expect(res.body.likesCount).toBe(1);
    });
  });

  describe("Approved Submission Comments & Ownership", () => {
    it("allows authenticated user to comment on an APPROVED project", async () => {
      (prisma.submission.findUnique as jest.Mock).mockResolvedValue({
        id: "sub-approved",
        status: "APPROVED",
      });
      mockTx.projectComment.create.mockResolvedValue({
        id: "comment-1",
        content: "Great engineering!",
        createdAt: new Date(),
        userId: "student-1",
        user: { id: "student-1", name: "Alice", role: "STUDENT" },
      });

      const res = await request(app)
        .post("/api/submissions/sub-approved/comments")
        .set("Authorization", `Bearer ${studentToken}`)
        .send({ content: "Great engineering!" });

      expect(res.status).toBe(201);
      expect(res.body.comment.content).toBe("Great engineering!");
    });

    it("prevents deleting another user's comment (403) while allowing owner or mentor", async () => {
      (prisma.projectComment.findUnique as jest.Mock).mockResolvedValue({
        id: "comment-1",
        userId: "student-1",
      });

      const forbiddenRes = await request(app)
        .delete("/api/comments/comment-1")
        .set("Authorization", `Bearer ${otherStudentToken}`);
      expect(forbiddenRes.status).toBe(403);

      const mentorRes = await request(app)
        .delete("/api/comments/comment-1")
        .set("Authorization", `Bearer ${mentorToken}`);
      expect(mentorRes.status).toBe(200);
    });
  });
});
