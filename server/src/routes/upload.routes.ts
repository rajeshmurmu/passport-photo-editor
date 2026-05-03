import { Router } from "express";
import { uploadImage } from "@/controllers/upload.controller";
import { upload } from "@/utils/multer";

const router = Router();

/**
 * POST /api/upload
 * Accepts multipart/form-data with field "photo"
 * Returns: { fileId, url, quality, warnings }
 */
router.route("/").post(upload.single("photo"), uploadImage);

export { router as uploadRouter };
