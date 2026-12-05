import type {
  AspectRatio,
  FitLayoutCropRatio,
  SmartLayoutConfig,
  SmartLayoutInterval,
  SmartLayoutIntervalMode,
  SmartLayoutRegionAdjustment,
} from '../types/studio.ts';

export interface CoverCropRect {
  cropX: number;
  cropY: number;
  cropW: number;
  cropH: number;
  normX: number;
  normY: number;
  normW: number;
  normH: number;
  targetAspect: number;
}

export interface CompositionCell {
  id: 'webcam' | 'person1' | 'person2' | 'person3' | 'person4' | 'content' | 'wide';
  label: string;
  outX: number;
  outY: number;
  outW: number;
  outH: number;
  fitContain?: boolean;
  crop: CoverCropRect;
}

export interface CompositionCellSpec {
  id: CompositionCell['id'];
  label: string;
  roi: Partial<SmartLayoutRegionAdjustment>;
  keepWithinRoi: boolean;
  fitContain?: boolean;
  fixedCrop?: CoverCropRect;
}

export interface CompositionLayoutFrame {
  canvasWidth: number;
  canvasHeight: number;
  layoutMode: SmartLayoutIntervalMode;
  topHeight: number;
  bottomHeight: number;
  cells: CompositionCell[];
}

export interface CompositionLayoutWithSpecs {
  frame: CompositionLayoutFrame;
  cellSpecs: CompositionCellSpec[];
}

export function getCanvasDimensionsForAspect(aspectRatio?: AspectRatio): {
  width: number;
  height: number;
} {
  switch (aspectRatio) {
    case '4:5':
      return { width: 1080, height: 1350 };
    case '1:1':
      return { width: 1080, height: 1080 };
    case '16:9':
      return { width: 1920, height: 1080 };
    case '9:16':
    default:
      return { width: 1080, height: 1920 };
  }
}

export function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

export function evenInt(val: number, min = 2): number {
  const rounded = Math.round(val / 2) * 2;
  return Math.max(min, rounded);
}

/**
 * Computes a deterministic "object-fit: cover" source crop rectangle whose pixel aspect ratio
 * matches targetWidth / targetHeight, with face centering, headroom protection, and zoom/pan.
 */
