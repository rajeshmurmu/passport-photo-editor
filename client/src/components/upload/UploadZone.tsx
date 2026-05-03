/**
 * UploadZone — Production upload component
 *
 * Fixes:
 * 1. Full store.reset() before loading new image → no stale state
 * 2. Shows local blob preview immediately (no waiting for server)
 * 3. Correctly subscribes to processingMessage from store (no stale closure)
 * 4. Validates file type and size before touching any network
 * 5. Proper cleanup of blob URLs to avoid memory leaks
 */

import { useCallback, useRef, useState, useEffect } from "react";
import { useEditorStore } from "@/store/editorStore";
import { uploadPhoto } from "@/services/api";
import { useFaceDetection } from "@/hooks/useFaceDetection";
import { usePassportCrop } from "@/hooks/usePassportCrop";
import { AxiosError } from "axios";

const ACCEPTED_TYPES = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
const MAX_SIZE_MB = 25;

interface UploadZoneProps {
  onUploadComplete?: () => void;
}

export function UploadZone({ onUploadComplete }: UploadZoneProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const blobUrlRef = useRef<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  // Subscribe individually so we don't re-render on unrelated store changes
  const processingStage = useEditorStore((s) => s.processingStage);
  const processingProgress = useEditorStore((s) => s.processingProgress);
  const processingMessage = useEditorStore((s) => s.processingMessage);

  const { detectFace } = useFaceDetection();
  const { computeCrop } = usePassportCrop();

  // Cleanup blob URLs on unmount
  useEffect(() => {
    return () => {
      if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
    };
  }, []);

  const validateFile = (file: File): string | null => {
    if (!ACCEPTED_TYPES.includes(file.type.toLowerCase()))
      return "Only JPEG, PNG, and WebP images are supported.";
    if (file.size > MAX_SIZE_MB * 1024 * 1024)
      return `File too large. Maximum is ${MAX_SIZE_MB}MB.`;
    return null;
  };

  const processFile = useCallback(
    async (file: File) => {
      setLocalError(null);

      const validationErr = validateFile(file);
      if (validationErr) {
        setLocalError(validationErr);
        return;
      }

      //  Step 0: FULL STATE RESET ─
      // Critical: wipe everything before loading new image so no stale data bleeds through
      const store = useEditorStore.getState();
      store.reset();

      // Revoke previous blob URL
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }

      store.setProcessing("uploading", 5, "Preparing upload...");

      try {
        //  Step 1: Show immediate local preview via blob URL ─
        const blobUrl = URL.createObjectURL(file);
        blobUrlRef.current = blobUrl;
        store.setOriginalImage(blobUrl, "local-preview");
        store.setProcessing("uploading", 15, "Uploading...");

        //  Step 2: Upload to server
        const result = await uploadPhoto(file, (pct) => {
          useEditorStore
            .getState()
            .setProcessing(
              "uploading",
              15 + Math.round(pct * 0.35),
              "Uploading...",
            );
        });

        // Replace blob URL with server URL
        URL.revokeObjectURL(blobUrl);
        blobUrlRef.current = null;
        store.setOriginalImage(result.url, result.fileId);

        if (result.quality) {
          store.setQuality(result.quality);
          const errs = result.quality.warnings ?? [];
          store.setValidationWarnings(errs);
        }

        store.setProcessing("detecting-face", 55, "Detecting face...");

        //  Step 3: Client-side face detection ─
        const img = await loadImage(result.url);
        const faceResult = await detectFace(img);

        // Update store with face result
        const s2 = useEditorStore.getState();
        if (faceResult.detected) {
          s2.setFaceDetection(faceResult);
        }
        faceResult.warnings.forEach((w) => s2.addValidationWarning(w));

        //  Step 4: Compute passport crop ─
        if (faceResult.detected) {
          s2.setProcessing("cropping", 80, "Computing passport crop...");
          computeCrop(faceResult, img.naturalWidth, img.naturalHeight);
        }

        //  Step 5: Done
        useEditorStore.getState().setProcessing("done", 100, "✓ Photo ready");
        setTimeout(
          () => useEditorStore.getState().setProcessing("idle", 0, ""),
          2000,
        );
        onUploadComplete?.();
      } catch (err) {
        console.error("[UploadZone] Error:", err);
        if (err instanceof AxiosError) {
          const msg =
            err?.response?.data?.error ||
            err?.message ||
            "Upload failed. Try again.";
          setLocalError(msg);
          useEditorStore.getState().setProcessing("error", 0, "Upload failed");
        }
      }
    },
    [detectFace, computeCrop, onUploadComplete],
  );

  //  Drag handlers
  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };
  const onDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
  };
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) processFile(file);
  };
  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) processFile(file);
    e.target.value = ""; // allow re-selecting same file
  };

  const isUploading = ["uploading", "detecting-face", "cropping"].includes(
    processingStage,
  );

  return (
    <div className="upload-zone-wrapper">
      <div
        className={[
          "upload-zone",
          isDragOver ? "drag-over" : "",
          isUploading ? "uploading" : "",
        ].join(" ")}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        onClick={() => !isUploading && fileInputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) =>
          e.key === "Enter" && !isUploading && fileInputRef.current?.click()
        }
        aria-label="Upload passport photo — drag and drop or click"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPTED_TYPES.join(",")}
          onChange={onFileChange}
          style={{ display: "none" }}
          aria-hidden="true"
        />

        {isUploading ? (
          <div className="upload-progress">
            <div className="spinner" />
            <div className="upload-progress-text">{processingMessage}</div>
            <div className="upload-progress-bar">
              <div
                className="upload-progress-fill"
                style={{
                  width: `${processingProgress}%`,
                  transition: "width 0.3s ease",
                }}
              />
            </div>
            <div style={{ fontSize: 10, color: "var(--ink3)", marginTop: 2 }}>
              {processingProgress}%
            </div>
          </div>
        ) : (
          <>
            <div className="upload-icon">
              <svg
                width="26"
                height="26"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" />
                <polyline points="17 8 12 3 7 8" />
                <line x1="12" y1="3" x2="12" y2="15" />
              </svg>
            </div>
            <div className="upload-title">
              {isDragOver ? "Drop your photo" : "Drop or click to upload"}
            </div>
            <div className="upload-sub">
              JPG · PNG · WebP · max {MAX_SIZE_MB}MB
            </div>
            <div className="upload-tip">
              Front-facing, good lighting, plain background
            </div>
          </>
        )}
      </div>

      {localError && (
        <div className="upload-error" role="alert" aria-live="assertive">
          <svg
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
          >
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          {localError}
        </div>
      )}
    </div>
  );
}

//  Helper
function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${src}`));
    img.src = src;
  });
}
