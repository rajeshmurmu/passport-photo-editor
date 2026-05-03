export interface PassportStandard {
  id: string;
  label: string;
  country: string;
  widthMm: number;
  heightMm: number;
  dpi: number;
  backgroundColor: "white" | "light-grey" | "light-blue";
  headHeightMin: number; // fraction of total height
  headHeightMax: number;
  eyeLinePosition: number; // fraction from top
  requireNeutralExpression: boolean;
  requireGlassesOff?: boolean;
  info: string;
}

export interface FaceLandmarks {
  leftEye: { x: number; y: number };
  rightEye: { x: number; y: number };
  nose: { x: number; y: number };
  leftMouth: { x: number; y: number };
  rightMouth: { x: number; y: number };
  chin: { x: number; y: number };
  faceCenter: { x: number; y: number };
  eyeLineY: number;
  tiltAngleDeg: number;
}

export interface FaceDetectionResult {
  detected: boolean;
  boundingBox: { x: number; y: number; width: number; height: number } | null;
  landmarks: FaceLandmarks | null;
  headHeightFraction: number;
  confidence: number;
  warnings: ValidationWarning[];
}

export interface CropRegion {
  x: number;
  y: number;
  width: number;
  height: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
}

export interface ValidationWarning {
  code: string;
  severity: "error" | "warning" | "info";
  message: string;
}

export interface ImageQualityMetrics {
  width: number;
  height: number;
  dpi?: number;
  blurScore: number; // 0-100, higher = sharper
  isAcceptable: boolean;
  warnings: ValidationWarning[];
}

export interface ProcessingOptions {
  removeBackground: boolean;
  enhanceImage: boolean;
  autoAlign: boolean;
  backgroundColor: string;
  standard: PassportStandard;
}

export interface ProcessingResult {
  success: boolean;
  originalUrl?: string;
  bgRemovedUrl?: string;
  processedUrl?: string;
  finalUrl?: string;
  faceDetection?: FaceDetectionResult;
  cropRegion?: CropRegion;
  quality?: ImageQualityMetrics;
  error?: string;
}

export interface GridConfig {
  count: 6 | 8 | 12 | 16;
  pageSize: "A4" | "letter";
  spacing: number; // mm
  margin: number; // mm
  includeCutMarks: boolean;
  includeBorder: boolean;
}

export const PASSPORT_STANDARDS: Record<string, PassportStandard> = {
  generic: {
    id: "generic",
    label: "Generic",
    country: "International",
    widthMm: 35,
    heightMm: 45,
    dpi: 300,
    backgroundColor: "white",
    headHeightMin: 0.7,
    headHeightMax: 0.8,
    eyeLinePosition: 0.5,
    requireNeutralExpression: true,
    info: "35x45mm · 300 DPI · White background · Head 70-80% of height",
  },
  us: {
    id: "us",
    label: "US Passport",
    country: "United States",
    widthMm: 51,
    heightMm: 51,
    dpi: 300,
    backgroundColor: "white",
    headHeightMin: 0.69,
    headHeightMax: 0.8,
    eyeLinePosition: 0.56,
    requireNeutralExpression: true,
    requireGlassesOff: true,
    info: "51x51mm · 300 DPI · White · Head 25-35mm · Eyes 28-35mm from bottom",
  },
  uk: {
    id: "uk",
    label: "UK Passport",
    country: "United Kingdom",
    widthMm: 35,
    heightMm: 45,
    dpi: 300,
    backgroundColor: "light-grey",
    headHeightMin: 0.64,
    headHeightMax: 0.76,
    eyeLinePosition: 0.5,
    requireNeutralExpression: true,
    info: "35x45mm · 300 DPI · Light grey · Head 29-34mm tall",
  },
  schengen: {
    id: "schengen",
    label: "Schengen Visa",
    country: "EU/Schengen",
    widthMm: 35,
    heightMm: 45,
    dpi: 300,
    backgroundColor: "white",
    headHeightMin: 0.7,
    headHeightMax: 0.8,
    eyeLinePosition: 0.5,
    requireNeutralExpression: true,
    info: "35x45mm · 300 DPI · White background · ICAO compliant",
  },
  india: {
    id: "india",
    label: "India Passport",
    country: "India",
    widthMm: 35,
    heightMm: 45,
    dpi: 300,
    backgroundColor: "white",
    headHeightMin: 0.7,
    headHeightMax: 0.8,
    eyeLinePosition: 0.5,
    requireNeutralExpression: true,
    info: "35x45mm · 300 DPI · White background · Matt finish required",
  },
  china: {
    id: "china",
    label: "China Visa",
    country: "China",
    widthMm: 33,
    heightMm: 48,
    dpi: 300,
    backgroundColor: "white",
    headHeightMin: 0.68,
    headHeightMax: 0.75,
    eyeLinePosition: 0.5,
    requireNeutralExpression: true,
    info: "33x48mm · 300 DPI · White background · Face covers 70-80%",
  },
  canada: {
    id: "canada",
    label: "Canada Passport",
    country: "Canada",
    widthMm: 50,
    heightMm: 70,
    dpi: 300,
    backgroundColor: "white",
    headHeightMin: 0.64,
    headHeightMax: 0.76,
    eyeLinePosition: 0.5,
    requireNeutralExpression: true,
    info: "50x70mm · 300 DPI · White background · Head 31-36mm",
  },
  australia: {
    id: "australia",
    label: "Australia Passport",
    country: "Australia",
    widthMm: 35,
    heightMm: 45,
    dpi: 300,
    backgroundColor: "white",
    headHeightMin: 0.7,
    headHeightMax: 0.8,
    eyeLinePosition: 0.5,
    requireNeutralExpression: true,
    info: "35x45mm · 300 DPI · White background · ICAO compliant",
  },
};