export function computeCoverCropRect(params: {
  srcWidth: number;
  srcHeight: number;
  targetWidth: number;
  targetHeight: number;
  roi?: Partial<SmartLayoutRegionAdjustment>;
  keepWithinRoi?: boolean;
  roundToEven?: boolean;
}): CoverCropRect {
  const srcW = Math.max(2, params.srcWidth || 1920);
  const srcH = Math.max(2, params.srcHeight || 1080);
  const outW = Math.max(2, params.targetWidth);
  const outH = Math.max(2, params.targetHeight);
  const targetAspect = outW / outH;
  const roi = params.roi ?? {};

  const roiX = clamp(roi.x ?? 0, 0, 0.96);
  const roiY = clamp(roi.y ?? 0, 0, 0.96);
  const roiW = clamp(roi.width ?? 1, 0.04, 1 - roiX);
  const roiH = clamp(roi.height ?? 1, 0.04, 1 - roiY);
  const zoom = clamp(roi.zoom ?? 1, 0.8, 2.4);
  const offsetX = clamp(roi.offsetX ?? 0, -0.45, 0.45);
  const offsetY = clamp(roi.offsetY ?? 0, -0.45, 0.45);

  const srcAspect = srcW / srcH;
  const hasExplicitBounds =
    typeof roi.boundLeft === 'number' ||
    typeof roi.boundTop === 'number' ||
    typeof roi.boundRight === 'number' ||
    typeof roi.boundBottom === 'number';

  let boundLeft = hasExplicitBounds ? clamp(roi.boundLeft ?? 0, 0, 0.9) * srcW : 0;
  let boundTop = hasExplicitBounds ? clamp(roi.boundTop ?? 0, 0, 0.9) * srcH : 0;
  let boundRight = hasExplicitBounds
    ? Math.max(boundLeft + 16, clamp(roi.boundRight ?? 1, 0.1, 1) * srcW)
    : srcW;
  let boundBottom = hasExplicitBounds
    ? Math.max(boundTop + 16, clamp(roi.boundBottom ?? 1, 0.1, 1) * srcH)
    : srcH;

  const availW = hasExplicitBounds && zoom >= 1 ? Math.max(16, boundRight - boundLeft) : srcW;
  const availH = hasExplicitBounds && zoom >= 1 ? Math.max(16, boundBottom - boundTop) : srcH;
  const availAspect = availW / availH;

  const maxCoverH = availAspect > targetAspect ? availH : availW / targetAspect;
  const maxCoverW = availAspect > targetAspect ? availH * targetAspect : availW;

  let cropW: number;
  let cropH: number;

  if (params.keepWithinRoi) {
    // Corner webcam overlay: fit strictly inside the webcam region to avoid gameplay HUD bleed.
    const roiPxW = Math.max(16, roiW * srcW);
    const roiPxH = Math.max(16, roiH * srcH);
    const roiAspect = roiPxW / roiPxH;

    let baseW: number;
    let baseH: number;
    if (roiAspect > targetAspect) {
      baseH = roiPxH;
      baseW = roiPxH * targetAspect;
    } else {
      baseW = roiPxW;
      baseH = roiPxW / targetAspect;
    }

    const fullMaxCoverH = srcAspect > targetAspect ? srcH : srcW / targetAspect;
    const fullMaxCoverW = srcAspect > targetAspect ? srcH * targetAspect : srcW;

    // When zooming out slightly (< 1), permit controlled expansion into surrounding frame while holding targetAspect.
    if (zoom < 1) {
      cropW = Math.min(fullMaxCoverW, baseW / zoom);
      cropH = cropW / targetAspect;
      if (cropH > fullMaxCoverH) {
        cropH = fullMaxCoverH;
        cropW = cropH * targetAspect;
      }
      boundLeft = 0;
      boundTop = 0;
      boundRight = srcW;
      boundBottom = srcH;
    } else {
      cropW = baseW / zoom;
      cropH = baseH / zoom;
      boundLeft = roiX * srcW;
      boundTop = roiY * srcH;
      boundRight = Math.min(srcW, boundLeft + roiPxW);
      boundBottom = Math.min(srcH, boundTop + roiPxH);
    }
  } else {
    // Full-frame speaker, dual speaker panel, or demonstrated content / gameplay region.
    const isFullCanvasRoi = roiW >= 0.85 && roiH >= 0.85 && !hasExplicitBounds;
    const minCropH = Math.min(maxCoverH, srcH * 0.22);
    let baseH: number;
    if (isFullCanvasRoi) {
      baseH = maxCoverH;
    } else if (typeof roi.faceHeight === 'number' && roi.faceHeight > 0.02) {
      // Frame human speaker naturally so face height sits comfortably around ~26-34% of panel height.
      const facePxH = roi.faceHeight * srcH;
      const desiredRatio = targetAspect < 0.8 ? 0.25 : 0.34;
      baseH = clamp(facePxH / desiredRatio, Math.min(maxCoverH, srcH * 0.36), maxCoverH);
    } else {
      const fitW = roiW * srcW;
      const fitH = roiH * srcH;
      baseH = clamp(Math.max(fitH, fitW / targetAspect), Math.min(maxCoverH, srcH * 0.36), maxCoverH);
    }

    cropH = clamp(baseH / zoom, minCropH, maxCoverH);
    cropW = cropH * targetAspect;
    if (cropW > maxCoverW) {
      cropW = maxCoverW;
      cropH = cropW / targetAspect;
    }
    if (hasExplicitBounds && zoom < 1) {
      boundLeft = 0;
      boundTop = 0;
      boundRight = srcW;
      boundBottom = srcH;
    }
  }

  // Center X on face centroid when available, otherwise ROI center, plus user pan offset.
  const anchorNormX =
    typeof roi.faceCx === 'number' && Number.isFinite(roi.faceCx)
      ? roi.faceCx
      : roiX + roiW * 0.5;
  const panScaleX = params.keepWithinRoi ? roiW * srcW : srcW * 0.45;
  const centerX = anchorNormX * srcW + offsetX * panScaleX;

  // Anchor Y with explicit headroom protection whenever face metrics are present.
  let cropY: number;
  const panScaleY = params.keepWithinRoi ? roiH * srcH : srcH * 0.35;
  if (typeof roi.faceCy === 'number' && Number.isFinite(roi.faceCy)) {
    const faceCyPx = roi.faceCy * srcH;
    const faceHPx = clamp(roi.faceHeight ?? (params.keepWithinRoi ? roiH * 0.42 : 0.22), 0.05, 0.7) * srcH;
    const targetEyeLine = params.keepWithinRoi ? 0.42 : 0.37;
    cropY = faceCyPx - cropH * targetEyeLine + offsetY * panScaleY;
    // Never slice the top of the speaker's head when offsetY == 0.
    const headTopPx = faceCyPx - faceHPx * 0.58 - faceHPx * 0.28;
    if (offsetY <= 0.05 && cropY > headTopPx) {
      cropY = headTopPx;
    }
  } else {
    const centerY = (roiY + roiH * 0.5) * srcH + offsetY * panScaleY;
    cropY = centerY - cropH * 0.5;
  }

  let cropX = centerX - cropW * 0.5;

  // Clamp inside allowed bounds.
  const minX = Math.max(0, Math.min(boundLeft, srcW - cropW));
  const maxX = Math.max(minX, Math.min(boundRight - cropW, srcW - cropW));
  const minY = Math.max(0, Math.min(boundTop, srcH - cropH));
  const maxY = Math.max(minY, Math.min(boundBottom - cropH, srcH - cropH));

  cropX = clamp(cropX, minX, maxX);
  cropY = clamp(cropY, minY, maxY);

  if (params.roundToEven) {
    const srcEvenW = Math.max(2, srcW - (srcW % 2));
    const srcEvenH = Math.max(2, srcH - (srcH % 2));
    let eH = Math.min(srcEvenH, evenInt(cropH));
    let eW = Math.min(srcEvenW, evenInt(eH * targetAspect));
    // Re-sync height if width hit source edge to preserve exact target aspect without stretching.
    if (eW / eH > targetAspect * 1.03 || eW / eH < targetAspect * 0.97) {
      eH = Math.min(srcEvenH, evenInt(eW / targetAspect));
    }
    const eMinX = Math.max(0, Math.min(Math.round(boundLeft / 2) * 2, srcEvenW - eW));
    const eMaxX = Math.max(eMinX, Math.min(Math.floor((boundRight - eW) / 2) * 2, srcEvenW - eW));
    const eMinY = Math.max(0, Math.min(Math.round(boundTop / 2) * 2, srcEvenH - eH));
    const eMaxY = Math.max(eMinY, Math.min(Math.floor((boundBottom - eH) / 2) * 2, srcEvenH - eH));
    const eX = clamp(Math.round(cropX / 2) * 2, eMinX, eMaxX);
    const eY = clamp(Math.round(cropY / 2) * 2, eMinY, eMaxY);
    return {
      cropX: eX,
      cropY: eY,
      cropW: eW,
      cropH: eH,
      normX: eX / srcW,
      normY: eY / srcH,
      normW: eW / srcW,
      normH: eH / srcH,
      targetAspect,
    };
  }

  return {
    cropX,
    cropY,
    cropW,
    cropH,
    normX: cropX / srcW,
    normY: cropY / srcH,
    normW: cropW / srcW,
    normH: cropH / srcH,
    targetAspect,
  };
}

function computeFitInnerCropRect(params: {
  srcWidth: number;
  srcHeight: number;
  fitCropRatio?: FitLayoutCropRatio;
  anchorX?: number;
  roundToEven?: boolean;
}): CoverCropRect {
  const srcW = Math.max(2, params.srcWidth || 1920);
  const srcH = Math.max(2, params.srcHeight || 1080);
  const srcAspect = srcW / srcH;
  const ratioMap: Record<Exclude<FitLayoutCropRatio, 'original'>, number> = {
    '16:9': 16 / 9,
    '4:3': 4 / 3,
    '1:1': 1,
  };
  const targetAspect =
    params.fitCropRatio && params.fitCropRatio !== 'original'
      ? ratioMap[params.fitCropRatio]
      : srcAspect;

  let cropW = srcW;
  let cropH = srcH;
  if (Math.abs(srcAspect - targetAspect) > 0.01) {
    if (srcAspect > targetAspect) {
      cropH = srcH;
      cropW = cropH * targetAspect;
    } else {
      cropW = srcW;
      cropH = cropW / targetAspect;
    }
  }

  const anchor = clamp(params.anchorX ?? 0.5, 0, 1);
  let cropX = Math.max(0, Math.min(srcW - cropW, (srcW - cropW) * anchor));
  let cropY = Math.max(0, (srcH - cropH) / 2);

  if (params.roundToEven) {
    const srcEvenW = Math.max(2, srcW - (srcW % 2));
    const srcEvenH = Math.max(2, srcH - (srcH % 2));
    cropW = Math.min(srcEvenW, evenInt(cropW));
    cropH = Math.min(srcEvenH, evenInt(cropH));
    cropX = clamp(Math.round(cropX / 2) * 2, 0, Math.max(0, srcEvenW - cropW));
    cropY = clamp(Math.round(cropY / 2) * 2, 0, Math.max(0, srcEvenH - cropH));
  }

  return {
    cropX,
    cropY,
    cropW,
    cropH,
    normX: cropX / srcW,
    normY: cropY / srcH,
    normW: cropW / srcW,
    normH: cropH / srcH,
    targetAspect: cropW / cropH,
  };
}

