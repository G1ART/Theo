/**
 * Painted rectangle of an `object-fit: contain` image.
 * `getBoundingClientRect()` on the element is the layout box, which
 * includes the letterbox. Handles and pointer math have to use the
 * pixels the artist actually sees.
 */

export type BoxRect = { left: number; top: number; width: number; height: number };

export function objectContainContentRect(
  box: BoxRect,
  imageWidth: number,
  imageHeight: number,
): BoxRect {
  if (!(box.width > 0 && box.height > 0 && imageWidth > 0 && imageHeight > 0)) {
    return { left: box.left, top: box.top, width: box.width, height: box.height };
  }
  const scale = Math.min(box.width / imageWidth, box.height / imageHeight);
  const width = imageWidth * scale;
  const height = imageHeight * scale;
  return {
    left: box.left + (box.width - width) / 2,
    top: box.top + (box.height - height) / 2,
    width,
    height,
  };
}
