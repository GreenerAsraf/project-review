import request from "supertest";
import jwt from "jsonwebtoken";
import { createApp } from "../src/app";
import { prisma } from "../src/services/prisma";
import { config } from "../src/config";

const mockTx = {
  submission: {
    update: jest.fn(),
  },
  submissionReview: {
    upsert: jest.fn(),
    findMany: jest.fn(),
    update: jest.fn(),
  },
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
    submissionReview: {
      findUnique: jest.fn(),
    },
    notification: {
      count: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      create: jest.fn(),
    },
    $transaction: jest.fn(async (fn: (tx: typeof mockTx) => Promise<unknown>) =>
      fn(mockTx)
    ),
  },
}));

const app = createApp();

describe("Task 12: Notification System — Transactions & Ownership Isolation", () => {
  const student1Token = jwt.sign(
    { userId: "student-1", email: "s1@example.com", role: "STUDENT" },
    config.jwtSecret,
    { expiresIn: "1h" }
  );

  const student2Token = jwt.sign(
    { userId: "student-2", email: "s2@example.com", role: "STUDENT" },
    config.jwtSecret,
    { expiresIn: "1h" }
  );

  const mentorToken = jwt.sign(
    { userId: "mentor-1", email: "m1@example.com", role: "MENTOR" },
    config.jwtSecret,
    { expiresIn: "1h" }
  );

  beforeEach(() => {
    jest.clearAllMocks();
    (prisma.$transaction as jest.Mock).mockImplementation(
      async (fn: (tx: typeof mockTx) => Promise<unknown>) => fn(mockTx)
    );
  });

  describe("Transactional Notification Creation", () => {
    it("creates SUBMISSION_APPROVED notification inside transaction on mentor approval", async () => {
      (prisma.submission.findUnique as jest.Mock).mockResolvedValue({
        id: "sub-1",
        studentId: "student-1",
        projectName: "Cloud Portfolio",
        status: "PENDING",
      });
      mockTx.submissionReview.upsert.mockResolvedValue({ id: "rev-1" });
      mockTx.submissionReview.findMany.mockResolvedValue([{ rating: 5 }]);
      mockTx.submission.update.mockResolvedValue({
        id: "sub-1",
        projectName: "Cloud Portfolio",
        status: "APPROVED",
        rating: 5,
        student: { id: "student-1", name: "Alice", email: "s1@example.com" },
      });
      mockTx.notification.create.mockResolvedValue({ id: "notif-1" });

      const res = await request(app)
        .patch("/api/mentor/submissions/sub-1/status")
        .set("Authorization", `Bearer ${mentorToken}`)
        .send({ status: "APPROVED", rating: 5, feedback: "Great work!" });

      expect(res.status).toBe(200);
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(mockTx.notification.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: "student-1",
            actorId: "mentor-1",
            submissionId: "sub-1",
            type: "SUBMISSION_APPROVED",
            link: "/showcase?project=sub-1",
          }),
        })
      );
    });

    it("creates SUBMISSION_REJECTED notification inside transaction on mentor rejection", async () => {
      (prisma.submission.findUnique as jest.Mock).mockResolvedValue({
        id: "sub-2",
        studentId: "student-1",
        projectName: "API Gateway",
        status: "PENDING",
      });
      mockTx.submissionReview.upsert.mockResolvedValue({ id: "rev-2" });
      mockTx.submission.update.mockResolvedValue({
        id: "sub-2",
        projectName: "API Gateway",
        status: "REJECTED",
        student: { id: "student-1", name: "Alice", email: "s1@example.com" },
      });
      mockTx.notification.create.mockResolvedValue({ id: "notif-2" });

      const res = await request(app)
        .patch("/api/mentor/submissions/sub-2/status")
        .set("Authorization", `Bearer ${mentorToken}`)
        .send({ status: "REJECTED", feedback: "Please add unit tests." });

      expect(res.status).toBe(200);
      expect(mockTx.notification.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: "student-1",
            type: "SUBMISSION_REJECTED",
            link: "/student",
          }),
        })
      );
    });

    it("creates SUBMISSION_FEEDBACK notification inside transaction when mentor updates review", async () => {
      (prisma.submissionReview.findUnique as jest.Mock).mockResolvedValue({
        id: "rev-1",
        submissionId: "sub-1",
        reviewerId: "mentor-1",
        submission: {
          id: "sub-1",
          studentId: "student-1",
          projectName: "Cloud Portfolio",
        },
      });
      mockTx.submissionReview.update.mockResolvedValue({
        id: "rev-1",
        feedback: "Updated notes on caching",
      });

      const res = await request(app)
        .patch("/api/mentor/reviews/rev-1")
        .set("Authorization", `Bearer ${mentorToken}`)
        .send({ feedback: "Updated notes on caching" });

      expect(res.status).toBe(200);
      expect(mockTx.notification.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: "student-1",
            actorId: "mentor-1",
            type: "SUBMISSION_FEEDBACK",
          }),
        })
      );
    });

    it("creates PROJECT_LIKED notification for peer like and excludes self-like", async () => {
      (prisma.submission.findUnique as jest.Mock).mockResolvedValue({
        id: "sub-1",
        status: "APPROVED",
        studentId: "student-1",
        projectName: "Cloud Portfolio",
      });
      mockTx.projectLike.findUnique.mockResolvedValue(null);
      mockTx.projectLike.create.mockResolvedValue({ id: "like-1" });
      mockTx.projectLike.count.mockResolvedValue(1);

      // Peer like by student-2 -> notifies student-1
      const peerRes = await request(app)
        .post("/api/submissions/sub-1/like")
        .set("Authorization", `Bearer ${student2Token}`);

      expect(peerRes.status).toBe(200);
      expect(mockTx.notification.create).toHaveBeenCalledTimes(1);
      expect(mockTx.notification.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: "student-1",
            actorId: "student-2",
            type: "PROJECT_LIKED",
          }),
        })
      );

      jest.clearAllMocks();
      (prisma.$transaction as jest.Mock).mockImplementation(
        async (fn: (tx: typeof mockTx) => Promise<unknown>) => fn(mockTx)
      );
      (prisma.submission.findUnique as jest.Mock).mockResolvedValue({
        id: "sub-1",
        status: "APPROVED",
        studentId: "student-1",
        projectName: "Cloud Portfolio",
      });
      mockTx.projectLike.findUnique.mockResolvedValue(null);
      mockTx.projectLike.create.mockResolvedValue({ id: "like-2" });
      mockTx.projectLike.count.mockResolvedValue(2);

      // Self like by student-1 -> excluded
      const selfRes = await request(app)
        .post("/api/submissions/sub-1/like")
        .set("Authorization", `Bearer ${student1Token}`);

      expect(selfRes.status).toBe(200);
      expect(mockTx.notification.create).not.toHaveBeenCalled();
    });

    it("creates PROJECT_COMMENTED notification for peer comment and excludes self-comment", async () => {
      (prisma.submission.findUnique as jest.Mock).mockResolvedValue({
        id: "sub-1",
        status: "APPROVED",
        studentId: "student-1",
        projectName: "Cloud Portfolio",
      });
      mockTx.projectComment.create.mockResolvedValue({
        id: "c-1",
        content: "Awesome architecture!",
        createdAt: new Date(),
        userId: "student-2",
        user: { id: "student-2", name: "Bob", role: "STUDENT" },
      });

      const peerRes = await request(app)
        .post("/api/submissions/sub-1/comments")
        .set("Authorization", `Bearer ${student2Token}`)
        .send({ content: "Awesome architecture!" });

      expect(peerRes.status).toBe(201);
      expect(mockTx.notification.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            userId: "student-1",
            actorId: "student-2",
            type: "PROJECT_COMMENTED",
          }),
        })
      );

      jest.clearAllMocks();
      (prisma.$transaction as jest.Mock).mockImplementation(
        async (fn: (tx: typeof mockTx) => Promise<unknown>) => fn(mockTx)
      );
      (prisma.submission.findUnique as jest.Mock).mockResolvedValue({
        id: "sub-1",
        status: "APPROVED",
        studentId: "student-1",
        projectName: "Cloud Portfolio",
      });
      mockTx.projectComment.create.mockResolvedValue({
        id: "c-2",
        content: "Thanks everyone!",
        createdAt: new Date(),
        userId: "student-1",
        user: { id: "student-1", name: "Alice", role: "STUDENT" },
      });

      const selfRes = await request(app)
        .post("/api/submissions/sub-1/comments")
        .set("Authorization", `Bearer ${student1Token}`)
        .send({ content: "Thanks everyone!" });

      expect(selfRes.status).toBe(201);
      expect(mockTx.notification.create).not.toHaveBeenCalled();
    });
  });

  describe("Notification Endpoints & Ownership Isolation", () => {
    it("rejects unauthenticated requests with 401", async () => {
      const res = await request(app).get("/api/notifications");
      expect(res.status).toBe(401);
    });

    it("lists paginated notifications scoped strictly to authenticated user", async () => {
      (prisma.notification.count as jest.Mock)
        .mockResolvedValueOnce(1)
        .mockResolvedValueOnce(1);
      (prisma.notification.findMany as jest.Mock).mockResolvedValue([
        {
          id: "notif-1",
          type: "PROJECT_LIKED",
          title: "Someone liked your project",
          message: "Your project received a new like!",
          readAt: null,
          createdAt: new Date(),
        },
      ]);

      const res = await request(app)
        .get("/api/notifications?page=1&pageSize=10")
        .set("Authorization", `Bearer ${student1Token}`);

      expect(res.status).toBe(200);
      expect(res.body.unreadCount).toBe(1);
      expect(res.body.notifications).toHaveLength(1);
      expect(prisma.notification.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: "student-1" },
          skip: 0,
          take: 10,
        })
      );
    });

    it("returns unread notification count for authenticated user", async () => {
      (prisma.notification.count as jest.Mock).mockResolvedValue(3);

      const res = await request(app)
        .get("/api/notifications/unread-count")
        .set("Authorization", `Bearer ${student1Token}`);

      expect(res.status).toBe(200);
      expect(res.body.unreadCount).toBe(3);
      expect(prisma.notification.count).toHaveBeenCalledWith({
        where: { userId: "student-1", readAt: null },
      });
    });

    it("prevents marking another user's notification as read (403 Forbidden)", async () => {
      (prisma.notification.findUnique as jest.Mock).mockResolvedValue({
        id: "notif-owned-by-1",
        userId: "student-1",
        readAt: null,
      });

      const res = await request(app)
        .patch("/api/notifications/notif-owned-by-1/read")
        .set("Authorization", `Bearer ${student2Token}`);

      expect(res.status).toBe(403);
      expect(prisma.notification.update).not.toHaveBeenCalled();
    });

    it("allows owner to mark notification read and mark all read", async () => {
      (prisma.notification.findUnique as jest.Mock).mockResolvedValue({
        id: "notif-1",
        userId: "student-1",
        readAt: null,
      });
      (prisma.notification.update as jest.Mock).mockResolvedValue({
        id: "notif-1",
        readAt: new Date(),
      });

      const singleRes = await request(app)
        .patch("/api/notifications/notif-1/read")
        .set("Authorization", `Bearer ${student1Token}`);

      expect(singleRes.status).toBe(200);
      expect(singleRes.body.notification.readAt).toBeTruthy();

      (prisma.notification.updateMany as jest.Mock).mockResolvedValue({ count: 4 });
      const allRes = await request(app)
        .patch("/api/notifications/read-all")
        .set("Authorization", `Bearer ${student1Token}`);

      expect(allRes.status).toBe(200);
      expect(allRes.body.updatedCount).toBe(4);
      expect(prisma.notification.updateMany).toHaveBeenCalledWith({
        where: { userId: "student-1", readAt: null },
        data: { readAt: expect.any(Date) },
      });
    });
  });
});
