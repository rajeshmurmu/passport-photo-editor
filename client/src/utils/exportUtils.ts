import jsPDF from "jspdf";
import type { PassportStandard } from "@/types";

//  Physical constants

const PRINT_DPI = 300;
const MM_PER_IN = 25.4;
const PX_PER_MM = PRINT_DPI / MM_PER_IN; // 11.811… px per mm at 300 DPI

// A4 at 300 DPI
const A4_W_PX = Math.round(210 * PX_PER_MM); // 2480
const A4_H_PX = Math.round(297 * PX_PER_MM); // 3508

/**
 * Calculate grid layout with enforced minimum 6 columns.
 * Returns cols, rows, and optional scaleFactor if photo size needs reduction.
 */
function getGridLayout(
  count: number,
  photoW_px: number,
  spacing_px: number,
  margin_px: number,
): { cols: number; rows: number; scaleFactor: number } {
  const availW = A4_W_PX - 2 * margin_px;
  const availH = A4_H_PX - 2 * margin_px;

  // Enforce minimum 6 columns
  const MIN_COLS = 6;
  let cols = Math.min(MIN_COLS, count);

  // Calculate if current photo size fits with 6 columns
  let currentPhotoW = photoW_px;
  let scaleFactor = 1;

  // Check if layout fits
  let fits = false;
  let currentPhotoH = Math.round(photoW_px * (photoW_px / photoW_px)); // maintains aspect ratio

  // Try to fit with minimum 6 columns
  while (!fits && cols <= count) {
    const blockW = cols * currentPhotoW + Math.max(0, cols - 1) * spacing_px;
    const rows = Math.ceil(count / cols);
    const blockH = rows * currentPhotoH + Math.max(0, rows - 1) * spacing_px;

    if (blockW <= availW && blockH <= availH) {
      fits = true;
      break;
    }

    // If doesn't fit, try reducing photo size
    scaleFactor *= 0.95; // reduce by 5% incrementally
    currentPhotoW = Math.round(photoW_px * scaleFactor);
    currentPhotoH = Math.round(
      photoW_px * scaleFactor * (photoW_px / photoW_px),
    );

    // Prevent infinite loop - minimum size
    if (currentPhotoW < 50) {
      break; // photo too small, accept overflow warning
    }
  }

  const rows = Math.ceil(count / cols);
  return { cols, rows, scaleFactor };
}

/**
 * Alternative approach: calculate required scale factor to fit N columns within margins.
 * This ensures exact fit without iterative reduction.
 */
function calculateScaleFactorForColumns(
  cols: number,
  photoW_px: number,
  photoH_px: number,
  spacing_px: number,
  margin_px: number,
  count: number,
): number {
  const availW = A4_W_PX - 2 * margin_px;
  const availH = A4_H_PX - 2 * margin_px;

  const rows = Math.ceil(count / cols);

  // Calculate required width scale
  const totalSpacingW = Math.max(0, cols - 1) * spacing_px;
  const requiredPhotoW = (availW - totalSpacingW) / cols;
  const widthScale = requiredPhotoW / photoW_px;

  // Calculate required height scale
  const totalSpacingH = Math.max(0, rows - 1) * spacing_px;
  const requiredPhotoH = (availH - totalSpacingH) / rows;
  const heightScale = requiredPhotoH / photoH_px;

  // Use the smaller scale to ensure both dimensions fit
  return Math.min(widthScale, heightScale, 1); // never upscale
}

//  JPEG single photo export

/**
 * Exports the passport photo as a print-ready JPEG with correct 300 DPI metadata.
 *
 * The DPI metadata is injected manually into the JFIF/EXIF header because
 * browser Canvas API always writes 72 DPI regardless of pixel dimensions.
 */
