/**
 * App.tsx — PassportStudio AI main application
 *
 * Two-canvas architecture:
 *   printCanvasRef   → 2480 × 3508 px (300 DPI) — used for PDF/PNG export
 *   previewCanvasRef → 794  × 1123 px (display)  — shown in the grid preview tab
 *
 * Export pipeline:
 *   JPEG single  → 300 DPI canvas → DPI-patched JPEG blob
 *   PDF grid     → 300 DPI canvas → PNG → jsPDF (NONE compression, 210×297 mm)
 *   PNG grid     → 300 DPI canvas → PNG blob
 *   Print        → 300 DPI canvas → PNG → print window CSS 210mm×297mm
 */

import { useRef, useCallback, useState, useEffect } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEditorStore } from "./store/editorStore";
import { UploadZone } from "@/components/upload/UploadZone";
import { CanvasEditor } from "./components/Editor/CanvasEditor";
import { GridGenerator, PAGE_W, PAGE_H } from "@/components/Grid/GridGenerator";
import { PASSPORT_STANDARDS } from "@/types";
import { processImage, uploadDataUrl } from "./services/api";
import {
  downloadPassportJPEG,
  downloadGridPDF,
  downloadGridPNG,
  printGrid,
} from "@/utils/exportUtils";

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 30_000 } },
});

