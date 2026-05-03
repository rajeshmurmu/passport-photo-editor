import { Router } from "express";

import { cropImage } from "@/controllers/crop.controller";

const router = Router();

/**
 * POST /api/crop
 * Body: {
 *   imageUrl OR imagePath,
 *   faceDetection: FaceDetectionResult (from client face-api.js),
 *   standardId: string,
 *   manualCrop?: CropRegion
 * }
 * Returns: { croppedUrl, cropRegion, validationWarnings }
 *
 * This implements the FULL passport crop algorithm using face landmarks.
 */
router.route("/").post(cropImage);

export { router as cropRouter };
