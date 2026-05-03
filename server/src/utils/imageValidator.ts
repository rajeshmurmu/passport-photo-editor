import { computeBlurScore } from "./imageProcessor";
import type { ImageQualityMetrics, ValidationWarning } from "@/types";

export async function validateImageQuality(
  filePath: string,
  width: number,
  height: number
): Promise<ImageQualityMetrics> {
  const warnings: ValidationWarning[] = [];

  // Resolution check
  if (width < 300 || height < 300) {
    warnings.push({
      code: "RES_CRITICAL",
      severity: "error",
      message: "Image too small. Minimum 300x300px required.",
    });
  } else if (width < 600 || height < 800) {
    warnings.push({
      code: "RES_LOW",
      severity: "warning",
      message:
        "Low resolution. Recommend at least 600x800px for best print quality.",
    });
  }

  // Aspect ratio check for portrait
  const aspect = width / height;
  if (aspect > 1.2) {
    warnings.push({
      code: "LANDSCAPE",
      severity: "warning",
      message:
        "Image is landscape orientation. Portrait photos work best for passports.",
    });
  }

  // Blur detection
  const blurScore = await computeBlurScore(filePath);
  if (blurScore < 20) {
    warnings.push({
      code: "BLUR",
      severity: "error",
      message: "Image appears blurry. Use a sharp, in-focus photo.",
    });
  } else if (blurScore < 40) {
    warnings.push({
      code: "BLUR_MILD",
      severity: "warning",
      message: "Image may be slightly out of focus.",
    });
  }

  return {
    width,
    height,
    blurScore,
    isAcceptable: warnings.filter((w) => w.severity === "error").length === 0,
    warnings,
  };
}
