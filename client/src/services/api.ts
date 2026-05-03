import axios from "axios";
import type {
  ProcessingResult,
  FaceDetectionResult,
  CropRegion,
  ImageQualityMetrics,
  ValidationWarning,
} from "@/types";

const API_BASE =
  import.meta.env.VITE_API_BASE_URL || "http://localhost:3001/api";

const api = axios.create({
  baseURL: API_BASE,
  timeout: 60000, // 60s for AI processing
});

//  Upload

export async function uploadPhoto(
  file: File,
  onProgress?: (pct: number) => void,
) {
  const formData = new FormData();
  formData.append("photo", file);

  const res = await api.post("/upload", formData, {
    headers: { "Content-Type": "multipart/form-data" },
    onUploadProgress: (e) => {
      if (onProgress && e.total) {
        onProgress(Math.round((e.loaded / e.total) * 100));
      }
    },
  });

  return res.data as {
    success: boolean;
    fileId: string;
    filename: string;
    url: string;
    metadata: { width: number; height: number; format: string; size: number };
    quality: ImageQualityMetrics;
  };
}

export async function uploadDataUrl(
  dataUrl: string,
  filename: string = "cropped.jpg",
  onProgress?: (pct: number) => void,
) {
  const response = await fetch(dataUrl);
  const blob = await response.blob();
  const file = new File([blob], filename, { type: blob.type });
  return uploadPhoto(file, onProgress);
}

//  AI Processing Pipeline

export async function processImage(
  fileId: string,
  options: {
    removeBackground?: boolean;
    enhance?: boolean;
    backgroundColor?: string;
    standardId?: string;
  },
): Promise<ProcessingResult> {
  const res = await api.post("/process", { fileId, options });
  return res.data;
}

//  Face Detection + Crop ─

export async function cropPassport(params: {
  imagePath: string;
  faceDetection?: FaceDetectionResult;
  standardId?: string;
  manualCrop?: CropRegion;
}) {
  const res = await api.post("/crop", params);
  return res.data as {
    success: boolean;
    croppedUrl: string;
    croppedPath: string;
    cropRegion: CropRegion;
    outputDimensions: { width: number; height: number; dpi: number };
    validationWarnings: ValidationWarning[];
  };
}

//  Grid Generator

export async function generatePrintGrid(params: {
  imagePath: string;
  count: number;
  standardId?: string;
  spacingMm?: number;
  marginMm?: number;
  includeCutMarks?: boolean;
}) {
  const res = await api.post("/generate-grid", params);
  return res.data as {
    success: boolean;
    gridUrl: string;
    gridPath: string;
    layout: Array<{ x: number; y: number; w: number; h: number }>;
    dimensions: {
      pageWidth: number;
      pageHeight: number;
      dpi: number;
      photoWidth: number;
      photoHeight: number;
      cols: number;
      rows: number;
      count: number;
    };
  };
}

//  Download

export function getDownloadUrl(filename: string, format?: string): string {
  return `${API_BASE}/download/${filename}${format ? `?format=${format}` : ""}`;
}

//  Health

export async function checkHealth() {
  const res = await api.get("/health");
  return res.data as {
    status: string;
    services: { removeBg: boolean; cloudinary: boolean };
  };
}
