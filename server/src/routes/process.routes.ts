import { processImage } from "@/controllers/imageProcess.controller";
import { Router } from "express";

const router = Router();

router.route("/").post(processImage);

export { router as processRouter };
