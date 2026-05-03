import { useCallback, useRef, useState } from "react";
import type {
  FaceDetectionResult,
  FaceLandmarks,
  ValidationWarning,
} from "@/types";
import * as faceapi from "face-api.js";

/**
 * useFaceDetection
 *
 * Client-side face detection using face-api.js (MediaPipe-compatible API).
 * Extracts:
 *   - Face bounding box
 *   - 68 facial landmarks → derives eye positions, chin, eye line, tilt angle
 *
 * Falls back to a canvas-based skin-tone heuristic if models fail to load.
 */
export function useFaceDetection() {
  const [isLoading, setIsLoading] = useState(false);
  const [isModelLoaded, setIsModelLoaded] = useState(false);
  const modelsAttempted = useRef(false);

  /** Load face-api.js models from CDN or /models directory */
  const loadModels = useCallback(async (): Promise<boolean> => {
    if (isModelLoaded) return true;
    if (modelsAttempted.current) return false;
    modelsAttempted.current = true;

    try {
      // Dynamic import to avoid SSR issues
      // const faceapi = await import('face-api.js');

      // Models served from /public/models (copy from face-api.js dist)
      const MODEL_URL = "/models";

      await Promise.all([
        faceapi.nets.ssdMobilenetv1.loadFromUri(MODEL_URL),
        faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
        faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
      ]);

      setIsModelLoaded(true);
      return true;
    } catch (err) {
      console.warn(
        "face-api.js models failed to load, using fallback detector:",
        err,
      );
      return false;
    }
  }, [isModelLoaded]);

  /**
   * Detect face in an HTMLImageElement.
   * Returns full FaceDetectionResult with landmarks.
   */
  const detectFace = useCallback(
    async (imageEl: HTMLImageElement): Promise<FaceDetectionResult> => {
      setIsLoading(true);

      try {
        const modelLoaded = await loadModels();

        if (modelLoaded) {
          return await detectWithFaceApi(imageEl);
        } else {
          return await detectWithFallback(imageEl);
        }
      } finally {
        setIsLoading(false);
      }
    },
    [loadModels],
  );

  return { detectFace, isLoading, isModelLoaded };
}

//  face-api.js detector

async function detectWithFaceApi(
  imageEl: HTMLImageElement,
): Promise<FaceDetectionResult> {
  const options = new faceapi.SsdMobilenetv1Options({ minConfidence: 0.5 });

  // Detect all faces with landmarks
  const detections = await faceapi
    .detectAllFaces(imageEl, options)
    .withFaceLandmarks();

  if (!detections.length) {
    return noFaceResult("No face detected in image.");
  }

  // Pick the largest face (highest area bounding box)
  const largest = detections.reduce((best, curr) =>
    curr.detection.box.area > best.detection.box.area ? curr : best,
  );

  const box = largest.detection.box;
  const pts = largest.landmarks.positions; // 68 landmark points

  // Extract key landmarks (68-point model indices)
  // Left eye center: pts 36-41 (average)
  // Right eye center: pts 42-47 (average)
  // Nose tip: pt 30
  // Left mouth corner: pt 48
  // Right mouth corner: pt 54
  // Chin: pt 8

  const leftEyePoints = pts.slice(36, 42);
  const rightEyePoints = pts.slice(42, 48);

  const leftEye = avgPoint(leftEyePoints);
  const rightEye = avgPoint(rightEyePoints);
  const nose = { x: pts[30].x, y: pts[30].y };
  const leftMouth = { x: pts[48].x, y: pts[48].y };
  const rightMouth = { x: pts[54].x, y: pts[54].y };
  const chin = { x: pts[8].x, y: pts[8].y };

  const eyeLineY = (leftEye.y + rightEye.y) / 2;
  const faceCenter = { x: (leftEye.x + rightEye.x) / 2, y: eyeLineY };

  // Tilt angle: angle of the line between eyes relative to horizontal
  const dx = rightEye.x - leftEye.x;
  const dy = rightEye.y - leftEye.y;
  const tiltAngleDeg = Math.atan2(dy, dx) * (180 / Math.PI);

  const landmarks: FaceLandmarks = {
    leftEye,
    rightEye,
    nose,
    leftMouth,
    rightMouth,
    chin,
    faceCenter,
    eyeLineY,
    tiltAngleDeg,
  };

  const imgH = imageEl.naturalHeight;
  const headHeightFraction = box.height / imgH;
  const warnings = buildWarnings(
    headHeightFraction,
    tiltAngleDeg,
    largest.detection.score,
  );

  return {
    detected: true,
    boundingBox: { x: box.x, y: box.y, width: box.width, height: box.height },
    landmarks,
    headHeightFraction,
    confidence: largest.detection.score,
    warnings,
  };
}

//  Canvas-based fallback detector

