import request from "supertest";
import jwt from "jsonwebtoken";
import { createApp } from "../src/app";
import { prisma } from "../src/services/prisma";
import { config } from "../src/config";

jest.mock("../src/services/prisma", () => {
  const mockPrisma: Record<string, unknown> = {
    submission: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    submissionReview: {
      upsert: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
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

describe("Task 10: Multi-Reviewer & Rubric Architecture Tests", () => {
  const mentor1Token = jwt.sign(
    { userId: "mentor-1", email: "m1@example.com", role: "MENTOR" },
    config.jwtSecret,
    { expiresIn: "1h" }
  );

  const mentor2Token = jwt.sign(
    { userId: "mentor-2", email: "m2@example.com", role: "MENTOR" },
    config.jwtSecret,
    { expiresIn: "1h" }
  );

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("upserts mentor review with rubricScores and computes average rating across reviewers", async () => {
    (prisma.submission.findUnique as jest.Mock).mockResolvedValue({
      id: "sub-1",
      status: "PENDING",
    });
    (prisma.submissionReview.upsert as jest.Mock).mockResolvedValue({ id: "rev-2" });
    (prisma.submissionReview.findMany as jest.Mock).mockResolvedValue([
      { rating: 5 },
      { rating: 3 },
    ]);
    (prisma.submission.update as jest.Mock).mockResolvedValue({
      id: "sub-1",
      status: "APPROVED",
      rating: 4,
    });

    const res = await request(app)
      .patch("/api/mentor/submissions/sub-1/status")
      .set("Authorization", `Bearer ${mentor2Token}`)
      .send({
        status: "APPROVED",
        rating: 3,
        feedback: "Solid backend, UI needs polish.",
        rubricScores: {
          codeQuality: 4,
          architecture: 4,
          uiUx: 2,
          documentation: 3,
          security: 4,
          performance: 3,
        },
      });

    expect(res.status).toBe(200);
    expect(prisma.submissionReview.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          unique_submission_reviewer: {
            submissionId: "sub-1",
            reviewerId: "mentor-2",
          },
        },
      })
    );
    expect(prisma.submission.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          rating: 4, // (5 + 3) / 2
        }),
      })
    );
  });

  it("rejects out-of-range rubric scores with 400", async () => {
    const res = await request(app)
      .patch("/api/mentor/submissions/sub-1/status")
      .set("Authorization", `Bearer ${mentor1Token}`)
      .send({
        status: "APPROVED",
        rating: 5,
        rubricScores: { security: 9 },
      });

    expect(res.status).toBe(400);
    expect(prisma.submissionReview.upsert).not.toHaveBeenCalled();
  });

  it("lists historical reviews for a submission", async () => {
    (prisma.submissionReview.findMany as jest.Mock).mockResolvedValue([
      {
        id: "rev-1",
        reviewerId: "mentor-1",
        decision: "APPROVED",
        rating: 5,
        reviewer: { id: "mentor-1", name: "Lead Mentor", email: "m1@example.com" },
      },
    ]);

    const res = await request(app)
      .get("/api/mentor/submissions/sub-1/reviews")
      .set("Authorization", `Bearer ${mentor1Token}`);

    expect(res.status).toBe(200);
    expect(res.body.reviews).toHaveLength(1);
  });

  it("enforces reviewer ownership on PATCH /api/mentor/reviews/:reviewId (403 for other mentor, 200 for owner)", async () => {
    (prisma.submissionReview.findUnique as jest.Mock).mockResolvedValue({
      id: "rev-1",
      reviewerId: "mentor-1",
      rating: 4,
    });

    const forbiddenRes = await request(app)
      .patch("/api/mentor/reviews/rev-1")
      .set("Authorization", `Bearer ${mentor2Token}`)
      .send({ rating: 2 });

    expect(forbiddenRes.status).toBe(403);
    expect(prisma.submissionReview.update).not.toHaveBeenCalled();

    (prisma.submissionReview.update as jest.Mock).mockResolvedValue({
      id: "rev-1",
      reviewerId: "mentor-1",
      rating: 5,
    });

    const okRes = await request(app)
      .patch("/api/mentor/reviews/rev-1")
      .set("Authorization", `Bearer ${mentor1Token}`)
      .send({ rating: 5 });

    expect(okRes.status).toBe(200);
    expect(okRes.body.review.rating).toBe(5);
  });
});
