export type AllowedImageFormat = "png" | "jpeg" | "webp";

export interface ValidatedImageInfo {
  format: AllowedImageFormat;
  mimeType: "image/png" | "image/jpeg" | "image/webp";
  extension: ".png" | ".jpg" | ".webp";
  width: number;
  height: number;
  sizeBytes: number;
}

export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MIN_IMAGE_SIZE_BYTES = 64;
export const MIN_IMAGE_DIMENSION = 32;
export const MAX_IMAGE_DIMENSION = 4096;

function parsePngDimensions(buf: Buffer): { width: number; height: number } | null {
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A, followed by IHDR chunk (width @ 16, height @ 20)
  if (buf.length < 24) return null;
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < sig.length; i++) {
    if (buf[i] !== sig[i]) return null;
  }
  const chunkType = buf.toString("ascii", 12, 16);
  if (chunkType !== "IHDR") return null;
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return { width, height };
}

function parseJpegDimensions(buf: Buffer): { width: number; height: number } | null {
  // JPEG starts with FF D8 FF
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) {
    return null;
  }

  let offset = 2;
  while (offset + 4 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset++;
      continue;
    }
    const marker = buf[offset + 1];
    // Standalone markers (SOI, EOI, RST0-RST7, TEM)
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
      offset += 2;
      continue;
    }
    if (offset + 4 > buf.length) break;
    const segmentLength = buf.readUInt16BE(offset + 2);
    if (segmentLength < 2) return null;

    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);

    if (isSof) {
      if (offset + 9 > buf.length) return null;
      const height = buf.readUInt16BE(offset + 5);
      const width = buf.readUInt16BE(offset + 7);
      return { width, height };
    }

    offset += 2 + segmentLength;
  }
  return null;
}

function parseWebpDimensions(buf: Buffer): { width: number; height: number } | null {
  // RIFF....WEBP
  if (buf.length < 30) return null;
  if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WEBP") {
    return null;
  }

  const chunkHeader = buf.toString("ascii", 12, 16);
  if (chunkHeader === "VP8 " && buf.length >= 30) {
    // Keyframe check
    if (buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) return null;
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return { width, height };
  }

  if (chunkHeader === "VP8L" && buf.length >= 25) {
    if (buf[20] !== 0x2f) return null;
    const b0 = buf[21];
    const b1 = buf[22];
    const b2 = buf[23];
    const b3 = buf[24];
    const width = 1 + (((b1 & 0x3f) << 8) | b0);
    const height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
    return { width, height };
  }

  if (chunkHeader === "VP8X" && buf.length >= 30) {
    const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    return { width, height };
  }

  return null;
}

/**
 * Inspects raw buffer magic bytes and header dimensions.
 * Never trusts client-supplied MIME types or file extensions.
 */
export function validateImageBuffer(buf: Buffer): ValidatedImageInfo {
  if (!Buffer.isBuffer(buf) || buf.length < MIN_IMAGE_SIZE_BYTES) {
    throw new Error("Uploaded file is empty or too small to be a valid image.");
  }

  if (buf.length > MAX_IMAGE_SIZE_BYTES) {
    throw new Error("Image exceeds maximum allowed size of 5 MB.");
  }

  // Explicitly reject text/XML/SVG payloads
  const headText = buf.subarray(0, Math.min(buf.length, 256)).toString("utf8").trimStart().toLowerCase();
  if (headText.startsWith("<svg") || headText.startsWith("<?xml") || headText.startsWith("<!doctype") || headText.startsWith("<html")) {
    throw new Error("SVG and HTML files are not permitted. Upload PNG, JPEG, or WebP.");
  }

  let format: AllowedImageFormat | null = null;
  let mimeType: ValidatedImageInfo["mimeType"] | null = null;
  let extension: ValidatedImageInfo["extension"] | null = null;
  let dims: { width: number; height: number } | null = null;

  const pngDims = parsePngDimensions(buf);
  if (pngDims) {
    format = "png";
    mimeType = "image/png";
    extension = ".png";
    dims = pngDims;
  } else {
    const jpegDims = parseJpegDimensions(buf);
    if (jpegDims) {
      format = "jpeg";
      mimeType = "image/jpeg";
      extension = ".jpg";
      dims = jpegDims;
    } else {
      const webpDims = parseWebpDimensions(buf);
      if (webpDims) {
        format = "webp";
        mimeType = "image/webp";
        extension = ".webp";
        dims = webpDims;
      }
    }
  }

  if (!format || !mimeType || !extension || !dims) {
    throw new Error("Unsupported or corrupted image format. Only valid PNG, JPEG, and WebP images are allowed.");
  }

  if (
    dims.width < MIN_IMAGE_DIMENSION ||
    dims.height < MIN_IMAGE_DIMENSION ||
    dims.width > MAX_IMAGE_DIMENSION ||
    dims.height > MAX_IMAGE_DIMENSION
  ) {
    throw new Error(
      `Image dimensions (${dims.width}x${dims.height}) must be between ${MIN_IMAGE_DIMENSION}x${MIN_IMAGE_DIMENSION} and ${MAX_IMAGE_DIMENSION}x${MAX_IMAGE_DIMENSION}.`
    );
  }

  return {
    format,
    mimeType,
    extension,
    width: dims.width,
    height: dims.height,
    sizeBytes: buf.length,
  };
}