async function detectWithFallback(
  imageEl: HTMLImageElement,
): Promise<FaceDetectionResult> {
  const w = imageEl.naturalWidth;
  const h = imageEl.naturalHeight;

  // Downsample for performance
  const scale = Math.min(1, 400 / Math.max(w, h));
  const sw = Math.round(w * scale);
  const sh = Math.round(h * scale);

  const canvas = document.createElement("canvas");
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(imageEl, 0, 0, sw, sh);

  const imageData = ctx.getImageData(0, 0, sw, sh);
  const data = imageData.data;

  // Scan for skin-tone pixels in the upper-centre portrait zone
  const skinPixels: { x: number; y: number }[] = [];
  const step = 3;

  for (let y = Math.floor(sh * 0.03); y < Math.floor(sh * 0.88); y += step) {
    for (let x = Math.floor(sw * 0.1); x < Math.floor(sw * 0.9); x += step) {
      const i = (y * sw + x) * 4;
      const r = data[i],
        g = data[i + 1],
        b = data[i + 2];
      if (isSkinPixel(r, g, b)) skinPixels.push({ x, y });
    }
  }

  if (skinPixels.length < 30) {
    // Hard fallback: assume face is centred upper portrait
    const fw = sw * 0.5,
      fh = sh * 0.6;
    const fx = (sw - fw) / 2,
      fy = sh * 0.05;
    return buildFallbackResult(
      fx / scale,
      fy / scale,
      fw / scale,
      fh / scale,
      h,
    );
  }

  const xs = skinPixels.map((p) => p.x);
  const ys = skinPixels.map((p) => p.y);
  const minX = Math.min(...xs),
    maxX = Math.max(...xs);
  const minY = Math.min(...ys),
    maxY = Math.max(...ys);

  // Scale back to original image space
  const fx = minX / scale,
    fy = minY / scale;
  const fw = (maxX - minX) / scale,
    fh = (maxY - minY) / scale;

  return buildFallbackResult(fx, fy, fw, fh, h);
}

function buildFallbackResult(
  fx: number,
  fy: number,
  fw: number,
  fh: number,
  imgH: number,
): FaceDetectionResult {
  const cx = fx + fw / 2;

  // Estimate landmarks from bounding box proportions
  const leftEye = { x: cx - fw * 0.18, y: fy + fh * 0.38 };
  const rightEye = { x: cx + fw * 0.18, y: fy + fh * 0.38 };
  const nose = { x: cx, y: fy + fh * 0.6 };
  const leftMouth = { x: cx - fw * 0.14, y: fy + fh * 0.78 };
  const rightMouth = { x: cx + fw * 0.14, y: fy + fh * 0.78 };
  const chin = { x: cx, y: fy + fh * 0.95 };
  const eyeLineY = (leftEye.y + rightEye.y) / 2;
  const faceCenter = { x: cx, y: eyeLineY };

  const headHeightFraction = fh / imgH;
  const warnings = buildWarnings(headHeightFraction, 0, 0.6);
  warnings.push({
    code: "FALLBACK_DETECTION",
    severity: "info",
    message:
      "Using estimated face position. Load face-api.js models for precision.",
  });

  return {
    detected: true,
    boundingBox: { x: fx, y: fy, width: fw, height: fh },
    landmarks: {
      leftEye,
      rightEye,
      nose,
      leftMouth,
      rightMouth,
      chin,
      faceCenter,
      eyeLineY,
      tiltAngleDeg: 0,
    },
    headHeightFraction,
    confidence: 0.6,
    warnings,
  };
}

//  Helpers

function avgPoint(pts: Array<{ x: number; y: number }>) {
  return {
    x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
    y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
  };
}

function isSkinPixel(r: number, g: number, b: number): boolean {
  const brightness = (r + g + b) / 3;
  // Broad multi-ethnicity skin tone model
  return (
    r > 60 &&
    g > 40 &&
    b > 20 &&
    r > g &&
    r > b &&
    r - b > 15 &&
    brightness > 50 &&
    brightness < 245 &&
    Math.abs(r - g) < 80
  );
}

function buildWarnings(
  headFraction: number,
  tiltDeg: number,
  confidence: number,
): ValidationWarning[] {
  const warnings: ValidationWarning[] = [];

  if (headFraction < 0.6) {
    warnings.push({
      code: "HEAD_TOO_SMALL",
      severity: "warning",
      message: `Head is ${Math.round(headFraction * 100)}% of image height (need 70–80%). Move closer.`,
    });
  } else if (headFraction > 0.9) {
    warnings.push({
      code: "HEAD_TOO_LARGE",
      severity: "warning",
      message: `Head is ${Math.round(headFraction * 100)}% of image height (need 70–80%). Move further away.`,
    });
  }

  if (Math.abs(tiltDeg) > 8) {
    warnings.push({
      code: "HEAD_TILT",
      severity: "warning",
      message: `Head tilted ${Math.abs(tiltDeg).toFixed(1)}°. Auto-correction applied.`,
    });
  }

  if (confidence < 0.6) {
    warnings.push({
      code: "LOW_CONFIDENCE",
      severity: "info",
      message: "Low detection confidence. Ensure face is clearly visible.",
    });
  }

  return warnings;
}

function noFaceResult(message: string): FaceDetectionResult {
  return {
    detected: false,
    boundingBox: null,
    landmarks: null,
    headHeightFraction: 0,
    confidence: 0,
    warnings: [{ code: "NO_FACE", severity: "error", message }],
  };
}