function PassportStudioApp() {
  //  Canvas refs
  // printCanvasRef  : 300 DPI — exported to PDF/PNG. Never shown directly.
  // previewCanvasRef: display scale — shown in the grid preview panel.
  const printCanvasRef = useRef<HTMLCanvasElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);

  // UI state
  const [activePanel, setActivePanel] = useState<"editor" | "grid">("editor");
  const [exportLoading, setExportLoading] = useState(false);
  // Real-time crop preview — updated on every rAF while crop box moves
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);

  // Store
  const {
    originalImageUrl,
    processedImageUrl,
    finalImageUrl,
    bgColor,
    setBgColor,
    adjustments,
    setAdjustments,
    resetAdjustments,
    transform,
    setTransform,
    resetTransform,
    activeTool,
    setActiveTool,
    standard,
    standardId,
    setStandard,
    gridConfig,
    setGridConfig,
    resetGridConfig,
    quality,
    faceDetection,
    validationWarnings,
    processingStage,
    processingProgress,
    processingMessage,
    fileId,
    showGuides,
    toggleGuides,
    showFaceBox,
    toggleFaceBox,
    setFinalImage,
    setProcessedImage,
    setProcessing,
    addValidationWarning,
  } = useEditorStore();

  const activeImageUrl = finalImageUrl || processedImageUrl || originalImageUrl;
  const hasImage = !!originalImageUrl;
  const isProcessing = [
    "uploading",
    "bg-removing",
    "enhancing",
    "detecting-face",
    "cropping",
  ].includes(processingStage);

  // Clear real-time preview when a new photo is uploaded
  const prevOrigRef = useRef<string | null>(null);
  useEffect(() => {
    if (prevOrigRef.current !== originalImageUrl) {
      prevOrigRef.current = originalImageUrl;
      setPreviewDataUrl(null);
    }
  }, [originalImageUrl]);

  //  AI pipeline
  const runAIPipeline = useCallback(async () => {
    if (!fileId) return;
    try {
      setProcessing("bg-removing", 20, "Removing background...");
      const result = await processImage(fileId, {
        removeBackground: true,
        enhance: true,
        backgroundColor: bgColor,
        standardId,
      });
      if (result.bgRemovedUrl)
        useEditorStore.getState().setBgRemovedImage(result.bgRemovedUrl);
      if (result.finalUrl) setProcessedImage(result.finalUrl);
      setProcessing("done", 100, "Processing complete!");
      setTimeout(() => setProcessing("idle", 0, ""), 1800);
      (result.quality?.warnings ?? []).forEach((w: any) =>
        addValidationWarning(w),
      );
    } catch (err: any) {
      setProcessing("error", 0, "Processing failed");
      addValidationWarning({
        code: "PROCESS_ERROR",
        severity: "error",
        message:
          err?.response?.data?.error ??
          "AI processing failed — check API keys in .env",
      });
    }
  }, [
    fileId,
    bgColor,
    standardId,
    setProcessing,
    setProcessedImage,
    addValidationWarning,
  ]);

  //  Export handlers

  const handleDownloadJPEG = useCallback(async () => {
    const url = finalImageUrl || processedImageUrl || originalImageUrl;
    if (!url) return;
    setExportLoading(true);
    try {
      await downloadPassportJPEG(url, standard, bgColor, adjustments);
    } finally {
      setExportLoading(false);
    }
  }, [
    finalImageUrl,
    processedImageUrl,
    originalImageUrl,
    standard,
    bgColor,
    adjustments,
  ]);

  const handleDownloadPDF = useCallback(async () => {
    if (!printCanvasRef.current || !hasImage) return;
    setExportLoading(true);
    try {
      await downloadGridPDF(printCanvasRef.current, standard, gridConfig.count);
    } finally {
      setExportLoading(false);
    }
  }, [standard, gridConfig.count, hasImage]);

  const handleDownloadGridPNG = useCallback(async () => {
    if (!printCanvasRef.current || !hasImage) return;
    setExportLoading(true);
    try {
      await downloadGridPNG(printCanvasRef.current, standard);
    } finally {
      setExportLoading(false);
    }
  }, [standard, hasImage]);

  const handlePrint = useCallback(() => {
    if (printCanvasRef.current) printGrid(printCanvasRef.current);
  }, []);

  //  Render ─
  return (
    <div className="app">
      {/*  Header ─ */}
      <header className="app-header">
        <div className="header-logo">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
            <rect
              x="2"
              y="2"
              width="20"
              height="20"
              rx="3"
              stroke="#c8a96e"
              strokeWidth="1.5"
            />
            <circle cx="12" cy="9" r="3.5" stroke="#c8a96e" strokeWidth="1.5" />
            <path
              d="M5 20c0-3.5 3.1-6 7-6s7 2.5 7 6"
              stroke="#c8a96e"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
          <span className="header-logo-text">Passport Photo Studio</span>
          {/* <span className="header-logo-badge">AI</span> */}
        </div>

        <div className="header-tabs">
          <button
            className={`header-tab ${activePanel === "editor" ? "active" : ""}`}
            onClick={() => setActivePanel("editor")}
          >
            Editor
          </button>
          <button
            className={`header-tab ${activePanel === "grid" ? "active" : ""}`}
            onClick={() => setActivePanel("grid")}
            disabled={!hasImage}
          >
            Print Layout
          </button>
        </div>

        <div className="header-status-bar">
          {isProcessing && (
            <span className="header-status processing">
              {processingMessage}
            </span>
          )}
          {processingStage === "done" && (
            <span className="header-status done">✓ Ready</span>
          )}
          {exportLoading && (
            <span className="header-status processing">Exporting…</span>
          )}
        </div>
      </header>

      {/*  Body ─ */}
      <div className="app-layout">
        {/* LEFT SIDEBAR */}
        <aside className="sidebar sidebar-left">
          {/* 1. Upload */}
          <section className="sidebar-section">
            <h3 className="sidebar-section-title">1 · Upload</h3>
            <UploadZone />
            {quality && (
              <div className="quality-metrics">
                <MetricRow
                  label="Resolution"
                  value={`${quality.width}×${quality.height}`}
                  status={quality.width >= 600 ? "ok" : "warn"}
                />
                <MetricRow
                  label="Sharpness"
                  value={`${quality.blurScore}/100`}
                  status={
                    quality.blurScore >= 40
                      ? "ok"
                      : quality.blurScore >= 25
                        ? "warn"
                        : "err"
                  }
                />
                <MetricRow
                  label="Face"
                  value={
                    faceDetection?.detected
                      ? `✓ ${Math.round((faceDetection.confidence ?? 0) * 100)}%`
                      : "—"
                  }
                  status={faceDetection?.detected ? "ok" : "idle"}
                />
              </div>
            )}
          </section>

          {/* 2. Background */}
          <section className="sidebar-section">
            <h3 className="sidebar-section-title">2 · Background</h3>
            <div className="swatch-grid">
              {BG_SWATCHES.map(({ color, label }) => (
                <button
                  key={color}
                  className={`swatch ${bgColor.toLowerCase() === color.toLowerCase() ? "swatch-active" : ""}`}
                  style={{
                    background: color,
                    boxShadow:
                      color === "#FFFFFF" ? "inset 0 0 0 1px #ddd" : "none",
                  }}
                  onClick={() => setBgColor(color)}
                  title={label}
                  aria-label={label}
                />
              ))}
              <input
                type="color"
                value={bgColor}
                onChange={(e) => setBgColor(e.target.value)}
                className="swatch swatch-color-input"
                title="Custom colour"
                aria-label="Custom background colour"
              />
            </div>
          </section>

          {/* 3. Standard */}
          <section className="sidebar-section">
            <h3 className="sidebar-section-title">3 · Country Standard</h3>
            <select
              value={standardId}
              onChange={(e) => setStandard(e.target.value)}
              className="select"
            >
              {Object.entries(PASSPORT_STANDARDS).map(([id, s]) => (
                <option key={id} value={id}>
                  {s.label}
                </option>
              ))}
            </select>
            <p
              className="info-box info-box-muted"
              style={{ marginTop: 7, fontSize: 11 }}
            >
              {standard.info}
            </p>
          </section>

          {/* 4. AI Pipeline */}
          <section className="sidebar-section">
            <h3 className="sidebar-section-title">4 · AI Processing</h3>
            <button
              className="btn btn-primary btn-full"
              onClick={runAIPipeline}
              disabled={!hasImage || isProcessing}
            >
              {isProcessing ? (
                <>
                  <span className="btn-spinner" />
                  {processingMessage}
                </>
              ) : (
                <>
                  <span>⚡</span>Run AI Pipeline
                </>
              )}
            </button>
            {isProcessing && (
              <div className="progress-bar-wrap" style={{ marginTop: 8 }}>
                <div
                  className="progress-bar"
                  style={{ width: `${processingProgress}%` }}
                />
              </div>
            )}
            <div className="pipeline-steps" style={{ marginTop: 10 }}>
              <PipelineStep
                label="Background removal"
                done={!!processedImageUrl}
                active={processingStage === "bg-removing"}
              />
              <PipelineStep
                label="Auto-enhance"
                done={!!processedImageUrl}
                active={processingStage === "enhancing"}
              />
              <PipelineStep
                label="Face alignment"
                done={!!faceDetection?.detected}
                active={processingStage === "detecting-face"}
              />
              <PipelineStep
                label="Passport crop"
                done={!!finalImageUrl}
                active={processingStage === "cropping"}
              />
            </div>
          </section>
        </aside>

        {/*  MAIN CANVAS AREA ─ */}
        <main className="main-canvas">
          {activePanel === "editor" && (
            <>
              {/* Toolbar */}
              <div className="canvas-toolbar">
                <div className="tool-group">
                  {TOOLS.map(({ id, label, icon }) => (
                    <button
                      key={id}
                      className={`tool-btn ${activeTool === id ? "tool-btn-active" : ""}`}
                      onClick={() => setActiveTool(id as any)}
                      title={label}
                      aria-label={label}
                      aria-pressed={activeTool === id}
                    >
                      {icon}
                    </button>
                  ))}
                </div>

                <div className="toolbar-sep" />

                <div className="tool-group">
                  <button
                    className="tool-btn"
                    onClick={() =>
                      setTransform({
                        scale: Math.min(14, transform.scale * 1.15),
                      })
                    }
                    title="Zoom in"
                  >
                    <ZoomInIcon />
                  </button>
                  <button
                    className="tool-btn"
                    onClick={() =>
                      setTransform({
                        scale: Math.max(0.15, transform.scale * 0.87),
                      })
                    }
                    title="Zoom out"
                  >
                    <ZoomOutIcon />
                  </button>
                  <button
                    className="tool-btn"
                    onClick={resetTransform}
                    title="Reset view"
                  >
                    <ResetIcon />
                  </button>
                </div>

                <div className="toolbar-sep" />

                <button
                  className={`tool-btn ${showGuides ? "tool-btn-active" : ""}`}
                  onClick={toggleGuides}
                  title="Toggle guides"
                  aria-pressed={showGuides}
                >
                  <GuideIcon />
                </button>
                <button
                  className={`tool-btn ${showFaceBox ? "tool-btn-active" : ""}`}
                  onClick={toggleFaceBox}
                  title="Toggle face detection overlay"
                  aria-pressed={showFaceBox}
                >
                  <FaceIcon />
                </button>

                <span className="toolbar-info">
                  {activeImageUrl
                    ? `${Math.round(transform.scale * 100)}% · ${standard.label}${activeTool === "crop" ? " · Drag handles to adjust" : ""}`
                    : "Upload a photo to begin"}
                </span>
              </div>

              {/* Canvas */}
              <div className="canvas-viewport">
                <CanvasEditor
                  onCropPreview={setPreviewDataUrl}
                  onCropApplied={async (url) => {
                    setFinalImage(url);
                    setPreviewDataUrl(url);
                    try {
                      const result = await uploadDataUrl(url);
                      useEditorStore
                        .getState()
                        .setOriginalImage(result.url, result.fileId);
                    } catch (err) {
                      console.error("Failed to upload cropped image", err);
                    }
                  }}
                />
              </div>
            </>
          )}

          {activePanel === "grid" && (
            <>
              <div className="canvas-toolbar">
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: 600,
                    color: "var(--ink2)",
                  }}
                >
                  A4 Print Layout — {gridConfig.count} photos ·{" "}
                  {standard.widthMm}x{standard.heightMm}mm · 300 DPI
                </span>
                <div style={{ marginLeft: "auto", display: "flex", gap: 6 }}>
                  <button
                    className="btn btn-sm btn-outline"
                    onClick={handleDownloadGridPNG}
                    disabled={!hasImage || exportLoading}
                  >
                    PNG
                  </button>
                  <button
                    className="btn btn-sm btn-accent"
                    onClick={handleDownloadPDF}
                    disabled={!hasImage || exportLoading}
                  >
                    {exportLoading ? "Exporting…" : "↓ PDF"}
                  </button>
                  <button
                    className="btn btn-sm btn-outline"
                    onClick={handlePrint}
                    disabled={!hasImage}
                  >
                    🖨 Print
                  </button>
                </div>
              </div>

              <div className="canvas-viewport" style={{ background: "#333" }}>
                <div
                  style={{
                    background: "#fff",
                    boxShadow: "0 8px 48px rgba(0,0,0,0.4)",
                    display: "inline-block",
                  }}
                >
                  {/* Preview canvas — display scale */}
                  <canvas
                    ref={previewCanvasRef}
                    width={PAGE_W}
                    height={PAGE_H}
                    style={{
                      display: "block",
                      maxWidth: "100%",
                      maxHeight: "calc(100vh - 130px)",
                    }}
                  />
                </div>
              </div>
            </>
          )}
        </main>

        {/* RIGHT SIDEBAR */}
        <aside className="sidebar sidebar-right">
          {/* Preview */}
          <section className="sidebar-section">
            <h3 className="sidebar-section-title">Preview</h3>
            <div
              className="passport-preview-frame"
              style={{ background: bgColor, position: "relative" }}
            >
              {/* Real-time crop preview — updated on every rAF */}
              {previewDataUrl ? (
                <img
                  key={previewDataUrl}
                  src={previewDataUrl}
                  alt="Live crop preview"
                  style={{
                    width: "100%",
                    height: "100%",
                    objectFit: "cover",
                    display: "block",
                  }}
                />
              ) : activeImageUrl ? (
                <img
                  src={activeImageUrl}
                  alt="Passport preview"
                  style={{
                    width: "100%",
                    height: "100%",
                    objectFit: "cover",
                    display: "block",
                  }}
                />
              ) : (
                <div className="preview-empty">
                  <PhotoIcon />
                  <span>No photo yet</span>
                </div>
              )}
              {/* Live indicator — shown while crop tool is active */}
              {previewDataUrl && activeTool === "crop" && (
                <div
                  style={{
                    position: "absolute",
                    top: 5,
                    right: 5,
                    background: "rgba(34,197,94,0.9)",
                    color: "#fff",
                    fontSize: 9,
                    fontWeight: 700,
                    padding: "2px 6px",
                    borderRadius: 3,
                    letterSpacing: "0.08em",
                    textTransform: "uppercase",
                  }}
                >
                  Live
                </div>
              )}
            </div>
            <div className="preview-badges" style={{ marginTop: 7 }}>
              <span className="badge">
                {standard.widthMm}×{standard.heightMm} mm
              </span>
              <span className="badge">300 DPI</span>
              <span className="badge">
                {Math.round((standard.widthMm * 300) / 25.4)}×
                {Math.round((standard.heightMm * 300) / 25.4)} px
              </span>
            </div>
          </section>

          {/* Adjustments */}
          <section className="sidebar-section">
            <h3 className="sidebar-section-title">Adjustments</h3>
            <SliderRow
              label="Brightness"
              value={adjustments.brightness}
              min={-100}
              max={100}
              onChange={(v) => setAdjustments({ brightness: v })}
            />
            <SliderRow
              label="Contrast"
              value={adjustments.contrast}
              min={-100}
              max={100}
              onChange={(v) => setAdjustments({ contrast: v })}
            />
            <SliderRow
              label="Saturation"
              value={adjustments.saturation}
              min={-100}
              max={100}
              onChange={(v) => setAdjustments({ saturation: v })}
            />
            <SliderRow
              label="Sharpness"
              value={adjustments.sharpness}
              min={0}
              max={100}
              onChange={(v) => setAdjustments({ sharpness: v })}
            />
            <SliderRow
              label="Rotation"
              value={transform.rotation}
              min={-15}
              max={15}
              step={0.5}
              unit="°"
              onChange={(v) => setTransform({ rotation: v })}
            />
            <button
              className="btn btn-outline btn-sm"
              style={{ marginTop: 6 }}
              onClick={() => {
                resetAdjustments();
                resetTransform();
              }}
            >
              Reset all
            </button>
          </section>

          {/* Grid layout */}
          <section className="sidebar-section">
            <h3 className="sidebar-section-title">Print Layout</h3>
            <div className="grid-count-picker">
              {GRID_COUNTS.map((n) => (
                <button
                  key={n}
                  className={`grid-count-btn ${gridConfig.count === n ? "grid-count-btn-active" : ""}`}
                  onClick={() => setGridConfig({ count: n as any })}
                  aria-pressed={gridConfig.count === n}
                >
                  <span className="grid-count-num">
                    {n == 42 ? "Full Page" : n}
                  </span>
                  <span className="grid-count-lbl">photos</span>
                </button>
              ))}
            </div>
            <div
              style={{
                marginTop: 10,
                display: "flex",
                flexDirection: "column",
                gap: 8,
              }}
            >
              <SliderRow
                label="Spacing"
                value={gridConfig.spacing}
                min={0}
                max={20}
                step={1}
                unit="mm"
                onChange={(v) => setGridConfig({ spacing: v })}
              />
              <SliderRow
                label="Margin"
                value={gridConfig.margin}
                min={0}
                max={50}
                step={1}
                unit="mm"
                onChange={(v) => setGridConfig({ margin: v })}
              />
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={gridConfig.includeCutMarks}
                  onChange={(e) =>
                    setGridConfig({ includeCutMarks: e.target.checked })
                  }
                />
                Cut marks
              </label>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={gridConfig.includeBorder}
                  onChange={(e) =>
                    setGridConfig({ includeBorder: e.target.checked })
                  }
                />
                Add border
              </label>
            </div>
            <button
              className="btn btn-outline btn-full"
              style={{ marginTop: 10 }}
              onClick={resetGridConfig}
              disabled={!hasImage}
            >
              Reset Print Layout
            </button>
            <button
              className="btn btn-primary btn-full"
              style={{ marginTop: 10 }}
              onClick={() => setActivePanel("grid")}
              disabled={!hasImage}
            >
              View Print Layout →
            </button>
          </section>

          {/* Export */}
          <section className="sidebar-section">
            <h3 className="sidebar-section-title">Export</h3>
            <div className="export-grid">
              <button
                className="export-card"
                onClick={handleDownloadJPEG}
                disabled={!hasImage || exportLoading}
                title="Single photo JPEG — 300 DPI with correct metadata"
              >
                <span className="export-icon">🖼</span>
                <span className="export-label">JPEG</span>
                <span className="export-sub">Single · 300 DPI</span>
              </button>
              <button
                className="export-card"
                onClick={handleDownloadPDF}
                disabled={!hasImage || exportLoading}
                title="A4 PDF print sheet — 300 DPI, press-ready"
              >
                <span className="export-icon">📄</span>
                <span className="export-label">PDF</span>
                <span className="export-sub">A4 · 300 DPI</span>
              </button>
            </div>
            <button
              className="btn btn-outline btn-full btn-sm"
              style={{ marginTop: 8 }}
              onClick={handlePrint}
              disabled={!hasImage}
            >
              🖨 Print directly
            </button>
          </section>

          {/* Validation */}
          <section className="sidebar-section">
            <h3 className="sidebar-section-title">Validation</h3>
            {validationWarnings.length === 0 && !hasImage && (
              <p style={{ fontSize: 11, color: "var(--ink3)" }}>
                Upload a photo to validate.
              </p>
            )}
            {validationWarnings.length === 0 && hasImage && (
              <div className="status-row status-ok">
                <span className="status-dot dot-ok" />
                <span style={{ fontSize: 11 }}>All checks passed</span>
              </div>
            )}
            {validationWarnings.map((w, i) => (
              <div key={i} className={`alert alert-${w.severity}`} role="alert">
                <span className="alert-icon">
                  {w.severity === "error"
                    ? "✕"
                    : w.severity === "warning"
                      ? "⚠"
                      : "ℹ"}
                </span>
                <span>{w.message}</span>
              </div>
            ))}
          </section>
        </aside>
      </div>

      {/* Hidden 300 DPI print canvas — never displayed, only exported */}
      <canvas
        ref={printCanvasRef}
        style={{ display: "none" }}
        aria-hidden="true"
      />

      {/* Grid component drives both canvases */}
      <GridGenerator
        printCanvasRef={printCanvasRef}
        previewCanvasRef={previewCanvasRef}
        activePanel={activePanel}
      />
    </div>
  );
}