export async function downloadPassportJPEG(
  imageUrl: string,
  standard: PassportStandard,
  bgColor: string = "#FFFFFF",
  adjustments?: { brightness: number; contrast: number; saturation: number },
): Promise<void> {
  const outW = Math.round(standard.widthMm * PX_PER_MM);
  const outH = Math.round(standard.heightMm * PX_PER_MM);

  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d")!;

  // Background
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, outW, outH);

  // Draw source image
  const img = await loadImage(imageUrl);
  ctx.drawImage(img, 0, 0, outW, outH);

  // Apply any final adjustments
  if (
    adjustments &&
    (adjustments.brightness || adjustments.contrast || adjustments.saturation)
  ) {
    applyPixelAdjustments(ctx, outW, outH, adjustments);
  }

  // Get JPEG blob, then patch DPI metadata to 300
  const rawBlob = await canvasToBlob(canvas, "image/jpeg", 0.97);
  const patchedBlob = await patchJpegDpi(rawBlob, PRINT_DPI);

  const fname = `passport-${standard.widthMm}x${standard.heightMm}mm-${PRINT_DPI}dpi.jpg`;
  triggerDownload(patchedBlob, fname);
}

//  Grid generator (returns canvas at true 300 DPI)

export interface GridOptions {
  count: number;
  standard: PassportStandard;
  bgColor: string;
  spacingMm?: number; // default 4 mm
  marginMm?: number; // default 8 mm
  includeCutMarks?: boolean;
  includeBorder?: boolean;
}

/**
 * Renders a print-ready A4 grid at 300 DPI onto an HTMLCanvasElement.
 *
 * Enforces minimum 6 columns, automatically reducing photo width & height
 * if needed to fit within page margins while maintaining aspect ratio.
 */
