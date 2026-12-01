import request from "supertest";
import jwt from "jsonwebtoken";
import { createApp } from "../src/app";
import { prisma } from "../src/services/prisma";
import { config } from "../src/config";

const mockTx = {
  submissionHistory: {
    create: jest.fn(),
  },
  submission: {
    update: jest.fn(),
  },
};

jest.mock("../src/services/prisma", () => ({
  prisma: {
    submission: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    $transaction: jest.fn(async (fn: (tx: typeof mockTx) => Promise<unknown>) =>
      fn(mockTx)
    ),
  },
}));

const app = createApp();

describe("Task 7: Rejected Submission Resubmission Workflow", () => {
  const ownerToken = jwt.sign(
    { userId: "student-owner", email: "owner@example.com", role: "STUDENT" },
    config.jwtSecret,
    { expiresIn: "1h" }
  );

  const otherStudentToken = jwt.sign(
    { userId: "student-other", email: "other@example.com", role: "STUDENT" },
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

  it("rejects unauthenticated resubmit with 401", async () => {
    const res = await request(app).post("/api/submissions/sub-1/resubmit").send({});
    expect(res.status).toBe(401);
  });

  it("rejects MENTOR role from resubmitting with 403", async () => {
    const res = await request(app)
      .post("/api/submissions/sub-1/resubmit")
      .set("Authorization", `Bearer ${mentorToken}`)
      .send({});
    expect(res.status).toBe(403);
  });

  it("rejects non-owner STUDENT with 403", async () => {
    (prisma.submission.findUnique as jest.Mock).mockResolvedValue({
      id: "sub-1",
      studentId: "student-owner",
      status: "REJECTED",
    });

    const res = await request(app)
      .post("/api/submissions/sub-1/resubmit")
      .set("Authorization", `Bearer ${otherStudentToken}`)
      .send({});
    expect(res.status).toBe(403);
    expect(mockTx.submission.update).not.toHaveBeenCalled();
  });

  it("rejects resubmitting a PENDING submission (400)", async () => {
    (prisma.submission.findUnique as jest.Mock).mockResolvedValue({
      id: "sub-1",
      studentId: "student-owner",
      status: "PENDING",
    });

    const res = await request(app)
      .post("/api/submissions/sub-1/resubmit")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({});

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/Only rejected submissions/i);
    expect(mockTx.submission.update).not.toHaveBeenCalled();
  });

  it("rejects resubmitting an APPROVED submission (400)", async () => {
    (prisma.submission.findUnique as jest.Mock).mockResolvedValue({
      id: "sub-1",
      studentId: "student-owner",
      status: "APPROVED",
    });

    const res = await request(app)
      .post("/api/submissions/sub-1/resubmit")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({});

    expect(res.status).toBe(400);
    expect(mockTx.submission.update).not.toHaveBeenCalled();
  });

  it("transitions REJECTED -> PENDING inside transaction and preserves previous review history", async () => {
    const reviewedAt = new Date("2026-11-28T10:00:00Z");

    (prisma.submission.findUnique as jest.Mock).mockResolvedValue({
      id: "sub-rejected",
      studentId: "student-owner",
      status: "REJECTED",
      rating: 2,
      feedback: "Please add unit tests and fix mobile layout.",
      reviewedAt,
    });

    mockTx.submissionHistory.create.mockResolvedValue({
      id: "hist-1",
      eventType: "RESUBMITTED",
      previousStatus: "REJECTED",
      newStatus: "PENDING",
      rating: 2,
      feedback: "Please add unit tests and fix mobile layout.",
      reviewedAt,
      note: "Added unit tests and fixed responsive grid.",
      createdAt: new Date(),
    });

    mockTx.submission.update.mockResolvedValue({
      id: "sub-rejected",
      projectName: "Updated Project",
      status: "PENDING",
      rating: 2,
      feedback: "Please add unit tests and fix mobile layout.",
      reviewedAt,
      resubmittedAt: new Date(),
      resubmissionCount: 1,
    });

    const res = await request(app)
      .post("/api/submissions/sub-rejected/resubmit")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({
        projectName: "Updated Project",
        note: "Added unit tests and fixed responsive grid.",
      });

    expect(res.status).toBe(200);
    expect(res.body.submission.status).toBe("PENDING");
    expect(res.body.submission.resubmissionCount).toBe(1);
    expect(res.body.historyEntry.previousStatus).toBe("REJECTED");
    expect(res.body.historyEntry.feedback).toBe("Please add unit tests and fix mobile layout.");

    expect(mockTx.submissionHistory.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          submissionId: "sub-rejected",
          eventType: "RESUBMITTED",
          previousStatus: "REJECTED",
          newStatus: "PENDING",
          rating: 2,
          feedback: "Please add unit tests and fix mobile layout.",
          note: "Added unit tests and fixed responsive grid.",
          actorId: "student-owner",
        }),
      })
    );

    expect(mockTx.submission.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "sub-rejected" },
        data: expect.objectContaining({
          projectName: "Updated Project",
          status: "PENDING",
          resubmissionCount: { increment: 1 },
        }),
      })
    );
  });

  it("allows editing REJECTED submissions via PATCH /api/submissions/:id while blocking APPROVED", async () => {
    (prisma.submission.findUnique as jest.Mock).mockResolvedValueOnce({
      id: "sub-rejected",
      studentId: "student-owner",
      status: "REJECTED",
    });
    (prisma.submission.update as jest.Mock).mockResolvedValueOnce({
      id: "sub-rejected",
      projectName: "Fixed Title",
      status: "REJECTED",
    });

    const editRejectedRes = await request(app)
      .patch("/api/submissions/sub-rejected")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ projectName: "Fixed Title" });

    expect(editRejectedRes.status).toBe(200);

    (prisma.submission.findUnique as jest.Mock).mockResolvedValueOnce({
      id: "sub-approved",
      studentId: "student-owner",
      status: "APPROVED",
    });

    const editApprovedRes = await request(app)
      .patch("/api/submissions/sub-approved")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ projectName: "Should Fail" });

    expect(editApprovedRes.status).toBe(400);
  });
});