//  Constants ─

const BG_SWATCHES = [
  { color: "#FFFFFF", label: "White" },
  { color: "#b8d4f0", label: "Light Blue" },
  { color: "#e2e0db", label: "Grey" },
  { color: "#f5f0e8", label: "Cream" },
  { color: "#cce5ff", label: "Sky Blue" },
];

const GRID_COUNTS = [6, 8, 12, 16, 18, 42];

const TOOLS = [
  { id: "move", label: "Move tool", icon: <MoveIcon /> },
  { id: "zoom", label: "Zoom tool", icon: <ZoomInIcon /> },
  { id: "rotate", label: "Rotate tool", icon: <RotateIcon /> },
  {
    id: "crop",
    label: "Crop tool — drag handles to adjust",
    icon: <CropIcon />,
  },
];

//  Sub-components

function MetricRow({
  label,
  value,
  status,
}: {
  label: string;
  value: string;
  status: "ok" | "warn" | "err" | "idle";
}) {
  return (
    <div className="metric-row">
      <span className="metric-label">{label}</span>
      <span className={`metric-value metric-${status}`}>{value}</span>
    </div>
  );
}

function PipelineStep({
  label,
  active,
  done,
}: {
  label: string;
  active: boolean;
  done: boolean;
}) {
  return (
    <div className="pipeline-step">
      <span
        className={`pipeline-dot ${done ? "dot-ok" : active ? "dot-active" : "dot-idle"}`}
      />
      <span
        className="pipeline-label"
        style={{
          color: done
            ? "var(--success)"
            : active
              ? "var(--ink)"
              : "var(--ink3)",
        }}
      >
        {label}
      </span>
    </div>
  );
}