function mergeOverride(
  base: SmartLayoutRegionAdjustment,
  override?: Partial<SmartLayoutRegionAdjustment>
): SmartLayoutRegionAdjustment {
  if (!override) return base;
  return {
    ...base,
    ...(typeof override.x === 'number' ? { x: override.x } : {}),
    ...(typeof override.y === 'number' ? { y: override.y } : {}),
    ...(typeof override.width === 'number' ? { width: override.width } : {}),
    ...(typeof override.height === 'number' ? { height: override.height } : {}),
    ...(typeof override.zoom === 'number' ? { zoom: override.zoom } : {}),
    ...(typeof override.offsetX === 'number' ? { offsetX: override.offsetX } : {}),
    ...(typeof override.offsetY === 'number' ? { offsetY: override.offsetY } : {}),
  };
}

function computeNonOverlappingParticipantBounds(
  rois: SmartLayoutRegionAdjustment[]
): SmartLayoutRegionAdjustment[] {
  if (rois.length <= 1) return rois;
  return rois.map((roi, idx) => {
    const cx = roi.faceCx ?? roi.x + roi.width * 0.5;
    const cy = roi.faceCy ?? roi.y + roi.height * 0.42;
    let boundLeft = roi.boundLeft ?? 0;
    let boundTop = roi.boundTop ?? 0;
    let boundRight = roi.boundRight ?? 1;
    let boundBottom = roi.boundBottom ?? 1;

    for (let j = 0; j < rois.length; j++) {
      if (j === idx) continue;
      const other = rois[j];
      const ox = other.faceCx ?? other.x + other.width * 0.5;
      const oy = other.faceCy ?? other.y + other.height * 0.42;
      const dx = ox - cx;
      const dy = oy - cy;

      // Neighbor in roughly the same row -> partition horizontally at midpoint
      if (Math.abs(dy) < 0.28 && Math.abs(dx) >= 0.16) {
        const midX = (cx + ox) * 0.5;
        if (dx > 0) boundRight = Math.min(boundRight, midX);
        else boundLeft = Math.max(boundLeft, midX);
      }

      // Neighbor in roughly the same column -> partition vertically at midpoint
      if (Math.abs(dx) < 0.3 && Math.abs(dy) >= 0.22) {
        const midY = (cy + oy) * 0.5;
        if (dy > 0) boundBottom = Math.min(boundBottom, midY);
        else boundTop = Math.max(boundTop, midY);
      }
    }

    // Ensure bounds stay generous enough to frame the face cleanly
    if (boundRight - boundLeft < 0.18 || boundBottom - boundTop < 0.24) {
      return roi;
    }

    return {
      ...roi,
      boundLeft: Number(boundLeft.toFixed(3)),
      boundTop: Number(boundTop.toFixed(3)),
      boundRight: Number(boundRight.toFixed(3)),
      boundBottom: Number(boundBottom.toFixed(3)),
    };
  });
}

/**
 * Resolves a SmartLayout interval into pixel-accurate composition cells and cover crops
 * for any target aspect ratio (9:16, 4:5, 1:1, 16:9).
 * Shared by both FFmpeg export and React live video preview so preview == export 1:1.
 */
export function resolveIntervalCompositionGeometry(params: {
  config: SmartLayoutConfig;
  interval: SmartLayoutInterval;
  srcWidth: number;
  srcHeight: number;
  roundToEven?: boolean;
}): CompositionLayoutFrame {
  return resolveIntervalCompositionWithSpecs(params).frame;
}

export function resolveIntervalCompositionWithSpecs(params: {
  config: SmartLayoutConfig;
  interval: SmartLayoutInterval;
  srcWidth: number;
  srcHeight: number;
  roundToEven?: boolean;
}): CompositionLayoutWithSpecs {
  const frame = resolveIntervalCompositionGeometryInternal(params);
  const specs = extractCellSpecsFromResolved(params, frame);
  return { frame, cellSpecs: specs };
}

