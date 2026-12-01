import request from "supertest";
import jwt from "jsonwebtoken";
import { createApp } from "../src/app";
import { config } from "../src/config";
import { validateImageBuffer } from "../src/services/imageValidation";
import { uploadService } from "../src/services/upload.service";

const app = createApp();

/** Builds a minimal valid PNG buffer with IHDR dimensions */
function makePngBuffer(width: number, height: number, totalSize = 128): Buffer {
  const buf = Buffer.alloc(totalSize);
  // PNG signature
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  // IHDR chunk length (13) + type
  buf.writeUInt32BE(13, 8);
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

/** Builds a minimal valid JPEG buffer with SOF0 dimensions */
function makeJpegBuffer(width: number, height: number, totalSize = 128): Buffer {
  const buf = Buffer.alloc(totalSize);
  // SOI
  buf[0] = 0xff;
  buf[1] = 0xd8;
  // SOF0 marker (0xFFC0)
  buf[2] = 0xff;
  buf[3] = 0xc0;
  buf.writeUInt16BE(11, 4); // length
  buf[6] = 8; // precision
  buf.writeUInt16BE(height, 7);
  buf.writeUInt16BE(width, 9);
  return buf;
}

describe("Task 9: Secure Image Upload & Magic-Byte Validation", () => {
  const studentToken = jwt.sign(
    { userId: "student-up-1", email: "up@example.com", role: "STUDENT" },
    config.jwtSecret,
    { expiresIn: "1h" }
  );

  beforeEach(() => {
    jest.restoreAllMocks();
  });

  describe("validateImageBuffer (Magic Bytes & Dimensions)", () => {
    it("accepts valid PNG and extracts accurate dimensions", () => {
      const png = makePngBuffer(640, 480);
      const info = validateImageBuffer(png);
      expect(info.format).toBe("png");
      expect(info.mimeType).toBe("image/png");
      expect(info.width).toBe(640);
      expect(info.height).toBe(480);
    });

    it("accepts valid JPEG and extracts accurate dimensions", () => {
      const jpg = makeJpegBuffer(800, 600);
      const info = validateImageBuffer(jpg);
      expect(info.format).toBe("jpeg");
      expect(info.mimeType).toBe("image/jpeg");
      expect(info.width).toBe(800);
      expect(info.height).toBe(600);
    });

    it("rejects SVG / XML / HTML payloads even if disguised", () => {
      const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
      expect(() => validateImageBuffer(svg)).toThrow(/SVG and HTML files are not permitted/i);
    });

    it("rejects arbitrary text or executable payloads masquerading as PNG", () => {
      const fakePng = Buffer.from("MZ-this-is-not-a-real-image-file-payload-padding-1234567890-abcdef");
      expect(() => validateImageBuffer(fakePng)).toThrow(/Unsupported or corrupted image format/i);
    });

    it("rejects images smaller than 32x32 or larger than 4096x4096", () => {
      expect(() => validateImageBuffer(makePngBuffer(16, 16))).toThrow(/dimensions/i);
      expect(() => validateImageBuffer(makePngBuffer(5000, 5000))).toThrow(/dimensions/i);
    });
  });

  describe("POST /api/uploads/image Endpoint", () => {
    it("rejects unauthenticated uploads with 401", async () => {
      const res = await request(app)
        .post("/api/uploads/image?purpose=avatar")
        .set("Content-Type", "image/png")
        .send(makePngBuffer(128, 128));

      expect(res.status).toBe(401);
    });

    it("rejects spoofed Content-Type: image/png containing plain text/JS with 400", async () => {
      const res = await request(app)
        .post("/api/uploads/image?purpose=screenshot")
        .set("Authorization", `Bearer ${studentToken}`)
        .set("Content-Type", "image/png")
        .send(Buffer.from("console.log('malicious script masquerading as png payload with padding');"));

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Unsupported or corrupted/i);
    });

    it("uploads valid PNG through storage provider and returns URL + metadata", async () => {
      const spy = jest
        .spyOn(uploadService, "storeValidatedImage")
        .mockResolvedValue({
          url: "https://res.cloudinary.com/demo/image/upload/v1/projectpilot/avatars/avatar-123.png",
          key: "projectpilot/avatars/avatar-123",
          provider: "cloudinary",
        });

      const res = await request(app)
        .post("/api/uploads/image?purpose=avatar")
        .set("Authorization", `Bearer ${studentToken}`)
        .set("Content-Type", "image/png")
        .send(makePngBuffer(256, 256));

      expect(res.status).toBe(201);
      expect(res.body.url).toContain("res.cloudinary.com");
      expect(res.body.metadata).toEqual({
        format: "png",
        width: 256,
        height: 256,
        sizeBytes: 128,
      });
      expect(spy).toHaveBeenCalledTimes(1);
    });
  });
});
