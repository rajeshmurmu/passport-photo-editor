import { useCallback } from "react";
import type {
  FaceDetectionResult,
  CropRegion,
  PassportStandard,
  ValidationWarning,
} from "@/types";
import { useEditorStore } from "@/store/editorStore";

/**
 * usePassportCrop
 *
 * Implements the full passport photo cropping algorithm.
 *
 * Algorithm overview:
 * ─
 * Given: face detection landmarks, target standard (dimensions + ratios)
 *
 * 1. Eye Line Anchor
 *    - Compute average Y of left & right eye centers → eyeLineY
 *    - This is the most reliable anchor for passport alignment
 *
 * 2. Head Height Estimation
 *    - Face bbox doesn't include full head (cuts off forehead/hair)
 *    - Estimate top of head: eyeLineY - (distance from eye to chin) * 1.8
 *    - Bottom of head = chin Y from landmarks
 *    - estimatedHeadHeight = chin.y - estimatedTopOfHead
 *
 * 3. Crop Dimensions
 *    - targetHeadFraction = avg(standard.headHeightMin, standard.headHeightMax)
 *    - cropH = estimatedHeadHeight / targetHeadFraction
 *    - cropW = cropH * (standard.widthMm / standard.heightMm)
 *
 * 4. Crop Position
 *    - cropTop = eyeLineY - (standard.eyeLinePosition * cropH)
 *    - cropLeft = faceCenter.x - cropW / 2
 *
 * 5. Tilt Correction
 *    - tiltAngle = atan2(rightEye.y - leftEye.y, rightEye.x - leftEye.x)
 *    - Apply counter-rotation to CropRegion.rotation
 *
 * 6. Clamping
 *    - Clamp crop to [0, imgW] × [0, imgH]
 *    - Flag if clamping was significant (face near edge)
 *
 * 7. Validation
 *    - Check actual head fraction vs standard bounds
 *    - Warn if too small / too large / tilted / near edge
 * ─
 */