function resolveIntervalCompositionGeometryInternal(params: {
  config: SmartLayoutConfig;
  interval: SmartLayoutInterval;
  srcWidth: number;
  srcHeight: number;
  roundToEven?: boolean;
}): CompositionLayoutFrame {
  const { config, interval, srcWidth, srcHeight, roundToEven = false } = params;
  const dims = getCanvasDimensionsForAspect(config.targetAspectRatio);
  const canvasW = dims.width;
  const canvasH = dims.height;
  const isLandscape = canvasW > canvasH;

  // Map legacy 'stacked' gracefully to webcam_gameplay or speaker_content.
  let mode: SmartLayoutIntervalMode = interval.mode;
  if (mode === 'stacked') {
    mode = config.facecamDetected === false && interval.regions?.contentRegion
      ? 'speaker_content'
      : 'webcam_gameplay';
  }

  const webcamRatio = clamp(
    interval.regions?.splitRatioTop ?? config.webcamRatio ?? 0.4,
    0.2,
    0.7
  );
  const speakerTopRatio = clamp(
    interval.regions?.splitRatioTop ?? config.speakerTopRatio ?? (mode === 'two_speakers' ? 0.5 : 0.42),
    0.2,
    mode === 'two_speakers' ? 1.0 : 0.72
  );

  const p1Cam = interval.regions?.person1;
  const p1FaceInsideCam =
    Boolean(p1Cam) &&
    typeof p1Cam?.faceCx === 'number' &&
    typeof p1Cam?.faceCy === 'number' &&
    p1Cam.faceCx >= config.camera.x &&
    p1Cam.faceCx <= config.camera.x + config.camera.width &&
    p1Cam.faceCy >= config.camera.y &&
    p1Cam.faceCy <= config.camera.y + config.camera.height;
  const useIntervalFaceForCam = config.autoDetected !== false && p1FaceInsideCam;

  const defaultCam: SmartLayoutRegionAdjustment = {
    x: config.camera.x,
    y: config.camera.y,
    width: config.camera.width,
    height: config.camera.height,
    ...(useIntervalFaceForCam && p1Cam
      ? {
          faceCx: p1Cam.faceCx,
          faceCy: p1Cam.faceCy,
          faceHeight: p1Cam.faceHeight ?? config.camera.height * 0.44,
        }
      : {}),
    zoom: p1Cam?.zoom ?? 1,
    offsetX: p1Cam?.offsetX ?? 0,
    offsetY: p1Cam?.offsetY ?? 0,
  };

  const webcamRoi = mergeOverride(defaultCam, config.manualOverrides?.webcam);

  const p1Base: SmartLayoutRegionAdjustment = interval.regions?.person1 ?? {
    x: 0.05,
    y: 0.05,
    width: 0.42,
    height: 0.9,
    faceCx: interval.focus?.x ?? 0.28,
    faceCy: interval.focus?.y ?? 0.42,
    faceHeight: 0.24,
    zoom: 1,
  };
  let person1Roi = mergeOverride(p1Base, config.manualOverrides?.person1);

  const p2Base: SmartLayoutRegionAdjustment = interval.regions?.person2 ?? {
    x: 0.53,
    y: 0.05,
    width: 0.42,
    height: 0.9,
    faceCx: 0.72,
    faceCy: 0.42,
    faceHeight: 0.24,
    zoom: 1,
  };
  let person2Roi = mergeOverride(p2Base, config.manualOverrides?.person2);

  const p3Base: SmartLayoutRegionAdjustment = interval.regions?.person3 ?? {
    x: 0.05,
    y: 0.5,
    width: 0.42,
    height: 0.45,
    faceCx: 0.28,
    faceCy: 0.7,
    faceHeight: 0.2,
    zoom: 1,
  };
  let person3Roi = mergeOverride(p3Base, config.manualOverrides?.person3);

  const p4Base: SmartLayoutRegionAdjustment = interval.regions?.person4 ?? {
    x: 0.53,
    y: 0.5,
    width: 0.42,
    height: 0.45,
    faceCx: 0.72,
    faceCy: 0.7,
    faceHeight: 0.2,
    zoom: 1,
  };
  let person4Roi = mergeOverride(p4Base, config.manualOverrides?.person4);

  if (mode === 'four_speakers') {
    [person1Roi, person2Roi, person3Roi, person4Roi] = computeNonOverlappingParticipantBounds([
      person1Roi,
      person2Roi,
      person3Roi,
      person4Roi,
    ]);
  } else if (mode === 'three_speakers') {
    [person1Roi, person2Roi, person3Roi] = computeNonOverlappingParticipantBounds([
      person1Roi,
      person2Roi,
      person3Roi,
    ]);
  } else if (mode === 'two_speakers' || mode === 'two_speakers_content') {
    [person1Roi, person2Roi] = computeNonOverlappingParticipantBounds([
      person1Roi,
      person2Roi,
    ]);
  }

  const contentFocusX = interval.focus?.x ?? 0.5;
  const contentFocusY = interval.focus?.y ?? 0.5;
  const contentBase: SmartLayoutRegionAdjustment = interval.regions?.contentRegion ?? {
    x: clamp(contentFocusX - 0.32, 0, 0.36),
    y: clamp(contentFocusY - 0.44, 0, 0.12),
    width: interval.focus?.width ?? 0.64,
    height: interval.focus?.height ?? 0.88,
    zoom: 1,
  };
  const contentRoi = mergeOverride(contentBase, config.manualOverrides?.content);

  if (mode === 'fit') {
    return {
      canvasWidth: canvasW,
      canvasHeight: canvasH,
      layoutMode: 'fit',
      topHeight: canvasH,
      bottomHeight: 0,
      cells: [
        {
          id: 'content',
          label: 'Enquadramento Fit',
          outX: 0,
          outY: 0,
          outW: canvasW,
          outH: canvasH,
          fitContain: true,
          crop: computeFitInnerCropRect({
            srcWidth,
            srcHeight,
            fitCropRatio: config.fitCropRatio,
            anchorX: person1Roi.faceCx ?? interval.focus?.x ?? 0.5,
            roundToEven,
          }),
        },
      ],
    };
  }

  if (mode === 'single_speaker') {
    const speakerRoi = interval.regions?.person1
      ? person1Roi
      : mergeOverride(
          {
            x: 0,
            y: 0,
            width: 1,
            height: 1,
            faceCx: interval.focus?.x ?? 0.5,
            faceCy: interval.focus?.y ?? 0.42,
            faceHeight: 0.24,
            zoom: 1,
          },
          config.manualOverrides?.person1
        );
    return {
      canvasWidth: canvasW,
      canvasHeight: canvasH,
      layoutMode: 'single_speaker',
      topHeight: canvasH,
      bottomHeight: 0,
      cells: [
        {
          id: 'person1',
          label: 'Falante Principal',
          outX: 0,
          outY: 0,
          outW: canvasW,
          outH: canvasH,
          crop: computeCoverCropRect({
            srcWidth,
            srcHeight,
            targetWidth: canvasW,
            targetHeight: canvasH,
            roi: speakerRoi,
            keepWithinRoi: false,
            roundToEven,
          }),
        },
      ],
    };
  }

  if (mode === 'camera_full') {
    const useCamBounds = config.facecamDetected !== false;
    return {
      canvasWidth: canvasW,
      canvasHeight: canvasH,
      layoutMode: 'camera_full',
      topHeight: canvasH,
      bottomHeight: 0,
      cells: [
        {
          id: 'webcam',
          label: 'Webcam em Destaque',
          outX: 0,
          outY: 0,
          outW: canvasW,
          outH: canvasH,
          crop: computeCoverCropRect({
            srcWidth,
            srcHeight,
            targetWidth: canvasW,
            targetHeight: canvasH,
            roi: webcamRoi,
            keepWithinRoi: useCamBounds,
            roundToEven,
          }),
        },
      ],
    };
  }

  if (mode === 'gameplay_full') {
    return {
      canvasWidth: canvasW,
      canvasHeight: canvasH,
      layoutMode: 'gameplay_full',
      topHeight: 0,
      bottomHeight: canvasH,
      cells: [
        {
          id: 'content',
          label: 'Conteúdo / Gameplay',
          outX: 0,
          outY: 0,
          outW: canvasW,
          outH: canvasH,
          crop: computeCoverCropRect({
            srcWidth,
            srcHeight,
            targetWidth: canvasW,
            targetHeight: canvasH,
            roi: contentRoi,
            keepWithinRoi: false,
            roundToEven,
          }),
        },
      ],
    };
  }

  if (mode === 'webcam_gameplay') {
    const minRowH = Math.min(240, evenInt(canvasH * 0.25));
    const topH = evenInt(canvasH * webcamRatio, minRowH);
    const botH = canvasH - topH;
    const useContentFit =
      Boolean(interval.contentFitContain) &&
      !(config.manualOverrides?.content?.zoom && config.manualOverrides.content.zoom > 1.05);
    return {
      canvasWidth: canvasW,
      canvasHeight: canvasH,
      layoutMode: 'webcam_gameplay',
      topHeight: topH,
      bottomHeight: botH,
      cells: [
        {
          id: 'webcam',
          label: 'Webcam',
          outX: 0,
          outY: 0,
          outW: canvasW,
          outH: topH,
          crop: computeCoverCropRect({
            srcWidth,
            srcHeight,
            targetWidth: canvasW,
            targetHeight: topH,
            roi: webcamRoi,
            keepWithinRoi: true,
            roundToEven,
          }),
        },
        {
          id: 'content',
          label: useContentFit ? 'Tela Compartilhada' : 'Gameplay',
          outX: 0,
          outY: topH,
          outW: canvasW,
          outH: botH,
          ...(useContentFit ? { fitContain: true } : {}),
          crop: useContentFit
            ? computeFitInnerCropRect({
                srcWidth,
                srcHeight,
                fitCropRatio: config.fitCropRatio,
                anchorX: contentRoi.x + contentRoi.width * 0.5,
                roundToEven,
              })
            : computeCoverCropRect({
                srcWidth,
                srcHeight,
                targetWidth: canvasW,
                targetHeight: botH,
                roi: contentRoi,
                keepWithinRoi: false,
                roundToEven,
              }),
        },
      ],
    };
  }

  if (mode === 'speaker_content') {
    const useContentFit =
      Boolean(interval.contentFitContain) &&
      !(config.manualOverrides?.content?.zoom && config.manualOverrides.content.zoom > 1.05);
    const hasCompactPipPerson1 = Boolean(
      interval.regions?.person1 &&
        person1Roi.width <= 0.42 &&
        person1Roi.height <= 0.48
    );
    const isPipWebcamSpeaker = Boolean(
      (config.facecamDetected &&
        (config.autoDetected === false ||
          p1FaceInsideCam ||
          hasCompactPipPerson1)) ||
        (interval.contentFitContain && hasCompactPipPerson1)
    );
    const useGlobalWebcamForSpeaker = Boolean(
      config.facecamDetected &&
        (config.autoDetected === false ||
          config.manualOverrides?.webcam ||
          p1FaceInsideCam ||
          !hasCompactPipPerson1)
    );
    const speakerTopRoi = isPipWebcamSpeaker
      ? useGlobalWebcamForSpeaker
        ? config.autoDetected === false || config.manualOverrides?.webcam
          ? webcamRoi
          : mergeOverride(webcamRoi, config.manualOverrides?.person1)
        : mergeOverride(person1Roi, config.manualOverrides?.webcam)
      : person1Roi;

    if (isLandscape) {
      const leftW = evenInt(canvasW * 0.36, 320);
      const rightW = canvasW - leftW;
      return {
        canvasWidth: canvasW,
        canvasHeight: canvasH,
        layoutMode: 'speaker_content',
        topHeight: canvasH,
        bottomHeight: 0,
        cells: [
          {
            id: 'person1',
            label: isPipWebcamSpeaker ? 'Webcam' : 'Falante',
            outX: 0,
            outY: 0,
            outW: leftW,
            outH: canvasH,
            crop: computeCoverCropRect({
              srcWidth,
              srcHeight,
              targetWidth: leftW,
              targetHeight: canvasH,
              roi: speakerTopRoi,
              keepWithinRoi: isPipWebcamSpeaker,
              roundToEven,
            }),
          },
          {
            id: 'content',
            label: 'Conteúdo Apresentado',
            outX: leftW,
            outY: 0,
            outW: rightW,
            outH: canvasH,
            ...(useContentFit ? { fitContain: true } : {}),
            crop: useContentFit
              ? computeFitInnerCropRect({
                  srcWidth,
                  srcHeight,
                  fitCropRatio: config.fitCropRatio,
                  anchorX: contentRoi.x + contentRoi.width * 0.5,
                  roundToEven,
                })
              : computeCoverCropRect({
                  srcWidth,
                  srcHeight,
                  targetWidth: rightW,
                  targetHeight: canvasH,
                  roi: contentRoi,
                  keepWithinRoi: false,
                  roundToEven,
                }),
          },
        ],
      };
    }

    const minTopH = Math.min(360, evenInt(canvasH * 0.25));
    const topH = evenInt(canvasH * speakerTopRatio, minTopH);
    const botH = canvasH - topH;
    return {
      canvasWidth: canvasW,
      canvasHeight: canvasH,
      layoutMode: 'speaker_content',
      topHeight: topH,
      bottomHeight: botH,
      cells: [
        {
          id: 'person1',
          label: isPipWebcamSpeaker ? 'Webcam' : 'Falante',
          outX: 0,
          outY: 0,
          outW: canvasW,
          outH: topH,
          crop: computeCoverCropRect({
            srcWidth,
            srcHeight,
            targetWidth: canvasW,
            targetHeight: topH,
            roi: speakerTopRoi,
            keepWithinRoi: isPipWebcamSpeaker,
            roundToEven,
          }),
        },
        {
          id: 'content',
          label: 'Conteúdo Apresentado',
          outX: 0,
          outY: topH,
          outW: canvasW,
          outH: botH,
          ...(useContentFit ? { fitContain: true } : {}),
          crop: useContentFit
            ? computeFitInnerCropRect({
                srcWidth,
                srcHeight,
                fitCropRatio: config.fitCropRatio,
                anchorX: contentRoi.x + contentRoi.width * 0.5,
                roundToEven,
              })
            : computeCoverCropRect({
                srcWidth,
                srcHeight,
                targetWidth: canvasW,
                targetHeight: botH,
                roi: contentRoi,
                keepWithinRoi: false,
                roundToEven,
              }),
        },
      ],
    };
  }

  if (mode === 'two_speakers') {
    const halfW = evenInt(canvasW / 2);
    const rightW = canvasW - halfW;
    if (isLandscape) {
      return {
        canvasWidth: canvasW,
        canvasHeight: canvasH,
        layoutMode: 'two_speakers',
        topHeight: canvasH,
        bottomHeight: 0,
        cells: [
          {
            id: 'person1',
            label: 'Pessoa 1',
            outX: 0,
            outY: 0,
            outW: halfW,
            outH: canvasH,
            crop: computeCoverCropRect({
              srcWidth,
              srcHeight,
              targetWidth: halfW,
              targetHeight: canvasH,
              roi: person1Roi,
              keepWithinRoi: false,
              roundToEven,
            }),
          },
          {
            id: 'person2',
            label: 'Pessoa 2',
            outX: halfW,
            outY: 0,
            outW: rightW,
            outH: canvasH,
            crop: computeCoverCropRect({
              srcWidth,
              srcHeight,
              targetWidth: rightW,
              targetHeight: canvasH,
              roi: person2Roi,
              keepWithinRoi: false,
              roundToEven,
            }),
          },
        ],
      };
    }

    // Clean 50/50 vertical stack (Person 1 full width top, Person 2 full width bottom) when splitRatio ~ 0.50.
    if (Math.abs(speakerTopRatio - 0.5) <= 0.04) {
      const topH = evenInt(canvasH * 0.5);
      const botH = canvasH - topH;
      return {
        canvasWidth: canvasW,
        canvasHeight: canvasH,
        layoutMode: 'two_speakers',
        topHeight: topH,
        bottomHeight: botH,
        cells: [
          {
            id: 'person1',
            label: 'Pessoa 1',
            outX: 0,
            outY: 0,
            outW: canvasW,
            outH: topH,
            crop: computeCoverCropRect({
              srcWidth,
              srcHeight,
              targetWidth: canvasW,
              targetHeight: topH,
              roi: person1Roi,
              keepWithinRoi: false,
              roundToEven,
            }),
          },
          {
            id: 'person2',
            label: 'Pessoa 2',
            outX: 0,
            outY: topH,
            outW: canvasW,
            outH: botH,
            crop: computeCoverCropRect({
              srcWidth,
              srcHeight,
              targetWidth: canvasW,
              targetHeight: botH,
              roi: person2Roi,
              keepWithinRoi: false,
              roundToEven,
            }),
          },
        ],
      };
    }

    const fullSideBySide = speakerTopRatio >= 0.96;
    const minTopH = Math.min(480, evenInt(canvasH * 0.3));
    const topH = fullSideBySide ? canvasH : evenInt(canvasH * speakerTopRatio, minTopH);
    const botH = canvasH - topH;
    const wideMidX = clamp(
      ((person1Roi.faceCx ?? 0.3) + (person2Roi.faceCx ?? 0.7)) / 2,
      0.25,
      0.75
    );
    const cells: CompositionCell[] = [
      {
        id: 'person1',
        label: 'Pessoa 1',
        outX: 0,
        outY: 0,
        outW: halfW,
        outH: topH,
        crop: computeCoverCropRect({
          srcWidth,
          srcHeight,
          targetWidth: halfW,
          targetHeight: topH,
          roi: person1Roi,
          keepWithinRoi: false,
          roundToEven,
        }),
      },
      {
        id: 'person2',
        label: 'Pessoa 2',
        outX: halfW,
        outY: 0,
        outW: rightW,
        outH: topH,
        crop: computeCoverCropRect({
          srcWidth,
          srcHeight,
          targetWidth: rightW,
          targetHeight: topH,
          roi: person2Roi,
          keepWithinRoi: false,
          roundToEven,
        }),
      },
    ];
    if (botH >= 120) {
      cells.push({
        id: 'wide',
        label: 'Plano Aberto',
        outX: 0,
        outY: topH,
        outW: canvasW,
        outH: botH,
        crop: computeCoverCropRect({
          srcWidth,
          srcHeight,
          targetWidth: canvasW,
          targetHeight: botH,
          roi: {
            x: clamp(wideMidX - 0.45, 0, 0.1),
            y: 0.05,
            width: 0.9,
            height: 0.9,
          },
          keepWithinRoi: false,
          roundToEven,
        }),
      });
    }
    return {
      canvasWidth: canvasW,
      canvasHeight: canvasH,
      layoutMode: 'two_speakers',
      topHeight: topH,
      bottomHeight: botH,
      cells,
    };
  }

  if (mode === 'three_speakers') {
    if (isLandscape) {
      const colW1 = evenInt(canvasW / 3);
      const colW2 = evenInt(canvasW / 3);
      const colW3 = canvasW - colW1 - colW2;
      return {
        canvasWidth: canvasW,
        canvasHeight: canvasH,
        layoutMode: 'three_speakers',
        topHeight: canvasH,
        bottomHeight: 0,
        cells: [
          {
            id: 'person1',
            label: 'Pessoa 1',
            outX: 0,
            outY: 0,
            outW: colW1,
            outH: canvasH,
            crop: computeCoverCropRect({
              srcWidth,
              srcHeight,
              targetWidth: colW1,
              targetHeight: canvasH,
              roi: person1Roi,
              keepWithinRoi: false,
              roundToEven,
            }),
          },
          {
            id: 'person2',
            label: 'Pessoa 2',
            outX: colW1,
            outY: 0,
            outW: colW2,
            outH: canvasH,
            crop: computeCoverCropRect({
              srcWidth,
              srcHeight,
              targetWidth: colW2,
              targetHeight: canvasH,
              roi: person2Roi,
              keepWithinRoi: false,
              roundToEven,
            }),
          },
          {
            id: 'person3',
            label: 'Pessoa 3',
            outX: colW1 + colW2,
            outY: 0,
            outW: colW3,
            outH: canvasH,
            crop: computeCoverCropRect({
              srcWidth,
              srcHeight,
              targetWidth: colW3,
              targetHeight: canvasH,
              roi: person3Roi,
              keepWithinRoi: false,
              roundToEven,
            }),
          },
        ],
      };
    }

    // 1 + 2 layout: dominant/active speaker full-width on top (44%), 2 speakers side-by-side on bottom (56%)
    const rawThreeTop = interval.regions?.splitRatioTop ?? config.speakerTopRatio ?? 0.44;
    const topH = evenInt(canvasH * clamp(rawThreeTop, 0.36, 0.56));
    const botH = canvasH - topH;
    const halfW = evenInt(canvasW / 2);
    const rightW = canvasW - halfW;
    return {
      canvasWidth: canvasW,
      canvasHeight: canvasH,
      layoutMode: 'three_speakers',
      topHeight: topH,
      bottomHeight: botH,
      cells: [
        {
          id: 'person1',
          label: 'Pessoa 1 (Topo)',
          outX: 0,
          outY: 0,
          outW: canvasW,
          outH: topH,
          crop: computeCoverCropRect({
            srcWidth,
            srcHeight,
            targetWidth: canvasW,
            targetHeight: topH,
            roi: person1Roi,
            keepWithinRoi: false,
            roundToEven,
          }),
        },
        {
          id: 'person2',
          label: 'Pessoa 2 (Base Esq.)',
          outX: 0,
          outY: topH,
          outW: halfW,
          outH: botH,
          crop: computeCoverCropRect({
            srcWidth,
            srcHeight,
            targetWidth: halfW,
            targetHeight: botH,
            roi: person2Roi,
            keepWithinRoi: false,
            roundToEven,
          }),
        },
        {
          id: 'person3',
          label: 'Pessoa 3 (Base Dir.)',
          outX: halfW,
          outY: topH,
          outW: rightW,
          outH: botH,
          crop: computeCoverCropRect({
            srcWidth,
            srcHeight,
            targetWidth: rightW,
            targetHeight: botH,
            roi: person3Roi,
            keepWithinRoi: false,
            roundToEven,
          }),
        },
      ],
    };
  }

  if (mode === 'four_speakers') {
    const topH = evenInt(canvasH * 0.5);
    const botH = canvasH - topH;
    const halfW = evenInt(canvasW / 2);
    const rightW = canvasW - halfW;
    return {
      canvasWidth: canvasW,
      canvasHeight: canvasH,
      layoutMode: 'four_speakers',
      topHeight: topH,
      bottomHeight: botH,
      cells: [
        {
          id: 'person1',
          label: 'Pessoa 1',
          outX: 0,
          outY: 0,
          outW: halfW,
          outH: topH,
          crop: computeCoverCropRect({
            srcWidth,
            srcHeight,
            targetWidth: halfW,
            targetHeight: topH,
            roi: person1Roi,
            keepWithinRoi: false,
            roundToEven,
          }),
        },
        {
          id: 'person2',
          label: 'Pessoa 2',
          outX: halfW,
          outY: 0,
          outW: rightW,
          outH: topH,
          crop: computeCoverCropRect({
            srcWidth,
            srcHeight,
            targetWidth: rightW,
            targetHeight: topH,
            roi: person2Roi,
            keepWithinRoi: false,
            roundToEven,
          }),
        },
        {
          id: 'person3',
          label: 'Pessoa 3',
          outX: 0,
          outY: topH,
          outW: halfW,
          outH: botH,
          crop: computeCoverCropRect({
            srcWidth,
            srcHeight,
            targetWidth: halfW,
            targetHeight: botH,
            roi: person3Roi,
            keepWithinRoi: false,
            roundToEven,
          }),
        },
        {
          id: 'person4',
          label: 'Pessoa 4',
          outX: halfW,
          outY: topH,
          outW: rightW,
          outH: botH,
          crop: computeCoverCropRect({
            srcWidth,
            srcHeight,
            targetWidth: rightW,
            targetHeight: botH,
            roi: person4Roi,
            keepWithinRoi: false,
            roundToEven,
          }),
        },
      ],
    };
  }

  // two_speakers_content
  const useTwoContentFit =
    Boolean(interval.contentFitContain) &&
    !(config.manualOverrides?.content?.zoom && config.manualOverrides.content.zoom > 1.05);
  if (isLandscape) {
    const topH = evenInt(canvasH * 0.5);
    const botH = canvasH - topH;
    const spkW = evenInt(canvasW * 0.34, 300);
    const contentW = canvasW - spkW;
    return {
      canvasWidth: canvasW,
      canvasHeight: canvasH,
      layoutMode: 'two_speakers_content',
      topHeight: canvasH,
      bottomHeight: 0,
      cells: [
        {
          id: 'person1',
          label: 'Pessoa 1',
          outX: 0,
          outY: 0,
          outW: spkW,
          outH: topH,
          crop: computeCoverCropRect({
            srcWidth,
            srcHeight,
            targetWidth: spkW,
            targetHeight: topH,
            roi: person1Roi,
            keepWithinRoi: false,
            roundToEven,
          }),
        },
        {
          id: 'person2',
          label: 'Pessoa 2',
          outX: 0,
          outY: topH,
          outW: spkW,
          outH: botH,
          crop: computeCoverCropRect({
            srcWidth,
            srcHeight,
            targetWidth: spkW,
            targetHeight: botH,
            roi: person2Roi,
            keepWithinRoi: false,
            roundToEven,
          }),
        },
        {
          id: 'content',
          label: 'Conteúdo Apresentado',
          outX: spkW,
          outY: 0,
          outW: contentW,
          outH: canvasH,
          ...(useTwoContentFit ? { fitContain: true } : {}),
          crop: useTwoContentFit
            ? computeFitInnerCropRect({
                srcWidth,
                srcHeight,
                fitCropRatio: config.fitCropRatio,
                anchorX: contentRoi.x + contentRoi.width * 0.5,
                roundToEven,
              })
            : computeCoverCropRect({
                srcWidth,
                srcHeight,
                targetWidth: contentW,
                targetHeight: canvasH,
                roi: contentRoi,
                keepWithinRoi: false,
                roundToEven,
              }),
        },
      ],
    };
  }

  const minTopH = Math.min(360, evenInt(canvasH * 0.25));
  const topH = evenInt(canvasH * clamp(speakerTopRatio, 0.3, 0.65), minTopH);
  const botH = canvasH - topH;
  const halfW = evenInt(canvasW / 2);
  const rightW = canvasW - halfW;
  return {
    canvasWidth: canvasW,
    canvasHeight: canvasH,
    layoutMode: 'two_speakers_content',
    topHeight: topH,
    bottomHeight: botH,
    cells: [
      {
        id: 'person1',
        label: 'Pessoa 1',
        outX: 0,
        outY: 0,
        outW: halfW,
        outH: topH,
        crop: computeCoverCropRect({
          srcWidth,
          srcHeight,
          targetWidth: halfW,
          targetHeight: topH,
          roi: person1Roi,
          keepWithinRoi: false,
          roundToEven,
        }),
      },
      {
        id: 'person2',
        label: 'Pessoa 2',
        outX: halfW,
        outY: 0,
        outW: rightW,
        outH: topH,
        crop: computeCoverCropRect({
          srcWidth,
          srcHeight,
          targetWidth: rightW,
          targetHeight: topH,
          roi: person2Roi,
          keepWithinRoi: false,
          roundToEven,
        }),
      },
      {
        id: 'content',
        label: 'Conteúdo Apresentado',
        outX: 0,
        outY: topH,
        outW: canvasW,
        outH: botH,
        ...(useTwoContentFit ? { fitContain: true } : {}),
        crop: useTwoContentFit
          ? computeFitInnerCropRect({
              srcWidth,
              srcHeight,
              fitCropRatio: config.fitCropRatio,
              anchorX: contentRoi.x + contentRoi.width * 0.5,
              roundToEven,
            })
          : computeCoverCropRect({
              srcWidth,
              srcHeight,
              targetWidth: canvasW,
              targetHeight: botH,
              roi: contentRoi,
              keepWithinRoi: false,
              roundToEven,
            }),
      },
    ],
  };
}

