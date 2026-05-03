/**
 * CanvasEditor — Production passport photo canvas editor
 *
 * Features:
 * - Interactive 8-handle crop box, aspect-ratio locked to passport standard
 * - Dark overlay outside crop region
 * - Rule-of-thirds grid inside crop
 * - Draggable image (move tool)
 * - Mouse-wheel zoom, centred on cursor
 * - Live brightness/contrast via Konva filters
 * - Apply crop → renders 300 DPI output
 */

import React, {
  useEffect,
  useRef,
  useCallback,
  useState,
  useMemo,
} from "react";
import {
  Stage,
  Layer,
  Image as KonvaImage,
  Rect,
  Line,
  Circle,
  Text,
} from "react-konva";
import Konva from "konva";
import { useEditorStore } from "@/store/editorStore";

// Canvas display dimensions
const CANVAS_W = 560;
const CANVAS_H = 680;
const HANDLE_SZ = 7; // half-size of handle square
const MIN_CROP = 60; // minimum crop box size in canvas px

type HandleId = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
const ALL_HANDLES: HandleId[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

const HANDLE_CURSOR: Record<HandleId, string> = {
  nw: "nw-resize",
  n: "n-resize",
  ne: "ne-resize",
  e: "e-resize",
  se: "se-resize",
  s: "s-resize",
  sw: "sw-resize",
  w: "w-resize",
};

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface CanvasEditorProps {
  onCropApplied?: (dataUrl: string) => Promise<void>;
  onCropPreview?: (dataUrl: string) => void;
}

export function CanvasEditor({
  onCropApplied,
  onCropPreview,
}: CanvasEditorProps) {
  const stageRef = useRef<Konva.Stage>(null);
  const imgNodeRef = useRef<Konva.Image>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null);
  const [cropBox, setCropBox] = useState<Box | null>(null);
  const [activeHandle, setActiveHandle] = useState<HandleId | null>(null);
  const [isDraggingImage, setIsDraggingImage] = useState(false);
  const [isDraggingCrop, setIsDraggingCrop] = useState(false);

  // Interaction tracking (not state — no re-render needed)
  const ptrRef = useRef<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{
    kind: "image" | "crop" | "handle" | "newCrop";
    handle?: HandleId;
    box0?: Box; // crop box at drag start
    start?: { x: number; y: number };
    offX0?: number; // transform.offsetX at start
    offY0?: number;
  } | null>(null);

  const store = useEditorStore();
  const {
    finalImageUrl,
    processedImageUrl,
    originalImageUrl,
    transform,
    adjustments,
    bgColor,
    activeTool,
    faceDetection,
    cropRegion,
    showGuides,
    showFaceBox,
    standard,
    setTransform,
    setCropRegion,
    setFinalImage,
    setActiveTool,
  } = store;

  const activeUrl = finalImageUrl || processedImageUrl || originalImageUrl;
  const aspect = standard.widthMm / standard.heightMm; // e.g. 35/45
  const cropVisible = activeTool === "crop" && cropBox !== null;

  //  Load image ─
  useEffect(() => {
    if (!activeUrl) {
      queueMicrotask(() => {
        setLoadedImg(null);
        setCropBox(null);
      });
      return;
    }
    const img = new window.Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      setLoadedImg(img);
    };
    img.src = activeUrl;
  }, [activeUrl]);

  // Cache filters when image loads
  useEffect(() => {
    if (loadedImg && imgNodeRef.current) {
      imgNodeRef.current.cache();
      imgNodeRef.current.getLayer()?.batchDraw();
    }
  }, [loadedImg]);

  //  Image layout in canvas ─
  const imgLayout = useMemo(() => {
    if (!loadedImg) return null;
    const baseS = Math.min(
      (CANVAS_W * 0.9) / loadedImg.naturalWidth,
      (CANVAS_H * 0.9) / loadedImg.naturalHeight,
    );
    const s = baseS * transform.scale;
    const w = loadedImg.naturalWidth * s;
    const h = loadedImg.naturalHeight * s;
    const x = (CANVAS_W - w) / 2 + transform.offsetX;
    const y = (CANVAS_H - h) / 2 + transform.offsetY;
    return { x, y, w, h, s };
  }, [loadedImg, transform.scale, transform.offsetX, transform.offsetY]);

  //  Box helpers
  const clamp = useCallback(
    (box: Box): Box => {
      const w = Math.max(MIN_CROP, Math.min(box.w, CANVAS_W));
      const h = Math.max(MIN_CROP / aspect, Math.min(box.h, CANVAS_H));
      const x = Math.max(0, Math.min(box.x, CANVAS_W - w));
      const y = Math.max(0, Math.min(box.y, CANVAS_H - h));
      return { x, y, w, h };
    },
    [aspect],
  );

  const handleCoords = useCallback(
    (box: Box): Record<HandleId, { x: number; y: number }> => {
      const { x, y, w, h } = box;
      return {
        nw: { x, y },
        n: { x: x + w / 2, y },
        ne: { x: x + w, y },
        e: { x: x + w, y: y + h / 2 },
        se: { x: x + w, y: y + h },
        s: { x: x + w / 2, y: y + h },
        sw: { x, y: y + h },
        w: { x, y: y + h / 2 },
      };
    },
    [],
  );

  const hitHandle = useCallback(
    (pos: { x: number; y: number }, box: Box): HandleId | null => {
      const coords = handleCoords(box);
      for (const id of ALL_HANDLES) {
        const c = coords[id];
        if (
          Math.abs(pos.x - c.x) <= HANDLE_SZ + 5 &&
          Math.abs(pos.y - c.y) <= HANDLE_SZ + 5
        )
          return id;
      }
      return null;
    },
    [handleCoords],
  );

  const hitBox = useCallback(
    (pos: { x: number; y: number }, box: Box): boolean => {
      return (
        pos.x >= box.x &&
        pos.x <= box.x + box.w &&
        pos.y >= box.y &&
        pos.y <= box.y + box.h
      );
    },
    [],
  );

  const createBoxFromDrag = useCallback(
    (start: { x: number; y: number }, pos: { x: number; y: number }): Box => {
      const dx = pos.x - start.x;
      const dy = pos.y - start.y;
      const directionX = dx >= 0 ? 1 : -1;
      const directionY = dy >= 0 ? 1 : -1;

      let w = Math.max(MIN_CROP, Math.abs(dx));
      let h = Math.max(MIN_CROP / aspect, Math.abs(dy));

      if (Math.abs(dx) > Math.abs(dy) * aspect) {
        h = Math.max(MIN_CROP / aspect, w / aspect);
      } else {
        w = Math.max(MIN_CROP, h * aspect);
      }

      const x = directionX > 0 ? start.x : start.x - w;
      const y = directionY > 0 ? start.y : start.y - h;
      return clamp({ x, y, w, h });
    },
    [aspect, clamp],
  );

  const resizeBox = useCallback(
    (id: HandleId, dx: number, dy: number, box0: Box): Box => {
      let { x, y, w, h } = box0;

      switch (id) {
        case "se": {
          const nw = Math.max(MIN_CROP, w + dx);
          h = nw / aspect;
          w = nw;
          break;
        }
        case "sw": {
          const nw = Math.max(MIN_CROP, w - dx);
          h = nw / aspect;
          x = box0.x + box0.w - nw;
          w = nw;
          break;
        }
        case "ne": {
          const nw = Math.max(MIN_CROP, w + dx);
          h = nw / aspect;
          w = nw;
          y = box0.y + box0.h - h;
          break;
        }
        case "nw": {
          const nw = Math.max(MIN_CROP, w - dx);
          h = nw / aspect;
          x = box0.x + box0.w - nw;
          y = box0.y + box0.h - h;
          w = nw;
          break;
        }
        case "e": {
          const nw = Math.max(MIN_CROP, w + dx);
          h = nw / aspect;
          y = box0.y + (box0.h - h) / 2;
          w = nw;
          break;
        }
        case "w": {
          const nw = Math.max(MIN_CROP, w - dx);
          h = nw / aspect;
          x = box0.x + box0.w - nw;
          y = box0.y + (box0.h - h) / 2;
          w = nw;
          break;
        }
        case "s": {
          const nh = Math.max(MIN_CROP / aspect, h + dy);
          w = nh * aspect;
          x = box0.x + (box0.w - w) / 2;
          h = nh;
          break;
        }
        case "n": {
          const nh = Math.max(MIN_CROP / aspect, h - dy);
          w = nh * aspect;
          x = box0.x + (box0.w - w) / 2;
          y = box0.y + box0.h - nh;
          h = nh;
          break;
        }
      }

      return clamp({ x, y, w, h });
    },
    [aspect, clamp],
  );

  //  Init cropBox from auto-detected cropRegion ─
  useEffect(() => {
    if (!imgLayout) return;
    if (!cropRegion) {
      queueMicrotask(() => setCropBox(null));
      return;
    }
    const { x: ox, y: oy, s } = imgLayout;
    const box: Box = {
      x: ox + cropRegion.x * s,
      y: oy + cropRegion.y * s,
      w: cropRegion.width * s,
      h: cropRegion.height * s,
    };
    queueMicrotask(() => setCropBox(clamp(box)));
  }, [cropRegion, imgLayout, clamp]);

  //  Sync cropBox → store when it changes
  const syncCropRegion = useCallback(
    (box: Box) => {
      if (!imgLayout) return;
      const { x: ox, y: oy, s } = imgLayout;
      setCropRegion({
        x: (box.x - ox) / s,
        y: (box.y - oy) / s,
        width: box.w / s,
        height: box.h / s,
        scaleX: 1,
        scaleY: 1,
        rotation: 0,
      });
    },
    [imgLayout, setCropRegion],
  );

  //  Pointer events ─
  const getPos = useCallback(
    (e: React.MouseEvent | React.TouchEvent | MouseEvent | TouchEvent) => {
      const rect = wrapRef.current!.getBoundingClientRect();
      const src =
        "touches" in e
          ? ((e as TouchEvent).touches[0] ??
            (e as TouchEvent).changedTouches[0])
          : (e as MouseEvent);
      return { x: src.clientX - rect.left, y: src.clientY - rect.top };
    },
    [],
  );

  const onDown = useCallback(
    (e: React.MouseEvent | React.TouchEvent | MouseEvent | TouchEvent) => {
      e.preventDefault();
      const pos = getPos(e);
      ptrRef.current = pos;

      if (activeTool === "crop") {
        if (cropBox) {
          const h = hitHandle(pos, cropBox);
          if (h) {
            dragRef.current = {
              kind: "handle",
              handle: h,
              box0: { ...cropBox },
            };
            setActiveHandle(h);
            return;
          }
          if (hitBox(pos, cropBox)) {
            dragRef.current = { kind: "crop", box0: { ...cropBox } };
            setIsDraggingCrop(true);
            return;
          }
        }

        dragRef.current = { kind: "newCrop", start: pos };
        setCropBox(
          clamp({ x: pos.x, y: pos.y, w: MIN_CROP, h: MIN_CROP / aspect }),
        );
        setIsDraggingCrop(true);
        return;
      }

      if (activeTool === "move") {
        dragRef.current = {
          kind: "image",
          offX0: transform.offsetX,
          offY0: transform.offsetY,
        };
        setIsDraggingImage(true);
      }
    },
    [
      cropBox,
      activeTool,
      transform.offsetX,
      transform.offsetY,
      getPos,
      clamp,
      hitHandle,
      hitBox,
      aspect,
    ],
  );

  const onMove = useCallback(
    (e: React.MouseEvent | React.TouchEvent | MouseEvent | TouchEvent) => {
      if (!dragRef.current || !ptrRef.current) return;
      const pos = getPos(e);
      const dx = pos.x - ptrRef.current.x;
      const dy = pos.y - ptrRef.current.y;
      ptrRef.current = pos;

      const d = dragRef.current;

      if (d.kind === "handle" && d.handle && d.box0) {
        // Accumulate dx/dy against box0 — we need total offset from mousedown
        // Since we update box0 every frame it effectively accumulates:
        const newBox = resizeBox(d.handle, dx, dy, d.box0);
        d.box0 = newBox; // update reference so next delta is relative to new box
        setCropBox(newBox);
        syncCropRegion(newBox);
      } else if (d.kind === "crop" && d.box0) {
        const newBox = clamp({ ...d.box0, x: d.box0.x + dx, y: d.box0.y + dy });
        d.box0 = newBox;
        setCropBox(newBox);
        syncCropRegion(newBox);
      } else if (d.kind === "newCrop" && d.start) {
        const newBox = createBoxFromDrag(d.start, pos);
        setCropBox(newBox);
        syncCropRegion(newBox);
      } else if (d.kind === "image") {
        setTransform({
          offsetX: transform.offsetX + dx,
          offsetY: transform.offsetY + dy,
        });
      }
    },
    [
      getPos,
      syncCropRegion,
      transform.offsetX,
      transform.offsetY,
      setTransform,
      clamp,
      createBoxFromDrag,
      resizeBox,
    ],
  );

  const onUp = useCallback(() => {
    dragRef.current = null;
    ptrRef.current = null;
    setIsDraggingImage(false);
    setIsDraggingCrop(false);
    setActiveHandle(null);
  }, []);

  const onWheel = useCallback(
    (e: React.WheelEvent | WheelEvent) => {
      e.preventDefault();
      // Smoother zoom factors for better photo zooming experience
      const factor = e.deltaY < 0 ? 1.2 : 0.833; // 1.2 for zoom in, 0.833 for zoom out
      const next = Math.max(0.1, Math.min(20, transform.scale * factor));

      // Zoom centered on cursor position
      const rect = wrapRef.current!.getBoundingClientRect();
      const cursorX = e.clientX - rect.left;
      const cursorY = e.clientY - rect.top;

      // Calculate zoom ratio
      const r = next / transform.scale;

      // Calculate current image layout inline (avoid dependency on imgLayout)
      if (loadedImg) {
        const baseS = Math.min(
          (CANVAS_W * 0.9) / loadedImg.naturalWidth,
          (CANVAS_H * 0.9) / loadedImg.naturalHeight,
        );
        const currentS = baseS * transform.scale;
        const imgW = loadedImg.naturalWidth * currentS;
        const imgH = loadedImg.naturalHeight * currentS;
        const imgX = (CANVAS_W - imgW) / 2 + transform.offsetX;
        const imgY = (CANVAS_H - imgH) / 2 + transform.offsetY;

        // Calculate cursor position relative to current image
        const relX = cursorX - imgX;
        const relY = cursorY - imgY;

        // Calculate new image dimensions
        const newW = imgW * r;
        const newH = imgH * r;

        // Calculate new image position (centered)
        const newImgX = (CANVAS_W - newW) / 2;
        const newImgY = (CANVAS_H - newH) / 2;

        // Adjust offset so cursor stays over the same relative point
        const newOffsetX = cursorX - newImgX - relX * r;
        const newOffsetY = cursorY - newImgY - relY * r;

        setTransform({
          scale: next,
          offsetX: newOffsetX,
          offsetY: newOffsetY,
        });
      } else {
        // Fallback if no image loaded
        setTransform({
          scale: next,
          offsetX: transform.offsetX,
          offsetY: transform.offsetY,
        });
      }
    },
    [transform, setTransform, loadedImg],
  );

  useEffect(() => {
    const element = wrapRef.current;
    if (!element) return;

    const wheelHandler = (event: WheelEvent) => onWheel(event);
    const touchStartHandler = (event: TouchEvent) => onDown(event);
    const touchMoveHandler = (event: TouchEvent) => onMove(event);
    const touchEndHandler = () => onUp();

    element.addEventListener("wheel", wheelHandler, { passive: false });
    element.addEventListener("touchstart", touchStartHandler, {
      passive: false,
    });
    element.addEventListener("touchmove", touchMoveHandler, { passive: false });
    element.addEventListener("touchend", touchEndHandler);
    element.addEventListener("touchcancel", touchEndHandler);

    return () => {
      element.removeEventListener("wheel", wheelHandler);
      element.removeEventListener("touchstart", touchStartHandler);
      element.removeEventListener("touchmove", touchMoveHandler);
      element.removeEventListener("touchend", touchEndHandler);
      element.removeEventListener("touchcancel", touchEndHandler);
    };
  }, [onDown, onMove, onUp, onWheel]);

  const renderCropPreview = useCallback(
    (box: Box) => {
      if (!loadedImg || !imgLayout) return;
      const { x: ox, y: oy, s } = imgLayout;
      const rotated = Math.abs(transform.rotation) > 0.05;

      let srcX: number;
      let srcY: number;
      const srcW = Math.min(box.w / s, loadedImg.naturalWidth);
      const srcH = Math.min(box.h / s, loadedImg.naturalHeight);

      if (!rotated) {
        srcX = Math.max(
          0,
          Math.min(loadedImg.naturalWidth - srcW, (box.x - ox) / s),
        );
        srcY = Math.max(
          0,
          Math.min(loadedImg.naturalHeight - srcH, (box.y - oy) / s),
        );
      } else {
        const angle = (transform.rotation * Math.PI) / 180;
        const cx = ox + imgLayout.w / 2;
        const cy = oy + imgLayout.h / 2;
        const centerX = box.x + box.w / 2;
        const centerY = box.y + box.h / 2;
        const dx = centerX - cx;
        const dy = centerY - cy;

        const srcCenterX =
          loadedImg.naturalWidth / 2 +
          (dx * Math.cos(angle) + dy * Math.sin(angle)) / s;
        const srcCenterY =
          loadedImg.naturalHeight / 2 +
          (-dx * Math.sin(angle) + dy * Math.cos(angle)) / s;

        srcX = Math.max(
          0,
          Math.min(loadedImg.naturalWidth - srcW, srcCenterX - srcW / 2),
        );
        srcY = Math.max(
          0,
          Math.min(loadedImg.naturalHeight - srcH, srcCenterY - srcH / 2),
        );
      }

      const outW = Math.round((standard.widthMm * standard.dpi) / 25.4);
      const outH = Math.round((standard.heightMm * standard.dpi) / 25.4);
      const canvas = document.createElement("canvas");
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext("2d")!;

      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, outW, outH);

      if (rotated) {
        ctx.save();
        ctx.translate(outW / 2, outH / 2);
        ctx.rotate((-transform.rotation * Math.PI) / 180);
        ctx.translate(-outW / 2, -outH / 2);
      }

      ctx.drawImage(loadedImg, srcX, srcY, srcW, srcH, 0, 0, outW, outH);
      if (rotated) ctx.restore();
      onCropPreview?.(canvas.toDataURL("image/jpeg", 0.75));
    },
    [
      loadedImg,
      imgLayout,
      bgColor,
      transform.rotation,
      standard,
      onCropPreview,
    ],
  );

  useEffect(() => {
    if (!onCropPreview) return;
    if (!cropBox || activeTool !== "crop") {
      onCropPreview("");
      return;
    }

    const id = requestAnimationFrame(() => renderCropPreview(cropBox));
    return () => cancelAnimationFrame(id);
  }, [cropBox, activeTool, onCropPreview, renderCropPreview]);

  //  Cursor
  const cursor = activeHandle
    ? HANDLE_CURSOR[activeHandle]
    : isDraggingCrop
      ? "grabbing"
      : isDraggingImage
        ? "grabbing"
        : activeTool === "crop"
          ? "crosshair"
          : activeTool === "move"
            ? "grab"
            : "default";

  //  Face overlay data
  const faceOverlay = useMemo(() => {
    if (!showFaceBox || !faceDetection?.boundingBox || !imgLayout) return null;
    const { x: ox, y: oy, s } = imgLayout;
    const bb = faceDetection.boundingBox;
    return {
      box: {
        x: ox + bb.x * s,
        y: oy + bb.y * s,
        w: bb.width * s,
        h: bb.height * s,
      },
      lm: faceDetection.landmarks
        ? (() => {
            const lm = faceDetection.landmarks!;
            const mp = (p: { x: number; y: number }) => ({
              x: ox + p.x * s,
              y: oy + p.y * s,
            });
            return {
              le: mp(lm.leftEye),
              re: mp(lm.rightEye),
              nose: mp(lm.nose),
              chin: mp(lm.chin),
              eyeY: oy + lm.eyeLineY * s,
              eyeX1: ox,
              eyeX2: ox + (imgLayout?.w ?? 0),
            };
          })()
        : null,
    };
  }, [showFaceBox, faceDetection, imgLayout]);

  //  Apply crop → 300 DPI output
  const applyManualCrop = useCallback(async () => {
    if (!loadedImg || !cropBox || !imgLayout) return;
    const { x: ox, y: oy, s } = imgLayout;
    const rotated = Math.abs(transform.rotation) > 0.05;

    let srcX: number;
    let srcY: number;
    const srcW = Math.min(cropBox.w / s, loadedImg.naturalWidth);
    const srcH = Math.min(cropBox.h / s, loadedImg.naturalHeight);

    if (!rotated) {
      srcX = Math.max(
        0,
        Math.min(loadedImg.naturalWidth - srcW, (cropBox.x - ox) / s),
      );
      srcY = Math.max(
        0,
        Math.min(loadedImg.naturalHeight - srcH, (cropBox.y - oy) / s),
      );
    } else {
      const angle = (transform.rotation * Math.PI) / 180;
      const cx = ox + imgLayout.w / 2;
      const cy = oy + imgLayout.h / 2;
      const centerX = cropBox.x + cropBox.w / 2;
      const centerY = cropBox.y + cropBox.h / 2;
      const dx = centerX - cx;
      const dy = centerY - cy;

      const srcCenterX =
        loadedImg.naturalWidth / 2 +
        (dx * Math.cos(angle) + dy * Math.sin(angle)) / s;
      const srcCenterY =
        loadedImg.naturalHeight / 2 +
        (-dx * Math.sin(angle) + dy * Math.cos(angle)) / s;

      srcX = Math.max(
        0,
        Math.min(loadedImg.naturalWidth - srcW, srcCenterX - srcW / 2),
      );
      srcY = Math.max(
        0,
        Math.min(loadedImg.naturalHeight - srcH, srcCenterY - srcH / 2),
      );
    }

    const outW = Math.round((standard.widthMm * standard.dpi) / 25.4);
    const outH = Math.round((standard.heightMm * standard.dpi) / 25.4);

    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d")!;

    // Background
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, outW, outH);

    // Rotation (if user rotated)
    if (rotated) {
      ctx.save();
      ctx.translate(outW / 2, outH / 2);
      ctx.rotate((-transform.rotation * Math.PI) / 180);
      ctx.translate(-outW / 2, -outH / 2);
    }

    ctx.drawImage(loadedImg, srcX, srcY, srcW, srcH, 0, 0, outW, outH);

    if (rotated) ctx.restore();

    // Pixel adjustments
    if (
      adjustments.brightness !== 0 ||
      adjustments.contrast !== 0 ||
      adjustments.saturation !== 0
    ) {
      const id = ctx.getImageData(0, 0, outW, outH);
      const px = id.data;
      const b = adjustments.brightness * 2.55;
      const c = (100 + adjustments.contrast) / 100;
      const sat = (100 + adjustments.saturation) / 100;
      for (let i = 0; i < px.length; i += 4) {
        let r = px[i] + b,
          g = px[i + 1] + b,
          bl = px[i + 2] + b;
        r = (r - 128) * c + 128;
        g = (g - 128) * c + 128;
        bl = (bl - 128) * c + 128;
        if (sat !== 1) {
          const gr = 0.299 * r + 0.587 * g + 0.114 * bl;
          r = gr + (r - gr) * sat;
          g = gr + (g - gr) * sat;
          bl = gr + (bl - gr) * sat;
        }
        px[i] = Math.max(0, Math.min(255, r));
        px[i + 1] = Math.max(0, Math.min(255, g));
        px[i + 2] = Math.max(0, Math.min(255, bl));
      }
      ctx.putImageData(id, 0, 0);
    }

    const dataUrl = canvas.toDataURL("image/jpeg", 0.95);
    setFinalImage(dataUrl);
    await onCropApplied?.(dataUrl);
    setCropBox(null);
    setActiveTool("move");
  }, [
    loadedImg,
    cropBox,
    imgLayout,
    standard,
    bgColor,
    transform.rotation,
    adjustments,
    setFinalImage,
    onCropApplied,
  ]);

  //  Update Konva filters live
  useEffect(() => {
    const node = imgNodeRef.current;
    if (!node) return;
    node.brightness(adjustments.brightness / 100);
    node.contrast(adjustments.contrast / 100);
    node.getLayer()?.batchDraw();
  }, [adjustments.brightness, adjustments.contrast]);

  //  Handles coords for render
  const handles = cropBox ? handleCoords(cropBox) : null;

  //  Render ─
  return (
    <div
      style={{
        position: "relative",
        display: "inline-block",
        userSelect: "none",
      }}
    >
      <div
        ref={wrapRef}
        onMouseDown={onDown}
        onMouseMove={onMove}
        onMouseUp={onUp}
        onMouseLeave={onUp}
        style={{ cursor, touchAction: "none", display: "block" }}
      >
        <Stage ref={stageRef} width={CANVAS_W} height={CANVAS_H}>
          <Layer>
            {/* Background */}
            <Rect
              x={0}
              y={0}
              width={CANVAS_W}
              height={CANVAS_H}
              fill={bgColor}
              listening={false}
            />

            {/* Photo */}
            {loadedImg && imgLayout && (
              <KonvaImage
                ref={imgNodeRef}
                image={loadedImg}
                x={imgLayout.x + imgLayout.w / 2}
                y={imgLayout.y + imgLayout.h / 2}
                width={imgLayout.w}
                height={imgLayout.h}
                offsetX={imgLayout.w / 2}
                offsetY={imgLayout.h / 2}
                rotation={transform.rotation}
                listening={false}
                filters={[Konva.Filters.Brighten, Konva.Filters.Contrast]}
                brightness={adjustments.brightness / 100}
                contrast={adjustments.contrast / 100}
              />
            )}

            {/* Guides */}
            {showGuides && (
              <>
                <Line
                  points={[CANVAS_W / 2, 0, CANVAS_W / 2, CANVAS_H]}
                  stroke="rgba(200,169,110,0.28)"
                  strokeWidth={1}
                  dash={[6, 5]}
                  listening={false}
                />
                <Line
                  points={[0, CANVAS_H * 0.5, CANVAS_W, CANVAS_H * 0.5]}
                  stroke="rgba(200,169,110,0.28)"
                  strokeWidth={1}
                  dash={[6, 5]}
                  listening={false}
                />
                <Line
                  points={[0, CANVAS_H / 3, CANVAS_W, CANVAS_H / 3]}
                  stroke="rgba(200,169,110,0.1)"
                  strokeWidth={1}
                  dash={[3, 8]}
                  listening={false}
                />
                <Line
                  points={[0, (CANVAS_H * 2) / 3, CANVAS_W, (CANVAS_H * 2) / 3]}
                  stroke="rgba(200,169,110,0.1)"
                  strokeWidth={1}
                  dash={[3, 8]}
                  listening={false}
                />
              </>
            )}

            {/* Face overlay */}
            {faceOverlay && (
              <>
                <Rect
                  x={faceOverlay.box.x}
                  y={faceOverlay.box.y}
                  width={faceOverlay.box.w}
                  height={faceOverlay.box.h}
                  stroke="#22c55e"
                  strokeWidth={1.5}
                  dash={[5, 3]}
                  fill="rgba(34,197,94,0.04)"
                  listening={false}
                />
                {faceOverlay.lm && (
                  <>
                    <Circle
                      x={faceOverlay.lm.le.x}
                      y={faceOverlay.lm.le.y}
                      radius={4}
                      fill="#22c55e"
                      opacity={0.9}
                      listening={false}
                    />
                    <Circle
                      x={faceOverlay.lm.re.x}
                      y={faceOverlay.lm.re.y}
                      radius={4}
                      fill="#22c55e"
                      opacity={0.9}
                      listening={false}
                    />
                    <Circle
                      x={faceOverlay.lm.nose.x}
                      y={faceOverlay.lm.nose.y}
                      radius={3}
                      fill="#f97316"
                      opacity={0.8}
                      listening={false}
                    />
                    <Circle
                      x={faceOverlay.lm.chin.x}
                      y={faceOverlay.lm.chin.y}
                      radius={3}
                      fill="#3b82f6"
                      opacity={0.8}
                      listening={false}
                    />
                    <Line
                      points={[
                        faceOverlay.lm.eyeX1,
                        faceOverlay.lm.eyeY,
                        faceOverlay.lm.eyeX2,
                        faceOverlay.lm.eyeY,
                      ]}
                      stroke="rgba(34,197,94,0.4)"
                      strokeWidth={1}
                      dash={[4, 4]}
                      listening={false}
                    />
                  </>
                )}
              </>
            )}

            {/* Crop overlay */}
            {cropVisible && cropBox && (
              <>
                {/* Dark mask outside crop */}
                <Rect
                  x={0}
                  y={0}
                  width={CANVAS_W}
                  height={cropBox.y}
                  fill="rgba(0,0,0,0.55)"
                  listening={false}
                />
                <Rect
                  x={0}
                  y={cropBox.y}
                  width={cropBox.x}
                  height={cropBox.h}
                  fill="rgba(0,0,0,0.55)"
                  listening={false}
                />
                <Rect
                  x={cropBox.x + cropBox.w}
                  y={cropBox.y}
                  width={CANVAS_W - cropBox.x - cropBox.w}
                  height={cropBox.h}
                  fill="rgba(0,0,0,0.55)"
                  listening={false}
                />
                <Rect
                  x={0}
                  y={cropBox.y + cropBox.h}
                  width={CANVAS_W}
                  height={CANVAS_H - cropBox.y - cropBox.h}
                  fill="rgba(0,0,0,0.55)"
                  listening={false}
                />

                {/* Crop border */}
                <Rect
                  x={cropBox.x}
                  y={cropBox.y}
                  width={cropBox.w}
                  height={cropBox.h}
                  stroke="#c8a96e"
                  strokeWidth={1.5}
                  fill="transparent"
                  listening={false}
                />

                {/* Rule-of-thirds inside crop */}
                {[1 / 3, 2 / 3].map((f, i) => (
                  <React.Fragment key={i}>
                    <Line
                      points={[
                        cropBox.x,
                        cropBox.y + cropBox.h * f,
                        cropBox.x + cropBox.w,
                        cropBox.y + cropBox.h * f,
                      ]}
                      stroke="rgba(255,255,255,0.18)"
                      strokeWidth={0.8}
                      listening={false}
                    />
                    <Line
                      points={[
                        cropBox.x + cropBox.w * f,
                        cropBox.y,
                        cropBox.x + cropBox.w * f,
                        cropBox.y + cropBox.h,
                      ]}
                      stroke="rgba(255,255,255,0.18)"
                      strokeWidth={0.8}
                      listening={false}
                    />
                  </React.Fragment>
                ))}

                {/* Dimension label */}
                <Rect
                  x={cropBox.x + 2}
                  y={cropBox.y + cropBox.h + 4}
                  width={72}
                  height={15}
                  fill="rgba(0,0,0,0.65)"
                  cornerRadius={3}
                  listening={false}
                />
                <Text
                  x={cropBox.x + 6}
                  y={cropBox.y + cropBox.h + 8}
                  text={`${standard.widthMm}×${standard.heightMm}mm`}
                  fontSize={10}
                  fill="#c8a96e"
                  fontFamily="monospace"
                  listening={false}
                />

                {/* 8 handles */}
                {handles &&
                  ALL_HANDLES.map((id) => {
                    const c = handles[id];
                    return (
                      <Rect
                        key={id}
                        x={c.x - HANDLE_SZ}
                        y={c.y - HANDLE_SZ}
                        width={HANDLE_SZ * 2}
                        height={HANDLE_SZ * 2}
                        fill={activeHandle === id ? "#c8a96e" : "#ffffff"}
                        stroke="#c8a96e"
                        strokeWidth={1.5}
                        cornerRadius={1.5}
                        listening={false}
                      />
                    );
                  })}
              </>
            )}

            {/* Empty state */}
            {!loadedImg && (
              <>
                <Rect
                  x={0}
                  y={0}
                  width={CANVAS_W}
                  height={CANVAS_H}
                  // fill="#111" // background color for empty state
                  fill={bgColor}
                  listening={false}
                />
                <Text
                  x={0}
                  y={CANVAS_H / 2 - 18}
                  width={CANVAS_W}
                  align="center"
                  text="Upload a photo to begin"
                  fontSize={16}
                  fill="#555"
                  fontFamily="Helvetica Neue, sans-serif"
                  listening={false}
                />
                <Text
                  x={0}
                  y={CANVAS_H / 2 + 6}
                  width={CANVAS_W}
                  align="center"
                  text="Drag & drop · Click the upload zone"
                  fontSize={12}
                  fill="#333"
                  fontFamily="Helvetica Neue, sans-serif"
                  listening={false}
                />
              </>
            )}
          </Layer>
        </Stage>
      </div>

      {/* Crop action bar */}
      {activeTool === "crop" && cropBox && (
        <div
          style={{
            position: "absolute",
            bottom: 14,
            left: "50%",
            transform: "translateX(-50%)",
            display: "flex",
            gap: 8,
            background: "rgba(0,0,0,0.8)",
            borderRadius: 8,
            padding: "7px 14px",
            backdropFilter: "blur(8px)",
            boxShadow: "0 4px 20px rgba(0,0,0,0.4)",
          }}
        >
          <button
            onClick={applyManualCrop}
            style={{
              background: "#c8a96e",
              color: "#0f0f0f",
              border: "none",
              padding: "6px 18px",
              borderRadius: 5,
              fontSize: 12,
              fontWeight: 700,
              cursor: "pointer",
              letterSpacing: "0.04em",
            }}
          >
            ✓ Apply Crop
          </button>
          <button
            onClick={() => {
              setCropBox(null);
              setActiveTool("move");
            }}
            style={{
              background: "transparent",
              color: "#999",
              border: "1px solid #444",
              padding: "6px 14px",
              borderRadius: 5,
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            Cancel
          </button>
        </div>
      )}

      {/* Hint when crop tool active but no crop box */}
      {activeTool === "crop" && !cropBox && loadedImg && (
        <div
          style={{
            position: "absolute",
            bottom: 14,
            left: "50%",
            transform: "translateX(-50%)",
            background: "rgba(0,0,0,0.75)",
            borderRadius: 8,
            padding: "7px 16px",
            fontSize: 12,
            color: "#aaa",
            backdropFilter: "blur(6px)",
            whiteSpace: "nowrap",
          }}
        >
          Click "Auto Crop" or drag the crop box to adjust
        </div>
      )}
    </div>
  );
}
