import asyncHandler from "@/utils/asyncHandler";
import { Request, Response } from "express";
import path from "node:path";
import fs from "fs";

import sharp from "sharp";
import { validateImageQuality } from "@/utils/imageValidator";

// Ensure upload directory exists
const uploadDir = path.join(path.resolve("public"), "uploads");
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

export const uploadImage = asyncHandler(async (req: Request, res: Response) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded" });
    }

    const file = req.file;
    const fileId = path.parse(file.filename).name;

    // Read metadata with sharp
    const metadata = await sharp(file.path).metadata();
    const { width = 0, height = 0, format } = metadata;

    // Optimize: resize if very large (>5000px) for faster processing
    if (width > 5000 || height > 5000) {
      const optimizedPath = path.join(uploadDir, `${fileId}_opt.jpg`);
      await sharp(file.path)
        .resize(4000, 4000, { fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 95 })
        .toFile(optimizedPath);
      // Replace original
      fs.unlinkSync(file.path);
      fs.renameSync(optimizedPath, file.path);
    }

    // Validate quality
    const quality = await validateImageQuality(file.path, width, height);

    const serverUrl = `${req.protocol}://${req.get("host")}`;

    return res.json({
      success: true,
      fileId,
      filename: file.filename,
      url: `${serverUrl}/uploads/${file.filename}`,
      metadata: { width, height, format, size: file.size },
      quality,
    });
  } catch (err: any) {
    console.error("Upload error:", err);
    return res.status(500).json({ error: err.message || "Upload failed" });
  }
});