export function usePassportCrop() {
  const { setCropRegion, addValidationWarning, standard } = useEditorStore();

  const computeCrop = useCallback(
    (
      detection: FaceDetectionResult,
      imgW: number,
      imgH: number,
      overrideStandard?: PassportStandard,
    ): CropRegion | null => {
      const std = overrideStandard || standard;

      if (
        !detection.detected ||
        !detection.landmarks ||
        !detection.boundingBox
      ) {
        return null;
      }

      const lm = detection.landmarks;
      const bb = detection.boundingBox;
      const warnings: ValidationWarning[] = [];

      //  Step 1: Eye line anchor
      const eyeLineY = lm.eyeLineY;
      const faceCenterX = lm.faceCenter.x;

      //  Step 2: Head height estimation
      // Distance from eye line to chin
      const eyeToChinDist = lm.chin.y - eyeLineY;

      // Forehead is roughly equal to or slightly larger than eye-to-chin
      // Using ratio from anthropometric studies: forehead ≈ 1.1× eye-to-chin
      const foreheadEstimate = eyeToChinDist * 1.1;
      const estimatedHeadTop = eyeLineY - foreheadEstimate;
      const estimatedHeadH = lm.chin.y - estimatedHeadTop;

      // Safety: if landmarks seem unreliable, fall back to bbox
      const headH = estimatedHeadH > 0 ? estimatedHeadH : bb.height * 1.2; // bbox typically underestimates head by ~20%

      //  Step 3: Crop dimensions
      const targetHeadFraction = (std.headHeightMin + std.headHeightMax) / 2;
      const targetAspect = std.widthMm / std.heightMm;

      const cropH = headH / targetHeadFraction;
      const cropW = cropH * targetAspect;

      //  Step 4: Crop position
      const cropTop = eyeLineY - std.eyeLinePosition * cropH;
      const cropLeft = faceCenterX - cropW / 2;

      //  Step 5: Tilt angle ─
      const tiltAngleDeg = lm.tiltAngleDeg;

      if (Math.abs(tiltAngleDeg) > 2) {
        warnings.push({
          code: "TILT_CORRECTED",
          severity: Math.abs(tiltAngleDeg) > 5 ? "warning" : "info",
          message: `Head tilt of ${Math.abs(tiltAngleDeg).toFixed(1)}° corrected automatically.`,
        });
      }

      //  Step 6: Clamp to image boundaries ─
      const rawLeft = cropLeft;
      const rawTop = cropTop;

      const clampedLeft = Math.max(0, Math.min(rawLeft, imgW - cropW));
      const clampedTop = Math.max(0, Math.min(rawTop, imgH - cropH));
      const clampedW = Math.min(cropW, imgW - clampedLeft);
      const clampedH = Math.min(cropH, imgH - clampedTop);

      // Detect significant clamping (face near edge)
      const clampedX = Math.abs(rawLeft - clampedLeft) > cropW * 0.05;
      const clampedY = Math.abs(rawTop - clampedTop) > cropH * 0.05;
      if (clampedX || clampedY) {
        warnings.push({
          code: "CROP_CLAMPED",
          severity: "info",
          message:
            "Face is near the image edge. For best results, ensure more padding around the face.",
        });
      }

      //  Step 7: Validation ─
      const actualHeadFraction = headH / clampedH;
      if (actualHeadFraction < std.headHeightMin - 0.05) {
        warnings.push({
          code: "HEAD_TOO_SMALL",
          severity: "warning",
          message: `Head coverage ${Math.round(actualHeadFraction * 100)}% is below the minimum ${Math.round(std.headHeightMin * 100)}%.`,
        });
      } else if (actualHeadFraction > std.headHeightMax + 0.05) {
        warnings.push({
          code: "HEAD_TOO_LARGE",
          severity: "warning",
          message: `Head coverage ${Math.round(actualHeadFraction * 100)}% exceeds the maximum ${Math.round(std.headHeightMax * 100)}%.`,
        });
      }

      // Reject if face is impossibly small or large
      if (bb.width < 50 || bb.height < 50) {
        warnings.push({
          code: "FACE_TOO_SMALL",
          severity: "error",
          message: "Face too small to process. Use a closer shot.",
        });
      }
      if (bb.width > imgW * 0.95) {
        warnings.push({
          code: "FACE_TOO_LARGE",
          severity: "error",
          message:
            "Face too large. Ensure full head and some shoulders are visible.",
        });
      }

      // Save warnings to store
      warnings.forEach((w) => addValidationWarning(w));

      const cropRegion: CropRegion = {
        x: clampedLeft,
        y: clampedTop,
        width: clampedW,
        height: clampedH,
        scaleX: 1,
        scaleY: 1,
        rotation: tiltAngleDeg, // positive = clockwise; will be counter-rotated during render
      };

      setCropRegion(cropRegion);
      return cropRegion;
    },
    [standard, setCropRegion, addValidationWarning],
  );

  /**
   * Apply crop region to an HTMLCanvasElement — produces the final passport image.
   * Handles rotation correction.
   */
  const applyCrop = useCallback(
    (
      sourceImage: HTMLImageElement,
      cropRegion: CropRegion,
      bgColor: string,
      std: PassportStandard,
      adjustments: { brightness: number; contrast: number; saturation: number },
    ): HTMLCanvasElement => {
      // Output dimensions at 300 DPI (for a 35×45mm standard)
      const outW = Math.round((std.widthMm * std.dpi) / 25.4);
      const outH = Math.round((std.heightMm * std.dpi) / 25.4);

      const offscreen = document.createElement("canvas");
      offscreen.width = outW;
      offscreen.height = outH;
      const ctx = offscreen.getContext("2d")!;

      //  Background
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, outW, outH);

      //  Extract crop with rotation correction
      const { x, y, width, height, rotation } = cropRegion;
      const angleRad = (-rotation * Math.PI) / 180; // counter-rotate

      // Create intermediate canvas for the crop region
      const cropCanvas = document.createElement("canvas");
      cropCanvas.width = Math.round(width);
      cropCanvas.height = Math.round(height);
      const cropCtx = cropCanvas.getContext("2d")!;

      if (Math.abs(rotation) > 0.3) {
        // Rotate around face center within the crop
        const pivotX = cropRegion.x + width / 2;
        const pivotY = cropRegion.y + height / 2;

        cropCtx.save();
        cropCtx.translate(width / 2, height / 2);
        cropCtx.rotate(angleRad);
        cropCtx.translate(-pivotX, -pivotY);
        cropCtx.drawImage(sourceImage, 0, 0);
        cropCtx.restore();
      } else {
        cropCtx.drawImage(sourceImage, -x, -y);
      }

      //  Scale crop to output dimensions
      ctx.drawImage(cropCanvas, 0, 0, outW, outH);

      //  Apply pixel-level adjustments
      if (
        adjustments.brightness !== 0 ||
        adjustments.contrast !== 0 ||
        adjustments.saturation !== 0
      ) {
        applyPixelAdjustments(ctx, outW, outH, adjustments);
      }

      return offscreen;
    },
    [],
  );

  return { computeCrop, applyCrop };
}

// ─ Pixel-level image adjustments

function applyPixelAdjustments(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  adj: { brightness: number; contrast: number; saturation: number },
) {
  const imageData = ctx.getImageData(0, 0, w, h);
  const data = imageData.data;
  const bAdj = adj.brightness * 2.55; // scale to 0-255
  const cFactor = (100 + adj.contrast) / 100;
  const sFactor = (100 + adj.saturation) / 100;

  for (let i = 0; i < data.length; i += 4) {
    let r = data[i],
      g = data[i + 1],
      b = data[i + 2];

    // Brightness (additive)
    r += bAdj;
    g += bAdj;
    b += bAdj;

    // Contrast (around midpoint 128)
    r = (r - 128) * cFactor + 128;
    g = (g - 128) * cFactor + 128;
    b = (b - 128) * cFactor + 128;

    // Saturation
    if (sFactor !== 1) {
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      r = gray + (r - gray) * sFactor;
      g = gray + (g - gray) * sFactor;
      b = gray + (b - gray) * sFactor;
    }

    data[i] = Math.max(0, Math.min(255, Math.round(r)));
    data[i + 1] = Math.max(0, Math.min(255, Math.round(g)));
    data[i + 2] = Math.max(0, Math.min(255, Math.round(b)));
  }

  ctx.putImageData(imageData, 0, 0);
}