function extractCellSpecsFromResolved(
  params: {
    config: SmartLayoutConfig;
    interval: SmartLayoutInterval;
    srcWidth: number;
    srcHeight: number;
    roundToEven?: boolean;
  },
  frame: CompositionLayoutFrame
): CompositionCellSpec[] {
  const { config, interval } = params;
  const mode = frame.layoutMode;

  const p1Cam = interval.regions?.person1;
  const p1FaceInsideCam =
    Boolean(p1Cam) &&
    typeof p1Cam?.faceCx === 'number' &&
    typeof p1Cam?.faceCy === 'number' &&
    p1Cam.faceCx >= config.camera.x &&
    p1Cam.faceCx <= config.camera.x + config.camera.width &&
    p1Cam.faceCy >= config.camera.y &&
    p1Cam.faceCy <= config.camera.y + config.camera.height;
  const useIntervalFaceForCam = config.autoDetected !== false && p1FaceInsideCam;

  const defaultCam: SmartLayoutRegionAdjustment = {
    x: config.camera.x,
    y: config.camera.y,
    width: config.camera.width,
    height: config.camera.height,
    ...(useIntervalFaceForCam && p1Cam
      ? {
          faceCx: p1Cam.faceCx,
          faceCy: p1Cam.faceCy,
          faceHeight: p1Cam.faceHeight ?? config.camera.height * 0.44,
        }
      : {}),
    zoom: p1Cam?.zoom ?? 1,
    offsetX: p1Cam?.offsetX ?? 0,
    offsetY: p1Cam?.offsetY ?? 0,
  };
  const webcamRoi = mergeOverride(defaultCam, config.manualOverrides?.webcam);

  let person1Roi = mergeOverride(
    interval.regions?.person1 ?? {
      x: 0.05,
      y: 0.05,
      width: 0.42,
      height: 0.9,
      faceCx: interval.focus?.x ?? 0.28,
      faceCy: interval.focus?.y ?? 0.42,
      faceHeight: 0.24,
      zoom: 1,
    },
    config.manualOverrides?.person1
  );
  let person2Roi = mergeOverride(
    interval.regions?.person2 ?? {
      x: 0.53,
      y: 0.05,
      width: 0.42,
      height: 0.9,
      faceCx: 0.72,
      faceCy: 0.42,
      faceHeight: 0.24,
      zoom: 1,
    },
    config.manualOverrides?.person2
  );
  let person3Roi = mergeOverride(
    interval.regions?.person3 ?? {
      x: 0.05,
      y: 0.5,
      width: 0.42,
      height: 0.45,
      faceCx: 0.28,
      faceCy: 0.7,
      faceHeight: 0.2,
      zoom: 1,
    },
    config.manualOverrides?.person3
  );
  let person4Roi = mergeOverride(
    interval.regions?.person4 ?? {
      x: 0.53,
      y: 0.5,
      width: 0.42,
      height: 0.45,
      faceCx: 0.72,
      faceCy: 0.7,
      faceHeight: 0.2,
      zoom: 1,
    },
    config.manualOverrides?.person4
  );

  if (mode === 'four_speakers') {
    [person1Roi, person2Roi, person3Roi, person4Roi] = computeNonOverlappingParticipantBounds([
      person1Roi,
      person2Roi,
      person3Roi,
      person4Roi,
    ]);
  } else if (mode === 'three_speakers') {
    [person1Roi, person2Roi, person3Roi] = computeNonOverlappingParticipantBounds([
      person1Roi,
      person2Roi,
      person3Roi,
    ]);
  } else if (mode === 'two_speakers' || mode === 'two_speakers_content') {
    [person1Roi, person2Roi] = computeNonOverlappingParticipantBounds([person1Roi, person2Roi]);
  }

  const contentFocusX = interval.focus?.x ?? 0.5;
  const contentFocusY = interval.focus?.y ?? 0.5;
  const contentRoi = mergeOverride(
    interval.regions?.contentRegion ?? {
      x: clamp(contentFocusX - 0.32, 0, 0.36),
      y: clamp(contentFocusY - 0.44, 0, 0.12),
      width: interval.focus?.width ?? 0.64,
      height: interval.focus?.height ?? 0.88,
      zoom: 1,
    },
    config.manualOverrides?.content
  );

  const hasCompactPipPerson1 = Boolean(
    interval.regions?.person1 && person1Roi.width <= 0.42 && person1Roi.height <= 0.48
  );
  const isPipWebcamSpeaker = Boolean(
    (config.facecamDetected &&
      (config.autoDetected === false || p1FaceInsideCam || hasCompactPipPerson1)) ||
      (interval.contentFitContain && hasCompactPipPerson1)
  );
  const useGlobalWebcamForSpeaker = Boolean(
    config.facecamDetected &&
      (config.autoDetected === false ||
        config.manualOverrides?.webcam ||
        p1FaceInsideCam ||
        !hasCompactPipPerson1)
  );
  const speakerTopRoi = isPipWebcamSpeaker
    ? useGlobalWebcamForSpeaker
      ? config.autoDetected === false || config.manualOverrides?.webcam
        ? webcamRoi
        : mergeOverride(webcamRoi, config.manualOverrides?.person1)
      : mergeOverride(person1Roi, config.manualOverrides?.webcam)
    : person1Roi;

  const wideMidX = clamp(((person1Roi.faceCx ?? 0.3) + (person2Roi.faceCx ?? 0.7)) / 2, 0.25, 0.75);

  return frame.cells.map((cell, idx) => {
    let roi: Partial<SmartLayoutRegionAdjustment> = contentRoi;
    let keepWithinRoi = false;

    if (cell.id === 'webcam') {
      roi = webcamRoi;
      keepWithinRoi = mode === 'camera_full' ? config.facecamDetected !== false : true;
    } else if (cell.id === 'person1') {
      if (mode === 'speaker_content') {
        roi = speakerTopRoi;
        keepWithinRoi = isPipWebcamSpeaker;
      } else if (mode === 'single_speaker' && !interval.regions?.person1) {
        roi = mergeOverride(
          {
            x: 0,
            y: 0,
            width: 1,
            height: 1,
            faceCx: interval.focus?.x ?? 0.5,
            faceCy: interval.focus?.y ?? 0.42,
            faceHeight: 0.24,
            zoom: 1,
          },
          config.manualOverrides?.person1
        );
      } else {
        roi = person1Roi;
      }
    } else if (cell.id === 'person2') {
      roi = person2Roi;
    } else if (cell.id === 'person3') {
      roi = person3Roi;
    } else if (cell.id === 'person4') {
      roi = person4Roi;
    } else if (cell.id === 'wide') {
      roi = {
        x: clamp(wideMidX - 0.45, 0, 0.1),
        y: 0.05,
        width: 0.9,
        height: 0.9,
      };
    } else if (idx === 0 && mode === 'single_speaker') {
      roi = person1Roi;
    }

    return {
      id: cell.id,
      label: cell.label,
      roi,
      keepWithinRoi,
      ...(cell.fitContain ? { fitContain: true, fixedCrop: cell.crop } : {}),
    };
  });
}
