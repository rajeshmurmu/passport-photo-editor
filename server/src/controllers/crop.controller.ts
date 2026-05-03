import asyncHandler from "@/utils/asyncHandler";
import { Request, Response } from 'express';
import fs from 'fs';
import { v4 as uuidv4 } from 'uuid';
import sharp from 'sharp';
import { PASSPORT_STANDARDS } from '@/types';
import type { FaceDetectionResult, CropRegion, ValidationWarning, PassportStandard } from '@/types';
import path from "path";

const outputDir = path.join(__dirname, '../../outputs');



export const cropImage = asyncHandler(async (req: Request, res: Response) => {
    try {
        const { imagePath, faceDetection, standardId = 'generic', manualCrop } = req.body;

        if (!imagePath) return res.status(400).json({ error: 'imagePath required' });
        if (!fs.existsSync(imagePath)) return res.status(404).json({ error: 'Image file not found' });

        const standard = PASSPORT_STANDARDS[standardId] || PASSPORT_STANDARDS.generic;
        const sessionId = uuidv4();

        // Get image dimensions
        const meta = await sharp(imagePath).metadata();
        const imgW = meta.width!;
        const imgH = meta.height!;

        let cropRegion: CropRegion;
        const warnings: ValidationWarning[] = [];

        if (manualCrop) {
            // Use manually specified crop region
            cropRegion = manualCrop;
        } else if (faceDetection?.detected && faceDetection.landmarks) {
            // PASSPORT CROP ALGORITHM using face landmarks
            cropRegion = computePassportCrop(faceDetection, standard, imgW, imgH, warnings);
        } else {
            // Fallback: center crop with standard aspect ratio
            cropRegion = computeFallbackCrop(imgW, imgH, standard);
            warnings.push({
                code: 'NO_FACE',
                severity: 'warning',
                message: 'No face detected. Applied center crop — please verify alignment manually.'
            });
        }

        // Apply crop with sharp
        const { x, y, width, height, rotation } = cropRegion;
        const outputFilename = `${sessionId}_cropped.jpg`;
        const outputPath = path.join(outputDir, outputFilename);

        // Output pixel dimensions at 300 DPI
        const pxW = Math.round(standard.widthMm * standard.dpi / 25.4);
        const pxH = Math.round(standard.heightMm * standard.dpi / 25.4);

        const left = Math.max(0, Math.round(x));
        const top = Math.max(0, Math.round(y));
        const extractWidth = Math.min(Math.round(width), imgW - left);
        const extractHeight = Math.min(Math.round(height), imgH - top);

        let pipeline = sharp(imagePath).extract({
            left,
            top,
            width: extractWidth,
            height: extractHeight,
        });

        // Apply tilt correction after extraction to keep coordinates in original image space.
        if (Math.abs(rotation) > 0.5) {
            pipeline = pipeline.rotate(-rotation, { background: { r: 255, g: 255, b: 255, alpha: 1 } });
        }

        await pipeline
            .resize(pxW, pxH, { fit: 'fill' })
            .jpeg({ quality: 95 })
            .toFile(outputPath);

        const serverUrl = `${req.protocol}://${req.get('host')}`;

        return res.json({
            success: true,
            croppedUrl: `${serverUrl}/outputs/${outputFilename}`,
            croppedPath: outputPath,
            cropRegion,
            outputDimensions: { width: pxW, height: pxH, dpi: standard.dpi },
            validationWarnings: warnings
        });

    } catch (err: any) {
        console.error('Crop error:', err);
        return res.status(500).json({ error: err.message || 'Crop failed' });
    }
})




/**
 * CORE PASSPORT CROP ALGORITHM
 *
 * Uses face landmarks to precisely position the face according to passport standards.
 *
 * Algorithm:
 * 1. Detect eye line (average Y of both eyes)
 * 2. Estimate head height from bounding box (+ forehead estimation)
 * 3. Compute required crop height so head occupies targetHeadFraction
 * 4. Position eye line at eyeLinePosition fraction of crop height
 * 5. Center horizontally on face center X
 * 6. Compute tilt angle from eye vector → rotation correction
 * 7. Clamp crop to image bounds
 * 8. Validate head coverage
 */