function SliderRow({
  label,
  value,
  min,
  max,
  step = 1,
  unit = "",
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (v: number) => void;
}) {
  return (
    <div className="slider-row">
      <span className="slider-label">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="slider"
        aria-label={label}
      />
      <span className="slider-value">
        {Number.isInteger(value) ? value : value.toFixed(1)}
        {unit}
      </span>
    </div>
  );
}

//  Icon components ─

const S = {
  width: 15,
  height: 15,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

function MoveIcon() {
  return (
    <svg {...S}>
      <path d="M8 3L12 7L16 3M8 21L12 17L16 21M3 8L7 12L3 16M21 8L17 12L21 16" />
    </svg>
  );
}
function ZoomInIcon() {
  return (
    <svg {...S}>
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.35-4.35M11 8v6M8 11h6" />
    </svg>
  );
}
function ZoomOutIcon() {
  return (
    <svg {...S}>
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.35-4.35M8 11h6" />
    </svg>
  );
}
function RotateIcon() {
  return (
    <svg {...S}>
      <path d="M1 4v6h6M23 20v-6h-6" />
      <path d="M20.49 9A9 9 0 005.64 5.64L1 10m22 4l-4.64 4.36A9 9 0 013.51 15" />
    </svg>
  );
}
function CropIcon() {
  return (
    <svg {...S}>
      <path d="M6 2v14a2 2 0 002 2h14M2 6h14a2 2 0 012 2v14" />
    </svg>
  );
}
function ResetIcon() {
  return (
    <svg {...S}>
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  );
}
function GuideIcon() {
  return (
    <svg {...S}>
      <path d="M3 3h18M3 12h18M3 21h18M12 3v18" />
    </svg>
  );
}
function FaceIcon() {
  return (
    <svg {...S}>
      <circle cx="12" cy="12" r="10" />
      <circle cx="9" cy="10" r="1.2" fill="currentColor" />
      <circle cx="15" cy="10" r="1.2" fill="currentColor" />
      <path d="M9 15s1 2 3 2 3-2 3-2" />
    </svg>
  );
}
function PhotoIcon() {
  return (
    <svg {...S} width={32} height={32} strokeWidth={1}>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <circle cx="9" cy="9" r="2" />
      <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
    </svg>
  );
}

//  Root

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <PassportStudioApp />
    </QueryClientProvider>
  );
}
