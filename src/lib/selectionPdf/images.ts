import sharp from "sharp";
import type { PaperId } from "./geometry";
import {
  PDF_IMAGE_CONCURRENCY,
  PDF_IMAGE_TIMEOUT_MS,
  PRINT_JPEG_QUALITY,
  clampImageConcurrency,
  printImageTransform,
  printPlatePixels,
  type ImageTransform,
} from "./imageTargets";

export type FittedPlate = {
  bytes: Uint8Array;
  width: number;
  height: number;
};

export type PrintImageLoad =
  | { ok: true; images: FittedPlate[] }
  | { ok: false; id: string };

/**
 * Shrink a file into the print slot. Files already smaller than the slot stay
 * at their own pixels — we do not invent resolution.
 */
export async function fitPrintPlate(bytes: Uint8Array, paper: PaperId): Promise<FittedPlate> {
  const box = printPlatePixels(paper);
  const fitted = await sharp(Buffer.from(bytes), { failOn: "none" })
    .rotate()
    .resize({
      width: box.width,
      height: box.height,
      fit: "inside",
      withoutEnlargement: true,
    })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: PRINT_JPEG_QUALITY })
    .toBuffer({ resolveWithObject: true });
  return {
    bytes: new Uint8Array(fitted.data),
    width: fitted.info.width,
    height: fitted.info.height,
  };
}

function untilAbort<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new DOMException("aborted", "AbortError"));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new DOMException("aborted", "AbortError"));
    signal.addEventListener("abort", onAbort, { once: true });
    work.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

/**
 * Fetch print plates with a bounded pool. One rejection or timeout aborts the
 * rest and resolves; it does not wait out the remaining queue.
 * Results stay in selection order.
 */
export async function loadSelectionPrintImages(
  works: readonly { id: string; imagePath: string }[],
  paper: PaperId,
  fetchPlate: (input: {
    id: string;
    path: string;
    transform: ImageTransform;
    signal: AbortSignal;
  }) => Promise<Uint8Array>,
  options?: {
    limit?: number;
    timeoutMs?: number;
    onProgress?: (done: number, total: number, id: string) => void;
  },
): Promise<PrintImageLoad> {
  const limit = clampImageConcurrency(options?.limit ?? PDF_IMAGE_CONCURRENCY);
  const timeoutMs = options?.timeoutMs ?? PDF_IMAGE_TIMEOUT_MS;
  const transform = printImageTransform(paper);
  const images: Array<FittedPlate | undefined> = new Array(works.length);
  let next = 0;
  let failedId: string | null = null;
  let done = 0;
  const abortAll = new AbortController();

  const runOne = async (index: number): Promise<void> => {
    if (abortAll.signal.aborted) return;
    const work = works[index];
    const controller = new AbortController();
    const onParent = () => controller.abort();
    if (abortAll.signal.aborted) controller.abort();
    else abortAll.signal.addEventListener("abort", onParent, { once: true });
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const bytes = await untilAbort(
        fetchPlate({ id: work.id, path: work.imagePath, transform, signal: controller.signal }),
        controller.signal,
      );
      if (controller.signal.aborted || abortAll.signal.aborted) return;
      const fitted = await untilAbort(fitPrintPlate(bytes, paper), controller.signal);
      if (controller.signal.aborted || abortAll.signal.aborted) return;
      images[index] = fitted;
      done += 1;
      options?.onProgress?.(done, works.length, work.id);
    } catch {
      if (abortAll.signal.aborted) return;
      if (!failedId) failedId = work.id;
      abortAll.abort();
    } finally {
      clearTimeout(timer);
      abortAll.signal.removeEventListener("abort", onParent);
    }
  };

  const worker = async () => {
    while (!abortAll.signal.aborted) {
      const index = next;
      next += 1;
      if (index >= works.length) return;
      await runOne(index);
    }
  };

  const workers = Math.min(limit, works.length);
  await Promise.all(Array.from({ length: workers }, () => worker()));

  if (failedId) return { ok: false, id: failedId };
  if (images.some((image) => !image)) {
    const missing = images.findIndex((image) => !image);
    return { ok: false, id: works[missing]?.id ?? "" };
  }
  return { ok: true, images: images as FittedPlate[] };
}
