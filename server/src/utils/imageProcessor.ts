import sharp from "sharp";

/**
 * Apply a solid background color to a PNG with transparency
 */
export async function applyBackground(
  inputPath: string,
  outputPath: string,
  backgroundColor: string = "#FFFFFF"
): Promise<void> {
  // Parse hex color
  const hex = backgroundColor.replace("#", "");
  const r = parseInt(hex.substring(0, 2), 16) || 255;
  const g = parseInt(hex.substring(2, 4), 16) || 255;
  const b = parseInt(hex.substring(4, 6), 16) || 255;

  const meta = await sharp(inputPath).metadata();
  const w = meta.width!;
  const h = meta.height!;

  // Create solid background
  const bgBuffer = await sharp({
    create: {
      width: w,
      height: h,
      channels: 4,
      background: { r, g, b, alpha: 1 },
    },
  })
    .png()
    .toBuffer();

  // Composite foreground (with transparency) over background
  await sharp(bgBuffer)
    .composite([{ input: inputPath, blend: "over" }])
    .jpeg({ quality: 95 })
    .toFile(outputPath);
}

/**
 * Apply brightness, contrast, saturation adjustments
 */
export async function applyAdjustments(
  inputPath: string,
  outputPath: string,
  opts: {
    brightness?: number; // -100 to 100
    contrast?: number; // -100 to 100
    saturation?: number; // -100 to 100
    sharpness?: number; // 0 to 100
  }
): Promise<void> {
  const { brightness = 0, contrast = 0, saturation = 0, sharpness = 0 } = opts;

  let pipeline = sharp(inputPath);

  // Modulate: brightness, saturation
  if (brightness !== 0 || saturation !== 0) {
    pipeline = pipeline.modulate({
      brightness: 1 + brightness / 100,
      saturation: 1 + saturation / 100,
    });
  }

  // Linear: contrast (a*x + b)
  if (contrast !== 0) {
    const a = (100 + contrast) / 100;
    const b = 128 * (1 - a);
    pipeline = pipeline.linear(a, b);
  }

  // Sharpening
  if (sharpness > 0) {
    pipeline = pipeline.sharpen({
      sigma: 1 + sharpness / 50,
      m1: 1.5,
      m2: 0.7,
      x1: 2,
      y2: 10,
      y3: 20,
    });
  }

  await pipeline.jpeg({ quality: 95 }).toFile(outputPath);
}

/**
 * Compute blur score of image (0=blurry, 100=sharp)
 * Uses Laplacian variance method
 */
export async function computeBlurScore(inputPath: string): Promise<number> {
  try {
    // Convert to grayscale and get raw pixel data
    const { data, info } = await sharp(inputPath)
      .greyscale()
      .resize(200, 200, { fit: "inside" })
      .raw()
      .toBuffer({ resolveWithObject: true });

    const w = info.width,
      h = info.height;

    // Laplacian kernel: [0,1,0, 1,-4,1, 0,1,0]
    let sum = 0,
      count = 0;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * w + x;
        const lap =
          data[idx - w] +
          data[idx + w] +
          data[idx - 1] +
          data[idx + 1] -
          4 * data[idx];
        sum += lap * lap;
        count++;
      }
    }

    const variance = sum / count;
    // Normalize to 0-100 scale (variance > 500 = sharp)
    return Math.min(100, Math.round(Math.sqrt(variance) / 5));
  } catch {
    return 50; // unknown
  }
}
