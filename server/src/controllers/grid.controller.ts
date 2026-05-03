import asyncHandler from "@/utils/asyncHandler";
import { Request, Response } from "express";
import { PASSPORT_STANDARDS } from "@/types";
import fs from "fs";
import { v4 as uuidv4 } from "uuid";
import sharp from "sharp";
import path from "path";

const outputDir = path.join(__dirname, "../../outputs");

// A4 dimensions at 300 DPI
const A4_W_PX = 2480; // 210mm @ 300dpi
const A4_H_PX = 3508; // 297mm @ 300dpi
const DPI = 300;
const MM_TO_PX = DPI / 25.4;

export const gridImage = asyncHandler(async (req: Request, res: Response) => {
  try {
    const {
      imagePath,
      count = 4,
      standardId = "generic",
      spacingMm = 5,
      marginMm = 8,
      includeCutMarks = true,
    } = req.body;

    if (!imagePath || !fs.existsSync(imagePath)) {
      return res.status(400).json({ error: "Valid imagePath required" });
    }

    const standard =
      PASSPORT_STANDARDS[standardId] || PASSPORT_STANDARDS.generic;
    const sessionId = uuidv4();

    // Photo dimensions in pixels at 300 DPI
    const photoW = Math.round(standard.widthMm * MM_TO_PX);
    const photoH = Math.round(standard.heightMm * MM_TO_PX);
    const spacing = Math.round(spacingMm * MM_TO_PX);
    const margin = Math.round(marginMm * MM_TO_PX);

    // Determine grid layout
    const cols = count <= 4 ? 2 : count <= 8 ? 3 : 4;
    const rows = Math.ceil(count / cols);

    // Check if it fits on A4
    const totalW = margin * 2 + cols * photoW + (cols - 1) * spacing;
    const totalH = margin * 2 + rows * photoH + (rows - 1) * spacing;

    if (totalW > A4_W_PX || totalH > A4_H_PX) {
      return res.status(400).json({
        error: `Grid too large for A4 at 300 DPI. Try fewer photos or smaller standard.`,
        required: { w: totalW, h: totalH },
        available: { w: A4_W_PX, h: A4_H_PX },
      });
    }

    // Center the grid on A4
    const startX = Math.round(
      (A4_W_PX - (cols * photoW + (cols - 1) * spacing)) / 2
    );
    const startY = Math.round(
      (A4_H_PX - (rows * photoH + (rows - 1) * spacing)) / 2
    );

    // Build compositing operations
    const composites: sharp.OverlayOptions[] = [];

    // Load and resize the passport photo once
    const photoBuffer = await sharp(imagePath)
      .resize(photoW, photoH, { fit: "fill" })
      .jpeg({ quality: 95 })
      .toBuffer();

    // Place each photo
    const layout: Array<{ x: number; y: number; w: number; h: number }> = [];

    for (let i = 0; i < count; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = startX + col * (photoW + spacing);
      const y = startY + row * (photoH + spacing);

      composites.push({ input: photoBuffer, left: x, top: y });
      layout.push({ x, y, w: photoW, h: photoH });
    }

    // Create white A4 base and composite all photos
    const outputFilename = `${sessionId}_grid.jpg`;
    const outputPath = path.join(outputDir, outputFilename);

    // Generate white background
    const base = sharp({
      create: {
        width: A4_W_PX,
        height: A4_H_PX,
        channels: 3,
        background: { r: 255, g: 255, b: 255 },
      },
    });

    if (includeCutMarks) {
      // Add cut marks as SVG overlay
      const cutMarksSvg = generateCutMarksSvg(layout, A4_W_PX, A4_H_PX);
      composites.push({
        input: Buffer.from(cutMarksSvg),
        left: 0,
        top: 0,
      });
    }

    await base.composite(composites).jpeg({ quality: 95 }).toFile(outputPath);

    const serverUrl = `${req.protocol}://${req.get("host")}`;

    return res.json({
      success: true,
      gridUrl: `${serverUrl}/outputs/${outputFilename}`,
      gridPath: outputPath,
      layout,
      dimensions: {
        pageWidth: A4_W_PX,
        pageHeight: A4_H_PX,
        dpi: DPI,
        photoWidth: photoW,
        photoHeight: photoH,
        cols,
        rows,
        count: Math.min(count, cols * rows),
      },
    });
  } catch (err: any) {
    console.error("Grid generation error:", err);
    return res
      .status(500)
      .json({ error: err.message || "Grid generation failed" });
  }
});

function generateCutMarksSvg(
  layout: Array<{ x: number; y: number; w: number; h: number }>,
  pageW: number,
  pageH: number
): string {
  const markLen = Math.round(3 * MM_TO_PX); // 3mm cut marks
  const gap = Math.round(1 * MM_TO_PX); // 1mm gap from photo
  const strokeW = 2; // pixels

  let paths = "";

  layout.forEach(({ x, y, w, h }) => {
    // Four corners, each with two L-shaped marks
    const corners = [
      { cx: x, cy: y, dx: -1, dy: -1 },
      { cx: x + w, cy: y, dx: 1, dy: -1 },
      { cx: x, cy: y + h, dx: -1, dy: 1 },
      { cx: x + w, cy: y + h, dx: 1, dy: 1 },
    ];

    corners.forEach(({ cx, cy, dx, dy }) => {
      // Horizontal mark
      const hx1 = cx + dx * gap;
      const hx2 = cx + dx * (gap + markLen);
      paths += `<line x1="${hx1}" y1="${cy}" x2="${hx2}" y2="${cy}" stroke="black" stroke-width="${strokeW}"/>`;
      // Vertical mark
      const vy1 = cy + dy * gap;
      const vy2 = cy + dy * (gap + markLen);
      paths += `<line x1="${cx}" y1="${vy1}" x2="${cx}" y2="${vy2}" stroke="black" stroke-width="${strokeW}"/>`;
    });
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${pageW}" height="${pageH}">${paths}</svg>`;
}
