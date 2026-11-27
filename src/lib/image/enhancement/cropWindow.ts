/**
 * Crop window for the rectangle warp.
 *
 * Normalized corners are in the oriented photo: the same space as the
 * `<img>` the artist drags and the JPEG sent to detection. The engine
 * must crop that oriented bitmap itself. Passing the rectangle into
 * `createImageBitmap` together with EXIF orientation has shifted the
 * sampled origin (Chrome and Safari both), so the wooden frame landed
 * in the result while the far edge of the canvas was cut.
 */

export type NormPoint = readonly [number, number];

export type CropRect = { x: number; y: number; w: number; h: number };

export type OrientedReadWindow = {
  readX: number;
  readY: number;
  readW: number;
  readH: number;
  outW: number;
  outH: number;
  scaleX: number;
  scaleY: number;
  srcW: number;
  srcH: number;
  /** Long edge of the corner box after the max-edge cap. Not the padded read. */
  cornerLongEdge: number;
};

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

/** Axis-aligned bounds of a confirmed quad. Matches the engine's old
 *  corner AABB, including the 5% minimum side. */
export function cropRectFromCorners(corners: readonly NormPoint[]): CropRect {
  const xs = corners.map((p) => clamp01(p[0]));
  const ys = corners.map((p) => clamp01(p[1]));
  const xMin = Math.min(...xs);
  const xMax = Math.max(...xs);
  const yMin = Math.min(...ys);
  const yMax = Math.max(...ys);
  return {
    x: xMin,
    y: yMin,
    w: Math.max(0.05, xMax - xMin),
    h: Math.max(0.05, yMax - yMin),
  };
}

/**
 * Pixel window to read from an already-oriented bitmap.
 * `padFraction` is the search band outside the corner box (0 when there
 * is no quad). The band stays in the buffer so a bow can be measured;
 * it is not part of the output.
 */
export function orientedReadWindow(
  crop: CropRect,
  srcW: number,
  srcH: number,
  maxLongEdge: number,
  padFraction: number,
): OrientedReadWindow {
  const cropPxX = Math.round(clamp01(crop.x) * srcW);
  const cropPxY = Math.round(clamp01(crop.y) * srcH);
  const cropPxW = Math.max(1, Math.round(Math.max(0.05, crop.w) * srcW));
  const cropPxH = Math.max(1, Math.round(Math.max(0.05, crop.h) * srcH));
  const searchMargin =
    padFraction > 0
      ? Math.max(12, Math.round(Math.min(cropPxW, cropPxH) * padFraction))
      : 0;
  const readX = Math.max(0, cropPxX - searchMargin);
  const readY = Math.max(0, cropPxY - searchMargin);
  const readR = Math.min(srcW, cropPxX + cropPxW + searchMargin);
  const readB = Math.min(srcH, cropPxY + cropPxH + searchMargin);
  const readW = Math.max(1, readR - readX);
  const readH = Math.max(1, readB - readY);
  const longestCropEdge = Math.max(cropPxW, cropPxH);
  const scale = longestCropEdge > maxLongEdge ? maxLongEdge / longestCropEdge : 1;
  const outW = Math.max(1, Math.round(readW * scale));
  const outH = Math.max(1, Math.round(readH * scale));
  return {
    readX,
    readY,
    readW,
    readH,
    outW,
    outH,
    scaleX: outW / readW,
    scaleY: outH / readH,
    srcW,
    srcH,
    cornerLongEdge: Math.max(1, Math.round(longestCropEdge * scale)),
  };
}

/** Confirmed normalized corners → pixels inside the oriented read window. */
export function bufferCornersForSourceQuad(
  corners: readonly NormPoint[],
  window: OrientedReadWindow,
): [[number, number], [number, number], [number, number], [number, number]] {
  return corners.map((p) => [
    (p[0] * window.srcW - window.readX) * window.scaleX,
    (p[1] * window.srcH - window.readY) * window.scaleY,
  ]) as [[number, number], [number, number], [number, number], [number, number]];
}
