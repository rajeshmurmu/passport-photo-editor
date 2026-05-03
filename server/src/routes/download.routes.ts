import { Router, Request, Response } from "express";
import path from "path";
import fs from "fs";

const router = Router();
const outputDir = path.join(__dirname, "../../outputs");

/**
 * GET /api/download/:filename
 * Downloads a processed image file
 */
router.get("/:filename", (req: Request, res: Response) => {
  const { filename } = req.params;
  const format = (req.query.format as string) || "jpeg";

  // Security: prevent path traversal
  const safeName = path.basename(filename as string);
  const filePath = path.join(outputDir, safeName);

  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: "File not found or expired" });
  }

  const ext = path.extname(safeName).toLowerCase();
  const contentTypes: Record<string, string> = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".pdf": "application/pdf",
  };

  const contentType = contentTypes[ext] || "application/octet-stream";
  const downloadName =
    format === "pdf"
      ? "passport-photos.pdf"
      : `passport-photo-${Date.now()}${ext}`;

  res.setHeader("Content-Type", contentType);
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${downloadName}"`
  );
  res.setHeader("Cache-Control", "no-cache");

  const stream = fs.createReadStream(filePath);
  stream.pipe(res);
  stream.on("error", () => res.status(500).end());
});

export { router as downloadRouter };
