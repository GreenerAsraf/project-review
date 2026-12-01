import request from "supertest";
import jwt from "jsonwebtoken";
import { createApp } from "../src/app";
import { prisma } from "../src/services/prisma";
import { config } from "../src/config";
import {
  createSubmissionSchema,
  updateSubmissionSchema,
  isSafeHttpUrl,
} from "../src/schemas";

jest.mock("../src/services/prisma", () => ({
  prisma: {
    submission: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
  },
}));

const app = createApp();

describe("Task 3: Screenshot & Project URL Protocol Validation", () => {
  const studentToken = jwt.sign(
    { userId: "student-url-1", email: "url@example.com", role: "STUDENT" },
    config.jwtSecret,
    { expiresIn: "1h" }
  );

  const basePayload = {
    projectName: "URL Guard Project",
    description: "Testing strict http and https URL validation rules.",
    repoUrl: "https://github.com/student/url-guard",
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("isSafeHttpUrl helper", () => {
    it("accepts valid http and https URLs", () => {
      expect(isSafeHttpUrl("http://example.com/shot.png")).toBe(true);
      expect(isSafeHttpUrl("https://cdn.example.com/images/preview.webp?v=2")).toBe(true);
    });

    it("rejects unsafe or unsupported protocols", () => {
      const unsafeUrls = [
        "javascript:alert(1)",
        "data:image/png;base64,iVBORw0KGgo=",
        "ftp://files.example.com/shot.png",
        "file:///etc/passwd",
        "blob:https://example.com/550e8400-e29b-41d4-a716-446655440000",
        "vbscript:msgbox(1)",
      ];

      for (const badUrl of unsafeUrls) {
        expect(isSafeHttpUrl(badUrl)).toBe(false);
      }
    });
  });

  describe("createSubmissionSchema & updateSubmissionSchema", () => {
    it.each([
      "http://example.com/a.png",
      "https://images.unsplash.com/photo-12345?w=800",
      "https://sub.domain.co.uk/assets/ui.jpg",
    ])("accepts valid screenshotUrl: %s", (screenshotUrl) => {
      const createRes = createSubmissionSchema.safeParse({
        ...basePayload,
        screenshotUrl,
      });
      const updateRes = updateSubmissionSchema.safeParse({ screenshotUrl });

      expect(createRes.success).toBe(true);
      expect(updateRes.success).toBe(true);
    });

    it.each([
      "",
      "   ",
      undefined,
    ])("accepts empty or omitted optional screenshotUrl (%p)", (screenshotUrl) => {
      const createRes = createSubmissionSchema.safeParse({
        ...basePayload,
        screenshotUrl,
      });
      const updateRes = updateSubmissionSchema.safeParse({ screenshotUrl });

      expect(createRes.success).toBe(true);
      expect(updateRes.success).toBe(true);
    });

    it.each([
      "javascript:alert('xss')",
      "data:text/html,<script>alert(1)</script>",
      "data:image/svg+xml;base64,PHN2Zz4=",
      "ftp://example.com/screenshot.png",
      "file:///C:/secret.png",
      "blob:https://example.com/1234",
      "not-a-valid-url",
      "http://",
      "://missing-protocol.com/img.png",
    ])("rejects invalid or unsafe screenshotUrl in create & update: %s", (badUrl) => {
      const createRes = createSubmissionSchema.safeParse({
        ...basePayload,
        screenshotUrl: badUrl,
      });
      const updateRes = updateSubmissionSchema.safeParse({
        screenshotUrl: badUrl,
      });

      expect(createRes.success).toBe(false);
      expect(updateRes.success).toBe(false);
    });
  });

  describe("API Endpoint Enforcement", () => {
    it("returns 400 when POST /api/submissions receives a javascript:/data:/blob: screenshotUrl", async () => {
      for (const badUrl of [
        "javascript:alert(1)",
        "data:image/png;base64,abc",
        "blob:https://example.com/id",
      ]) {
        const res = await request(app)
          .post("/api/submissions")
          .set("Authorization", `Bearer ${studentToken}`)
          .send({
            ...basePayload,
            screenshotUrl: badUrl,
          });

        expect(res.status).toBe(400);
        expect(res.body.message).toBe("Validation failed");
        expect(prisma.submission.create).not.toHaveBeenCalled();
      }
    });

    it("returns 400 when PATCH /api/submissions/:id receives an unsafe screenshotUrl", async () => {
      const res = await request(app)
        .patch("/api/submissions/sub-1")
        .set("Authorization", `Bearer ${studentToken}`)
        .send({
          screenshotUrl: "file:///etc/hosts",
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toBe("Validation failed");
      expect(prisma.submission.update).not.toHaveBeenCalled();
    });

    it("allows PATCH /api/submissions/:id with valid https screenshotUrl", async () => {
      (prisma.submission.findUnique as jest.Mock).mockResolvedValue({
        id: "sub-1",
        studentId: "student-url-1",
        status: "PENDING",
      });
      (prisma.submission.update as jest.Mock).mockResolvedValue({
        id: "sub-1",
        projectName: basePayload.projectName,
        screenshotUrl: "https://cdn.example.com/updated.png",
        status: "PENDING",
      });

      const res = await request(app)
        .patch("/api/submissions/sub-1")
        .set("Authorization", `Bearer ${studentToken}`)
        .send({
          screenshotUrl: "https://cdn.example.com/updated.png",
        });

      expect(res.status).toBe(200);
      expect(res.body.submission.screenshotUrl).toBe("https://cdn.example.com/updated.png");
    });
  });
});
