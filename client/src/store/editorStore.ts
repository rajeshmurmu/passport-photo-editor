import { create } from "zustand";
import { devtools } from "zustand/middleware";
import type {
  PassportStandard,
  FaceDetectionResult,
  CropRegion,
  ValidationWarning,
  ImageQualityMetrics,
  GridConfig,
} from "@/types";
import { PASSPORT_STANDARDS } from "@/types";

export interface ImageAdjustments {
  brightness: number; // -100 to 100
  contrast: number; // -100 to 100
  saturation: number; // -100 to 100
  sharpness: number; // 0 to 100
}

export interface EditorTransform {
  scale: number;
  offsetX: number;
  offsetY: number;
  rotation: number; // degrees, applied on top of auto tilt correction
}

export type ProcessingStage =
  | "idle"
  | "uploading"
  | "bg-removing"
  | "enhancing"
  | "detecting-face"
  | "cropping"
  | "done"
  | "error";

export type ActiveTool = "move" | "zoom" | "rotate" | "crop";

export interface EditorState {
  // Images (as data URLs or blob URLs)
  originalImageUrl: string | null;
  bgRemovedImageUrl: string | null;
  processedImageUrl: string | null;
  finalImageUrl: string | null;

  // Server-side refs
  fileId: string | null;
  sessionId: string | null;

  // Face detection
  faceDetection: FaceDetectionResult | null;
  cropRegion: CropRegion | null;

  // Editor controls
  bgColor: string;
  adjustments: ImageAdjustments;
  transform: EditorTransform;
  activeTool: ActiveTool;

  // Standards
  standard: PassportStandard;
  standardId: string;

  // Grid
  gridConfig: GridConfig;
  gridImageUrl: string | null;

  // Quality
  quality: ImageQualityMetrics | null;
  validationWarnings: ValidationWarning[];

  // UI state
  processingStage: ProcessingStage;
  processingProgress: number;
  processingMessage: string;
  activeTab: "photo" | "crop" | "adjust" | "grid";
  showGuides: boolean;
  showFaceBox: boolean;

  // Actions
  setOriginalImage: (url: string, fileId: string) => void;
  setProcessedImage: (url: string) => void;
  setFinalImage: (url: string) => void;
  setBgRemovedImage: (url: string) => void;
  setFaceDetection: (result: FaceDetectionResult) => void;
  setCropRegion: (region: CropRegion) => void;
  setBgColor: (color: string) => void;
  setAdjustments: (adj: Partial<ImageAdjustments>) => void;
  resetAdjustments: () => void;
  setTransform: (t: Partial<EditorTransform>) => void;
  resetTransform: () => void;
  setActiveTool: (tool: ActiveTool) => void;
  setStandard: (id: string) => void;
  setGridConfig: (cfg: Partial<GridConfig>) => void;
  resetGridConfig: () => void;
  setGridImageUrl: (url: string) => void;
  setQuality: (q: ImageQualityMetrics) => void;
  setValidationWarnings: (w: ValidationWarning[]) => void;
  addValidationWarning: (w: ValidationWarning) => void;
  setProcessing: (
    stage: ProcessingStage,
    progress?: number,
    message?: string,
  ) => void;
  setActiveTab: (tab: EditorState["activeTab"]) => void;
  toggleGuides: () => void;
  toggleFaceBox: () => void;
  reset: () => void;
}

const DEFAULT_ADJUSTMENTS: ImageAdjustments = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  sharpness: 20,
};

const DEFAULT_TRANSFORM: EditorTransform = {
  scale: 1,
  offsetX: 0,
  offsetY: 0,
  rotation: 0,
};

const DEFAULT_GRID_CONFIG: GridConfig = {
  count: 8,
  pageSize: "A4",
  spacing: 4,
  margin: 4,
  includeCutMarks: false,
  includeBorder: false,
};