export function drawGridOnCanvas(
  canvas: HTMLCanvasElement,
  sourceImg: HTMLImageElement,
  opts: GridOptions,
): void {
  const {
    count,
    standard,
    bgColor,
    spacingMm = 4,
    marginMm = 8,
    includeCutMarks = true,
    includeBorder = false,
  } = opts;

  // True 300 DPI canvas
  canvas.width = A4_W_PX;
  canvas.height = A4_H_PX;
  canvas.style.width = ""; // let CSS control display size
  canvas.style.height = "";

  const ctx = canvas.getContext("2d")!;

  // White page
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, A4_W_PX, A4_H_PX);

  // Physical dimensions → 300 DPI pixels
  let photoW_px = Math.round(standard.widthMm * PX_PER_MM);
  let photoH_px = Math.round(standard.heightMm * PX_PER_MM);
  const spacing_px = Math.round(spacingMm * PX_PER_MM);
  const margin_px = Math.round(marginMm * PX_PER_MM);

  // Enforce minimum 6 columns and calculate required scale
  const MIN_COLS = Math.min(6, count);
  let scaleFactor = calculateScaleFactorForColumns(
    MIN_COLS,
    photoW_px,
    photoH_px,
    spacing_px,
    margin_px,
    count,
  );

  // Apply scale factor to photo dimensions
  photoW_px = Math.round(photoW_px * scaleFactor);
  photoH_px = Math.round(photoH_px * scaleFactor);

  // Grid layout: minimum 6 columns enforced
  const cols = MIN_COLS;
  const rows = Math.ceil(count / cols);
  const actualCount = Math.min(count, cols * rows);

  // Compute total block size and position from top-left
  const blockW = cols * photoW_px + (cols - 1) * spacing_px;
  const blockH = rows * photoH_px + (rows - 1) * spacing_px;

  // Validate it fits (should fit now, but log if not)
  const availW = A4_W_PX - 2 * margin_px;
  const availH = A4_H_PX - 2 * margin_px;
  if (blockW > availW || blockH > availH) {
    console.warn(
      `[Grid] Layout ${cols}x${rows} of ${Math.round(photoW_px / PX_PER_MM)}x${Math.round(photoH_px / PX_PER_MM)}mm ` +
        `(${Math.round(blockW / PX_PER_MM)}x${Math.round(blockH / PX_PER_MM)} mm) ` +
        `exceeds available A4 area (${Math.round(availW / PX_PER_MM)}x${Math.round(availH / PX_PER_MM)} mm). ` +
        `Scale: ${(scaleFactor * 100).toFixed(1)}%`,
    );
  } else {
    console.log(
      `[Grid] Layout: ${cols}x${rows} photos (${actualCount} total) at ` +
        `${Math.round(photoW_px / PX_PER_MM)}x${Math.round(photoH_px / PX_PER_MM)}mm ` +
        `(${(scaleFactor * 100).toFixed(1)}% scale)`,
    );
  }

  const startX = margin_px + Math.round((availW - blockW) / 2);
  const startY = margin_px;

  //  Draw each photo
  for (let i = 0; i < actualCount; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const px = startX + col * (photoW_px + spacing_px);
    const py = startY + row * (photoH_px + spacing_px);

    // 1. Fill background colour
    ctx.fillStyle = bgColor;
    ctx.fillRect(px, py, photoW_px, photoH_px);

    // 2. Draw photo — clip to slot, then drawImage with correct source/dest rects
    ctx.save();
    ctx.beginPath();
    ctx.rect(px, py, photoW_px, photoH_px);
    ctx.clip();

    // Compute aspect-fit draw region within the slot
    const srcAspect = sourceImg.naturalWidth / sourceImg.naturalHeight;
    const dstAspect = photoW_px / photoH_px;
    let drawX = px,
      drawY = py,
      drawW = photoW_px,
      drawH = photoH_px;

    if (srcAspect > dstAspect) {
      // Source is wider — fit height, crop sides
      drawH = photoH_px;
      drawW = Math.round(drawH * srcAspect);
      drawX = px - Math.round((drawW - photoW_px) / 2);
    } else if (srcAspect < dstAspect) {
      // Source is taller — fit width, crop top/bottom
      drawW = photoW_px;
      drawH = Math.round(drawW / srcAspect);
      drawY = py - Math.round((drawH - photoH_px) / 2);
    }

    ctx.drawImage(sourceImg, drawX, drawY, drawW, drawH);
    ctx.restore();

    // 3. Border — thin guide always, or thick visible border if enabled
    if (includeBorder) {
      // Visible border: 2px solid black
      ctx.strokeStyle = "#000000";
      ctx.lineWidth = 2;
      ctx.strokeRect(px, py, photoW_px, photoH_px);
    } else {
      // Very thin guide border (for cutting)
      ctx.strokeStyle = "rgba(0,0,0,0.15)";
      ctx.lineWidth = 1.2;
      ctx.strokeRect(px + 0.6, py + 0.6, photoW_px - 1.2, photoH_px - 1.2);
    }

    // 4. Cut marks
    if (includeCutMarks) {
      drawCutMarks(ctx, px, py, photoW_px, photoH_px);
    }
  }

  //  Footer
  const footerFontSize = Math.round(2.2 * PX_PER_MM); // 2.2 mm ≈ 6pt at 300 DPI
  ctx.fillStyle = "#888888";
  ctx.font = `${footerFontSize}px Helvetica, Arial, sans-serif`;
  ctx.textAlign = "center";

  // Show actual rendered dimensions (may be scaled) and scale factor if different
  const scaledW = Math.round(photoW_px / PX_PER_MM);
  const scaledH = Math.round(photoH_px / PX_PER_MM);
  const scaleText =
    scaleFactor < 0.99 ? ` (${(scaleFactor * 100).toFixed(0)}%)` : "";

  ctx.fillText(
    `${actualCount} x ${standard.label}  ·  ${scaledW}x${scaledH} mm${scaleText}  ·  ${PRINT_DPI} DPI  ·  Cut along marks`,
    A4_W_PX / 2,
    A4_H_PX - Math.round(4 * PX_PER_MM),
  );
}

//  Cut marks

