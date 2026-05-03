import { gridImage } from "@/controllers/grid.controller";
import { Router } from "express";

const router = Router();

/**
 * POST /api/generate-grid
 * Body: { imagePath, count, standardId, spacing, includeCutMarks }
 * Returns: { gridUrl, gridPath, layout }
 *
 * Generates a print-ready A4 sheet with multiple passport photos,
 * proper spacing, and cut marks. All dimensions in 300 DPI pixels.
 */

router.route("/").post(gridImage);

export { router as gridRouter };