export const useEditorStore = create<EditorState>()(
  devtools(
    (set) => ({
      // Initial state
      originalImageUrl: null,
      bgRemovedImageUrl: null,
      processedImageUrl: null,
      finalImageUrl: null,
      fileId: null,
      sessionId: null,
      faceDetection: null,
      cropRegion: null,
      bgColor: "#0f9afd",
      adjustments: { ...DEFAULT_ADJUSTMENTS },
      transform: { ...DEFAULT_TRANSFORM },
      activeTool: "move",
      standard: PASSPORT_STANDARDS.generic,
      standardId: "generic",
      gridConfig: { ...DEFAULT_GRID_CONFIG },
      gridImageUrl: null,
      quality: null,
      validationWarnings: [],
      processingStage: "idle",
      processingProgress: 0,
      processingMessage: "",
      activeTab: "photo",
      showGuides: false,
      showFaceBox: false,

      // Actions
      setOriginalImage: (url, fileId) =>
        set({
          // Set new image
          originalImageUrl: url,
          fileId,
          // Clear ALL derived state so nothing from the previous photo bleeds through
          bgRemovedImageUrl: null,
          processedImageUrl: null,
          finalImageUrl: null,
          faceDetection: null,
          cropRegion: null,
          quality: null,
          validationWarnings: [],
          gridImageUrl: null,
          sessionId: null,
          // Reset transform so new image fits the viewport
          transform: { ...DEFAULT_TRANSFORM },
        }),

      setBgRemovedImage: (url) => set({ bgRemovedImageUrl: url }),

      setProcessedImage: (url) => set({ processedImageUrl: url }),
      setFinalImage: (url) => set({ finalImageUrl: url }),

      setFaceDetection: (result) => set({ faceDetection: result }),
      setCropRegion: (region) => set({ cropRegion: region }),

      setBgColor: (color) => set({ bgColor: color }),

      setAdjustments: (adj) =>
        set((s) => ({ adjustments: { ...s.adjustments, ...adj } })),

      resetAdjustments: () => set({ adjustments: { ...DEFAULT_ADJUSTMENTS } }),

      setTransform: (t) =>
        set((s) => ({ transform: { ...s.transform, ...t } })),

      resetTransform: () => set({ transform: { ...DEFAULT_TRANSFORM } }),

      setActiveTool: (tool) => set({ activeTool: tool }),

      setStandard: (id) => {
        const standard = PASSPORT_STANDARDS[id] || PASSPORT_STANDARDS.generic;
        set({ standard, standardId: id });
      },

      setGridConfig: (cfg) =>
        set((s) => ({ gridConfig: { ...s.gridConfig, ...cfg } })),

      resetGridConfig: () =>
        set(() => ({ gridConfig: { ...DEFAULT_GRID_CONFIG } })),

      setGridImageUrl: (url) => set({ gridImageUrl: url }),

      setQuality: (q) => set({ quality: q }),

      setValidationWarnings: (w) => set({ validationWarnings: w }),

      addValidationWarning: (w) =>
        set((s) => ({
          validationWarnings: [
            ...s.validationWarnings.filter((x) => x.code !== w.code),
            w,
          ],
        })),

      setProcessing: (stage, progress = 0, message = "") =>
        set({
          processingStage: stage,
          processingProgress: progress,
          processingMessage: message,
        }),

      setActiveTab: (tab) => set({ activeTab: tab }),
      toggleGuides: () => set((s) => ({ showGuides: !s.showGuides })),
      toggleFaceBox: () => set((s) => ({ showFaceBox: !s.showFaceBox })),

      reset: () =>
        set({
          originalImageUrl: null,
          bgRemovedImageUrl: null,
          processedImageUrl: null,
          finalImageUrl: null,
          fileId: null,
          sessionId: null,
          faceDetection: null,
          cropRegion: null,
          adjustments: { ...DEFAULT_ADJUSTMENTS },
          transform: { ...DEFAULT_TRANSFORM },
          quality: null,
          validationWarnings: [],
          processingStage: "idle",
          processingProgress: 0,
          gridImageUrl: null,
        }),
    }),
    { name: "passport-editor" },
  ),
);