function drawCutMarks(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const markLen = Math.round(3 * PX_PER_MM); // 3 mm
  const gap = Math.round(0.8 * PX_PER_MM); // 0.8 mm gap from photo edge
  const sw = Math.round(0.25 * PX_PER_MM); // 0.25 mm stroke ≈ 0.7 pt

  ctx.save();
  ctx.strokeStyle = "#666666";
  ctx.lineWidth = sw;
  ctx.setLineDash([]);
  ctx.lineCap = "butt";

  const corners = [
    { cx: x, cy: y, dx: -1, dy: -1 },
    { cx: x + w, cy: y, dx: 1, dy: -1 },
    { cx: x, cy: y + h, dx: -1, dy: 1 },
    { cx: x + w, cy: y + h, dx: 1, dy: 1 },
  ];

  corners.forEach(({ cx, cy, dx, dy }) => {
    // Horizontal arm
    ctx.beginPath();
    ctx.moveTo(cx + dx * gap, cy);
    ctx.lineTo(cx + dx * (gap + markLen), cy);
    ctx.stroke();
    // Vertical arm
    ctx.beginPath();
    ctx.moveTo(cx, cy + dy * gap);
    ctx.lineTo(cx, cy + dy * (gap + markLen));
    ctx.stroke();
  });

  ctx.restore();
}

//  PDF export

/**
 * Export the 300 DPI grid canvas as a print-ready PDF.
 *
 * The canvas pixels map 1:1 to the PDF at exactly 300 DPI — no upscaling,
 * no downscaling. jsPDF receives the full-resolution PNG and places it
 * spanning the entire A4 page (210x297 mm) with NONE compression.
 */
export async function downloadGridPDF(
  gridCanvas: HTMLCanvasElement,
  standard: PassportStandard,
  count: number = 6,
): Promise<void> {
  // Export full-resolution PNG from the 300 DPI canvas
  const pngDataUrl = gridCanvas.toDataURL("image/png"); // lossless

  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
    compress: false, // no PDF stream compression — faster, better quality
  });

  // Place image filling exactly A4 — image IS already 300 DPI so no quality loss
  pdf.addImage(
    pngDataUrl,
    "PNG",
    0,
    0, // x, y in mm from top-left
    210,
    297, // exact A4 dimensions
    undefined, // alias
    "NONE", // no re-compression
  );

  // Embed metadata
  pdf.setProperties({
    title: `Passport Photos — ${standard.label}`,
    subject: `${count} x ${standard.widthMm}x${standard.heightMm}mm at ${PRINT_DPI} DPI`,
    author: "PassportStudio AI",
    creator: "PassportStudio AI",
    keywords: `passport,id,photo,${standard.label},${PRINT_DPI}dpi`,
  });

  const fname = `passport-photos-A4-${standard.widthMm}x${standard.heightMm}mm-300dpi.pdf`;
  pdf.save(fname);
}

//  PNG grid export

export async function downloadGridPNG(
  gridCanvas: HTMLCanvasElement,
  standard: PassportStandard,
): Promise<void> {
  const blob = await canvasToBlob(gridCanvas, "image/png", 1.0);
  triggerDownload(
    blob,
    `passport-photos-A4-${standard.widthMm}x${standard.heightMm}mm-300dpi.png`,
  );
}

//  Print

