import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { ValidatedImageInfo } from "./imageValidation";

export type UploadPurpose = "avatar" | "screenshot";

export interface StoredImageResult {
  url: string;
  key: string;
  provider: "cloudinary" | "local";
}

export interface ImageStorageProvider {
  saveImage(
    buffer: Buffer,
    info: ValidatedImageInfo,
    purpose: UploadPurpose,
    basePublicUrl: string
  ): Promise<StoredImageResult>;
}

export const LOCAL_UPLOADS_DIR = path.resolve(process.cwd(), "uploads");

class LocalDiskStorageProvider implements ImageStorageProvider {
  async saveImage(
    buffer: Buffer,
    info: ValidatedImageInfo,
    purpose: UploadPurpose,
    basePublicUrl: string
  ): Promise<StoredImageResult> {
    await fs.mkdir(LOCAL_UPLOADS_DIR, { recursive: true });
    const safeName = `${purpose}-${crypto.randomUUID()}${info.extension}`;
    const targetPath = path.join(LOCAL_UPLOADS_DIR, safeName);
    await fs.writeFile(targetPath, buffer);

    return {
      url: `${basePublicUrl.replace(/\/+$/, "")}/uploads/${safeName}`,
      key: safeName,
      provider: "local",
    };
  }
}

class CloudinaryStorageProvider implements ImageStorageProvider {
  private readonly cloudName: string;
  private readonly apiKey: string;
  private readonly apiSecret: string;

  constructor(cloudName: string, apiKey: string, apiSecret: string) {
    this.cloudName = cloudName;
    this.apiKey = apiKey;
    this.apiSecret = apiSecret;
  }

  async saveImage(
    buffer: Buffer,
    info: ValidatedImageInfo,
    purpose: UploadPurpose
  ): Promise<StoredImageResult> {
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const folder = `projectpilot/${purpose}s`;
    const publicId = `${purpose}-${crypto.randomUUID()}`;

    const signaturePayload = `folder=${folder}&public_id=${publicId}&timestamp=${timestamp}${this.apiSecret}`;
    const signature = crypto
      .createHash("sha1")
      .update(signaturePayload)
      .digest("hex");

    const form = new FormData();
    const blob = new Blob([new Uint8Array(buffer)], { type: info.mimeType });
    form.append("file", blob, `${publicId}${info.extension}`);
    form.append("api_key", this.apiKey);
    form.append("timestamp", timestamp);
    form.append("folder", folder);
    form.append("public_id", publicId);
    form.append("signature", signature);

    const endpoint = `https://api.cloudinary.com/v1_1/${this.cloudName}/image/upload`;
    const response = await fetch(endpoint, {
      method: "POST",
      body: form,
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      throw new Error(`Cloudinary upload failed (${response.status}): ${errBody}`);
    }

    const data = (await response.json()) as { secure_url: string; public_id: string };
    return {
      url: data.secure_url,
      key: data.public_id,
      provider: "cloudinary",
    };
  }
}

function createStorageProvider(): ImageStorageProvider {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();

  if (cloudName && apiKey && apiSecret && process.env.NODE_ENV !== "test") {
    return new CloudinaryStorageProvider(cloudName, apiKey, apiSecret);
  }

  return new LocalDiskStorageProvider();
}

export const uploadService = {
  provider: createStorageProvider(),

  async storeValidatedImage(
    buffer: Buffer,
    info: ValidatedImageInfo,
    purpose: UploadPurpose,
    basePublicUrl: string
  ): Promise<StoredImageResult> {
    return this.provider.saveImage(buffer, info, purpose, basePublicUrl);
  },
};
