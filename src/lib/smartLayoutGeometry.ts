import type {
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
  id: 'webcam' | 'person1' | 'person2' | 'content' | 'wide';
  label: string;
  outX: number;
  outY: number;
  outW: number;
  outH: number;
  crop: CoverCropRect;
}

export interface CompositionLayoutFrame {
  canvasWidth: number;
  canvasHeight: number;
  layoutMode: SmartLayoutIntervalMode;
  topHeight: number;
  bottomHeight: number;
  cells: CompositionCell[];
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
  const maxCoverH = srcAspect > targetAspect ? srcH : srcW / targetAspect;
  const maxCoverW = srcAspect > targetAspect ? srcH * targetAspect : srcW;

  let cropW: number;
  let cropH: number;
  let boundLeft = 0;
  let boundTop = 0;
  let boundRight = srcW;
  let boundBottom = srcH;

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

    // When zooming out slightly (< 1), permit controlled expansion into surrounding frame while holding targetAspect.
    if (zoom < 1) {
      cropW = Math.min(maxCoverW, baseW / zoom);
      cropH = cropW / targetAspect;
      if (cropH > maxCoverH) {
        cropH = maxCoverH;
        cropW = cropH * targetAspect;
      }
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
    const isFullCanvasRoi = roiW >= 0.85 && roiH >= 0.85;
    let baseH: number;
    if (isFullCanvasRoi) {
      baseH = maxCoverH;
    } else if (typeof roi.faceHeight === 'number' && roi.faceHeight > 0.02) {
      // Frame human speaker naturally so face height sits comfortably around ~26-34% of panel height.
      const facePxH = roi.faceHeight * srcH;
      const desiredRatio = targetAspect < 0.8 ? 0.25 : 0.34;
      baseH = clamp(facePxH / desiredRatio, srcH * 0.42, maxCoverH);
    } else {
      const fitW = roiW * srcW;
      const fitH = roiH * srcH;
      baseH = clamp(Math.max(fitH, fitW / targetAspect), srcH * 0.38, maxCoverH);
    }

    cropH = clamp(baseH / zoom, srcH * 0.24, maxCoverH);
    cropW = cropH * targetAspect;
    if (cropW > maxCoverW) {
      cropW = maxCoverW;
      cropH = cropW / targetAspect;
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
    const eX = clamp(Math.round(cropX / 2) * 2, 0, Math.max(0, srcEvenW - eW));
    const eY = clamp(Math.round(cropY / 2) * 2, 0, Math.max(0, srcEvenH - eH));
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

/**
 * Resolves a SmartLayout interval into pixel-accurate 9:16 composition cells and cover crops.
 * Shared by both FFmpeg export and React live video preview so preview == export 1:1.
 */
export function resolveIntervalCompositionGeometry(params: {
  config: SmartLayoutConfig;
  interval: SmartLayoutInterval;
  srcWidth: number;
  srcHeight: number;
  roundToEven?: boolean;
}): CompositionLayoutFrame {
  const { config, interval, srcWidth, srcHeight, roundToEven = false } = params;
  const canvasW = 1080;
  const canvasH = 1920;

  // Map legacy 'stacked' gracefully to webcam_gameplay or speaker_content.
  let mode: SmartLayoutIntervalMode = interval.mode;
  if (mode === 'stacked') {
    mode = config.facecamDetected === false && interval.regions?.contentRegion
      ? 'speaker_content'
      : 'webcam_gameplay';
  }

  const webcamRatio = clamp(
    interval.regions?.splitRatioTop ?? config.webcamRatio ?? 0.4,
    0.25,
    0.7
  );
  const speakerTopRatio = clamp(
    interval.regions?.splitRatioTop ?? config.speakerTopRatio ?? (mode === 'two_speakers' ? 0.55 : 0.42),
    0.3,
    mode === 'two_speakers' ? 1.0 : 0.72
  );

  const defaultCam: SmartLayoutRegionAdjustment = {
    x: config.camera.x,
    y: config.camera.y,
    width: config.camera.width,
    height: config.camera.height,
    faceCx: interval.regions?.person1?.faceCx ?? config.camera.x + config.camera.width * 0.5,
    faceCy: interval.regions?.person1?.faceCy ?? config.camera.y + config.camera.height * 0.42,
    faceHeight: interval.regions?.person1?.faceHeight ?? config.camera.height * 0.44,
    zoom: interval.regions?.person1?.zoom ?? 1,
    offsetX: interval.regions?.person1?.offsetX ?? 0,
    offsetY: interval.regions?.person1?.offsetY ?? 0,
  };

  const webcamRoi = mergeOverride(defaultCam, config.manualOverrides?.webcam);

  const p1Base: SmartLayoutRegionAdjustment = interval.regions?.person1 ?? {
    x: 0.05,
    y: 0.05,
    width: 0.45,
    height: 0.9,
    faceCx: interval.focus?.x ?? 0.3,
    faceCy: interval.focus?.y ?? 0.42,
    faceHeight: 0.24,
    zoom: 1,
  };
  const person1Roi = mergeOverride(p1Base, config.manualOverrides?.person1);

  const p2Base: SmartLayoutRegionAdjustment = interval.regions?.person2 ?? {
    x: 0.5,
    y: 0.05,
    width: 0.45,
    height: 0.9,
    faceCx: 0.7,
    faceCy: 0.42,
    faceHeight: 0.24,
    zoom: 1,
  };
  const person2Roi = mergeOverride(p2Base, config.manualOverrides?.person2);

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
    const topH = evenInt(canvasH * webcamRatio, 240);
    const botH = canvasH - topH;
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
          label: 'Gameplay',
          outX: 0,
          outY: topH,
          outW: canvasW,
          outH: botH,
          crop: computeCoverCropRect({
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
    const topH = evenInt(canvasH * speakerTopRatio, 360);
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
          label: 'Falante',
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
          id: 'content',
          label: 'Conteúdo Apresentado',
          outX: 0,
          outY: topH,
          outW: canvasW,
          outH: botH,
          crop: computeCoverCropRect({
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
    const fullSideBySide = speakerTopRatio >= 0.96;
    const topH = fullSideBySide ? canvasH : evenInt(canvasH * speakerTopRatio, 480);
    const botH = canvasH - topH;
    const halfW = canvasW / 2; // 540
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
        outW: halfW,
        outH: topH,
        crop: computeCoverCropRect({
          srcWidth,
          srcHeight,
          targetWidth: halfW,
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

  // two_speakers_content
  const topH = evenInt(canvasH * clamp(speakerTopRatio, 0.3, 0.65), 360);
  const botH = canvasH - topH;
  const halfW = canvasW / 2;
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
        outW: halfW,
        outH: topH,
        crop: computeCoverCropRect({
          srcWidth,
          srcHeight,
          targetWidth: halfW,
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
        crop: computeCoverCropRect({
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