function computePassportCrop(
    detection: FaceDetectionResult,
    standard: PassportStandard,
    imgW: number,
    imgH: number,
    warnings: ValidationWarning[]
): CropRegion {
    const { boundingBox: bb, landmarks: lm } = detection;
    if (!bb || !lm) throw new Error('Invalid face detection data');

    const targetAspect = standard.widthMm / standard.heightMm;
    const targetHeadFraction = (standard.headHeightMin + standard.headHeightMax) / 2; // 0.75
    const eyeLineFraction = standard.eyeLinePosition; // 0.50

    // === Step 1: Get key anchor points ===
    const eyeLineY = lm.eyeLineY; // Average Y of both eyes
    const faceCenterX = lm.faceCenter.x;

    // === Step 2: Estimate full head height ===
    // Face bounding box typically excludes forehead
    // Forehead is approximately 25-35% of face height above the eye line
    const eyeToTopOfBbox = eyeLineY - bb.y;
    const foreheadEstimate = eyeToTopOfBbox * 1.4; // Add 40% for hair/top of head
    const headBottom = bb.y + bb.height; // Chin is near bottom of bbox
    const headTop = eyeLineY - foreheadEstimate;
    const estimatedHeadH = headBottom - headTop;

    // === Step 3: Compute crop height for target head fraction ===
    const cropH = estimatedHeadH / targetHeadFraction;
    const cropW = cropH * targetAspect;

    // === Step 4: Position eye line at target fraction of crop ===
    const cropTop = eyeLineY - (eyeLineFraction * cropH);

    // === Step 5: Center horizontally on face center ===
    const cropLeft = faceCenterX - cropW / 2;

    // === Step 6: Compute tilt correction ===
    const dx = lm.rightEye.x - lm.leftEye.x;
    const dy = lm.rightEye.y - lm.leftEye.y;
    const tiltAngle = Math.atan2(dy, dx) * 180 / Math.PI;

    if (Math.abs(tiltAngle) > 5) {
        warnings.push({
            code: 'HEAD_TILT',
            severity: 'warning',
            message: `Head tilted ${Math.abs(tiltAngle).toFixed(1)}°. Auto-correction applied.`
        });
    } else if (Math.abs(tiltAngle) > 2) {
        warnings.push({
            code: 'HEAD_TILT_MINOR',
            severity: 'info',
            message: `Slight head tilt detected (${tiltAngle.toFixed(1)}°). Corrected automatically.`
        });
    }

    // === Step 7: Clamp crop to image boundaries ===
    const clampedLeft = Math.max(0, Math.min(cropLeft, imgW - cropW));
    const clampedTop = Math.max(0, Math.min(cropTop, imgH - cropH));
    const clampedW = Math.min(cropW, imgW - clampedLeft);
    const clampedH = Math.min(cropH, imgH - clampedTop);

    // If crop was clamped significantly, warn
    if (clampedLeft !== cropLeft || clampedTop !== cropTop) {
        warnings.push({
            code: 'CROP_CLAMPED',
            severity: 'info',
            message: 'Face near image edge — crop was adjusted to fit within bounds.'
        });
    }

    // === Step 8: Validate head coverage ===
    const actualHeadFraction = estimatedHeadH / clampedH;
    if (actualHeadFraction < standard.headHeightMin) {
        warnings.push({
            code: 'HEAD_TOO_SMALL',
            severity: 'warning',
            message: `Head occupies ${Math.round(actualHeadFraction * 100)}% of photo (min: ${Math.round(standard.headHeightMin * 100)}%). Subject should be closer.`
        });
    } else if (actualHeadFraction > standard.headHeightMax) {
        warnings.push({
            code: 'HEAD_TOO_LARGE',
            severity: 'warning',
            message: `Head occupies ${Math.round(actualHeadFraction * 100)}% of photo (max: ${Math.round(standard.headHeightMax * 100)}%). Subject should be farther.`
        });
    }

    return {
        x: clampedLeft,
        y: clampedTop,
        width: clampedW,
        height: clampedH,
        scaleX: 1,
        scaleY: 1,
        rotation: tiltAngle // positive = clockwise tilt, will be counter-rotated
    };
}

function computeFallbackCrop(imgW: number, imgH: number, standard: PassportStandard): CropRegion {
    const targetAspect = standard.widthMm / standard.heightMm;
    let cropW: number, cropH: number;

    if (imgW / imgH > targetAspect) {
        cropH = imgH;
        cropW = cropH * targetAspect;
    } else {
        cropW = imgW;
        cropH = cropW / targetAspect;
    }

    return {
        x: (imgW - cropW) / 2,
        y: (imgH - cropH) / 2,
        width: cropW,
        height: cropH,
        scaleX: 1, scaleY: 1, rotation: 0
    };
}