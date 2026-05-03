import { Request, Response } from "express";
import path from "path";
import fs from "fs";
import asyncHandler from "@/utils/asyncHandler";
import { v4 as uuidv4 } from "uuid";
import { removeBackground } from "@/utils/removeBg";
import { enhanceWithCloudinary } from "@/utils/cloudinary";
import { applyBackground } from "@/utils/imageProcessor";
import config from "@/config";

const uploadDir = path.join(path.resolve("public"), "uploads");
const outputDir = path.join(path.resolve("public"), "outputs");
if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

export const processImage = asyncHandler(
  async (req: Request, res: Response) => {
    try {
      const { fileId, options } = req.body;
      if (!fileId) return res.status(400).json({ error: "fileId required" });

      // Find uploaded file
      const files = fs
        .readdirSync(uploadDir)
        .filter((f) => f.startsWith(fileId));
      if (!files.length)
        return res.status(404).json({ error: "File not found" });

      const inputPath = path.join(uploadDir, files[0]);
      const sessionId = uuidv4();
      const serverUrl = `${req.protocol}://${req.get("host")}`;

      let currentPath = inputPath;
      const result: Record<string, any> = { success: true, sessionId };

      // Step 1: Remove background
      if (options?.removeBackground !== false) {
        try {
          const bgRemovedPath = path.join(outputDir, `${sessionId}_nobg.png`);
          await removeBackground(currentPath, bgRemovedPath);
          currentPath = bgRemovedPath;
          result.bgRemovedUrl = `${serverUrl}/outputs/${sessionId}_nobg.png`;
        } catch (err: any) {
          console.warn("BG removal failed, continuing:", err.message);
          result.bgRemovedWarning =
            "Background removal failed — using original";
        }
      }

      // Step 2: Apply new background color
      const backgroundColor = options?.backgroundColor || "#1f9af8";
      const withBgPath = path.join(outputDir, `${sessionId}_withbg.jpg`);
      await applyBackground(currentPath, withBgPath, backgroundColor);
      currentPath = withBgPath;
      result.withBgUrl = `${serverUrl}/outputs/${sessionId}_withbg.jpg`;

      // Step 3: Enhance with Cloudinary
      if (options?.enhance !== false && config.CLOUDINARY_API_KEY) {
        try {
          const enhancedUrl = await enhanceWithCloudinary(
            currentPath,
            sessionId
          );
          result.enhancedUrl = enhancedUrl;
        } catch (err: any) {
          console.warn("Enhancement failed:", err.message);
          result.enhancedUrl = result.withBgUrl;
        }
      } else {
        result.enhancedUrl = result.withBgUrl;
      }

      result.finalUrl = result.enhancedUrl || result.withBgUrl;
      result.finalPath = currentPath;

      return res.json(result);
    } catch (err: any) {
      console.error("Process error:", err);
      return res
        .status(500)
        .json({ error: err.message || "Processing failed" });
    }
  }
);
