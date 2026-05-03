/**
 * GridGenerator — renders the A4 print grid onto a shared canvas ref.
 *
 * The canvas is always drawn at TRUE 300 DPI (2480×3508 px).
 * A separate smaller preview canvas is shown to the user.
 *
 * Dynamic grid layout: calculates columns and rows based on photo count,
 * spacing, margins, and A4 page size to avoid overflow.
 */

import { useEffect, useRef, useCallback } from "react";
import { useEditorStore } from "../../store/editorStore";
import {
  drawGridOnCanvas,
  loadImage,
  A4_W_PX,
  A4_H_PX,
} from "@/utils/exportUtils";

// Display scale for the preview canvas shown in the UI
const PREVIEW_SCALE = 0.32;
export const PAGE_W = Math.round(A4_W_PX * PREVIEW_SCALE); // ~794 px
export const PAGE_H = Math.round(A4_H_PX * PREVIEW_SCALE); // ~1123 px

interface GridGeneratorProps {
  /** The 300 DPI canvas — used for PDF / PNG export */
  printCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  /** Optional preview canvas for display — smaller, same content */
  previewCanvasRef?: React.RefObject<HTMLCanvasElement | null>;
  /** Current active panel to trigger rendering when switching to grid */
  activePanel: "editor" | "grid";
}

export function GridGenerator({
  printCanvasRef,
  previewCanvasRef,
  activePanel,
}: GridGeneratorProps) {
  const {
    finalImageUrl,
    processedImageUrl,
    originalImageUrl,
    gridConfig,
    standard,
    bgColor,
  } = useEditorStore();

  const imgRef = useRef<HTMLImageElement | null>(null);
  const activeUrl = finalImageUrl || processedImageUrl || originalImageUrl;

  //  Load image
  useEffect(() => {
    if (!activeUrl) return;
    let cancelled = false;

    loadImage(activeUrl)
      .then((img) => {
        if (cancelled) return;
        imgRef.current = img;
        renderAll();
      })
      .catch((err) => {
        if (!cancelled)
          console.error("[GridGenerator] Image load failed:", err);
      });

    return () => {
      cancelled = true;
    };
  }, [activeUrl]);

  //  Re-render when config changes
  useEffect(() => {
    if (imgRef.current) renderAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    gridConfig.count,
    gridConfig.spacing,
    gridConfig.margin,
    gridConfig.includeCutMarks,
    gridConfig.includeBorder,
    bgColor,
    standard.widthMm,
    standard.heightMm,
    standard.label,
    standard.dpi,
    activePanel,
  ]);

  const renderAll = useCallback(() => {
    const img = imgRef.current;
    if (!img) return;

    // 1. Draw onto the high-resolution print canvas
    const printCanvas = printCanvasRef.current;
    if (printCanvas) {
      drawGridOnCanvas(printCanvas, img, {
        count: gridConfig.count,
        standard,
        bgColor,
        spacingMm: gridConfig.spacing,
        marginMm: gridConfig.margin,
        includeCutMarks: gridConfig.includeCutMarks,
        includeBorder: gridConfig.includeBorder,
      });
    }

    // 2. Scale down to the display preview canvas
    const previewCanvas = previewCanvasRef?.current;
    if (previewCanvas && printCanvas) {
      previewCanvas.width = PAGE_W;
      previewCanvas.height = PAGE_H;
      const ctx = previewCanvas.getContext("2d")!;
      ctx.clearRect(0, 0, PAGE_W, PAGE_H);

      // Draw the high-res canvas scaled down — the browser handles downsampling
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(printCanvas, 0, 0, PAGE_W, PAGE_H);
    }
  }, [printCanvasRef, previewCanvasRef, gridConfig, standard, bgColor]);

  return null;
}