export function printGrid(gridCanvas: HTMLCanvasElement): void {
  // Use PNG for print — lossless, no JPEG artefacts under printer halftoning
  const dataUrl = gridCanvas.toDataURL("image/png");
  const win = window.open("", "_blank");
  if (!win) {
    alert("Please allow popups to print.");
    return;
  }

  win.document.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>Passport Photos — Print</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body { background: #fff; width: 210mm; height: 297mm; }
    img { display: block; width: 210mm; height: 297mm; }
    @page { size: A4 portrait; margin: 0; }
    @media print {
      html, body { width: 210mm; height: 297mm; }
      img { width: 210mm; height: 297mm; }
    }
  </style>
</head>
<body>
  <img src="${dataUrl}" alt="Passport Photos A4">
  <script>
    window.onload = function () {
      window.focus();
      setTimeout(function () { window.print(); }, 150);
    };
  <script>
</body>
</html>`);
  win.document.close();
}

//  DPI metadata patching

/**
 * Patches a JPEG blob's JFIF APP0 segment to report the correct DPI.
 *
 * Canvas.toBlob always writes density = 1 pixel/pixel (effectively 72 DPI).
 * We find the JFIF APP0 marker (FF E0) in the first 20 bytes and overwrite:
 *   offset 10: density unit (01 = DPI)
 *   offset 11-12: X density (big-endian uint16)
 *   offset 13-14: Y density (big-endian uint16)
 *
 * This is 100% safe — we only mutate exactly 5 bytes inside the known JFIF header.
 * If the marker isn't found (e.g. non-JFIF JPEG) we return the original blob unchanged.
 */
async function patchJpegDpi(blob: Blob, dpi: number): Promise<Blob> {
  const buf = await blob.arrayBuffer();
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);

  // Verify JPEG SOI marker FF D8
  if (view.getUint16(0) !== 0xffd8) return blob;

  // Look for JFIF APP0 marker FF E0 in the first 4 bytes after SOI
  if (view.getUint16(2) !== 0xffe0) return blob;

  // Verify JFIF identifier at offset 6–9
  const jfif = String.fromCharCode(bytes[6], bytes[7], bytes[8], bytes[9]);
  if (!jfif.startsWith("JFIF")) return blob;

  // Patch density unit and values (offsets from start of file)
  // offset 6  = JFIF header start
  // +4 bytes identifier "JFIF" + null
  // offset 11 = version (2 bytes) — skip
  // offset 13 = density units
  // offset 14-15 = Xdensity
  // offset 16-17 = Ydensity
  const base = 6; // start of JFIF header content (after APP0 marker+length)
  bytes[base + 7] = 0x01; // units = DPI
  bytes[base + 8] = (dpi >> 8) & 0xff; // Xdensity high byte
  bytes[base + 9] = dpi & 0xff; // Xdensity low byte
  bytes[base + 10] = (dpi >> 8) & 0xff; // Ydensity high byte
  bytes[base + 11] = dpi & 0xff; // Ydensity low byte

  return new Blob([buf], { type: "image/jpeg" });
}

//  Pixel adjustments

function applyPixelAdjustments(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  adj: { brightness: number; contrast: number; saturation: number },
): void {
  const id = ctx.getImageData(0, 0, w, h);
  const px = id.data;
  const b = adj.brightness * 2.55;
  const c = (100 + adj.contrast) / 100;
  const s = (100 + adj.saturation) / 100;

  for (let i = 0; i < px.length; i += 4) {
    let r = px[i] + b,
      g = px[i + 1] + b,
      bl = px[i + 2] + b;
    r = (r - 128) * c + 128;
    g = (g - 128) * c + 128;
    bl = (bl - 128) * c + 128;
    if (s !== 1) {
      const gr = 0.299 * r + 0.587 * g + 0.114 * bl;
      r = gr + (r - gr) * s;
      g = gr + (g - gr) * s;
      bl = gr + (bl - gr) * s;
    }
    px[i] = Math.max(0, Math.min(255, r));
    px[i + 1] = Math.max(0, Math.min(255, g));
    px[i + 2] = Math.max(0, Math.min(255, bl));
  }
  ctx.putImageData(id, 0, 0);
}

//  Helpers

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${src}`));
    img.src = src;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality = 0.97,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) =>
        b ? resolve(b) : reject(new Error("canvas.toBlob returned null")),
      type,
      quality,
    );
  });
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), {
    href: url,
    download: filename,
  });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// Export constants for use in grid display
export { A4_W_PX, A4_H_PX, PX_PER_MM, getGridLayout };
