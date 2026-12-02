import { plateMm, type PaperId } from "./geometry";

/** Same pixels as `getArtworkImageUrl(..., "thumb")`. Screen and the PDF checklist use this, not the file. */
export const SELECTION_SCREEN_VARIANT = "thumb" as const;

const BUCKET = "artworks";

export const PDF_IMAGE_CONCURRENCY = 6;
export const PDF_IMAGE_TIMEOUT_MS = 25_000;
/** Enough for a selection of about 250 works. */
export const SELECTION_PDF_MAX_WORKS = 400;
/** Inside the 150–200 dpi print range for the A4 / Letter image slot. */
export const PRINT_DPI = 180;
export const PRINT_JPEG_QUALITY = 85;

export type ImageTransform = {
  width: number;
  height: number;
  resize: "contain";
  quality: number;
};

export function clampImageConcurrency(limit: number): number {
  if (!Number.isFinite(limit)) return PDF_IMAGE_CONCURRENCY;
  return Math.min(8, Math.max(4, Math.round(limit)));
}

export function screenImageTransform(): ImageTransform {
  return { width: 400, height: 400, resize: "contain", quality: 70 };
}

export function printPlatePixels(paper: PaperId, dpi = PRINT_DPI): { width: number; height: number; dpi: number } {
  const plate = plateMm(paper);
  return {
    width: Math.max(1, Math.round((plate.width / 25.4) * dpi)),
    height: Math.max(1, Math.round((plate.height / 25.4) * dpi)),
    dpi,
  };
}

export function printImageTransform(paper: PaperId): ImageTransform {
  const box = printPlatePixels(paper);
  return {
    width: box.width,
    height: box.height,
    resize: "contain",
    quality: PRINT_JPEG_QUALITY,
  };
}

/**
 * Screen URLs are the public thumb render. Print URLs are the authenticated
 * render at the plate size. Neither is the storage object.
 */
export function selectionImageUrl(input: {
  supabaseUrl: string;
  objectPath: string;
  use: "screen" | "print";
  paper?: PaperId;
}): string {
  const transform = input.use === "screen" ? screenImageTransform() : printImageTransform(input.paper ?? "a4");
  const access = input.use === "screen" ? "public" : "authenticated";
  const base = input.supabaseUrl.replace(/\/$/, "");
  const path = input.objectPath.replace(/^\/+/, "");
  const query = `width=${transform.width}&height=${transform.height}&resize=${transform.resize}&quality=${transform.quality}`;
  return encodeURI(`${base}/storage/v1/render/image/${access}/${BUCKET}/${path}?${query}`);
}

/** True when the fitted file touches the print box, so it was reduced rather than left alone. */
export function plateFillsSlot(width: number, height: number, paper: PaperId): boolean {
  const box = printPlatePixels(paper);
  return width >= box.width - 1 || height >= box.height - 1;
}

/**
 * A reduced plate is drawn at the same rectangle as the high-resolution file.
 * A smaller file stays on the 300 ppi cap unless the reader asked to enlarge it.
 */
export function printPlacementEnlarge(userEnlarge: boolean, width: number, height: number, paper: PaperId): boolean {
  return userEnlarge || plateFillsSlot(width, height, paper);
}
