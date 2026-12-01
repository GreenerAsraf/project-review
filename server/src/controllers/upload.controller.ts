import { Response } from "express";
import { AuthenticatedRequest } from "../middlewares/auth";
import { validateImageBuffer } from "../services/imageValidation";
import { uploadService, UploadPurpose } from "../services/upload.service";

export const uploadImage = async (
  req: AuthenticatedRequest,
  res: Response
): Promise<void> => {
  try {
    if (!req.user) {
      res.status(401).json({ message: "Authentication required" });
      return;
    }

    const rawPurpose = (req.query.purpose as string)?.toLowerCase();
    const purpose: UploadPurpose = rawPurpose === "avatar" ? "avatar" : "screenshot";

    if (!Buffer.isBuffer(req.body)) {
      res.status(400).json({ message: "Invalid upload payload. Expected binary image data." });
      return;
    }

    let imageInfo;
    try {
      imageInfo = validateImageBuffer(req.body);
    } catch (validationErr: unknown) {
      const msg =
        validationErr instanceof Error ? validationErr.message : "Invalid image file.";
      res.status(400).json({ message: msg });
      return;
    }

    const protocol = req.protocol || "http";
    const host = req.get("host") || "localhost:5000";
    const basePublicUrl = `${protocol}://${host}`;

    const stored = await uploadService.storeValidatedImage(
      req.body,
      imageInfo,
      purpose,
      basePublicUrl
    );

    res.status(201).json({
      message: "Image uploaded successfully",
      url: stored.url,
      provider: stored.provider,
      metadata: {
        format: imageInfo.format,
        width: imageInfo.width,
        height: imageInfo.height,
        sizeBytes: imageInfo.sizeBytes,
      },
    });
  } catch (error) {
    console.error("Image upload error:", error);
    res.status(500).json({ message: "Failed to upload image. Please try again later." });
  }
};
