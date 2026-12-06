"use client";

import { useEffect, useState } from "react";
import {
  EXHIBITION_POSTER_SLOT_PX,
  fittedPosterSize,
  type FittedPosterBox,
} from "@/lib/exhibitions/posterFrame";

type Props = {
  src: string;
  alt: string;
  /**
   * Desktop: fit inside the old square slot without cropping.
   * Narrow screens: the picture is as wide as its column and only as tall as its file.
   */
  fitDesktopSlot?: boolean;
  priority?: boolean;
  eager?: boolean;
  onError?: () => void;
};

function useMinWidth(px: number): boolean {
  const [matches, setMatches] = useState(false);
  useEffect(() => {
    const media = window.matchMedia(`(min-width: ${px}px)`);
    const apply = () => setMatches(media.matches);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [px]);
  return matches;
}

/**
 * Exhibition poster, or the fallback view when there is no poster.
 * The element is the frame: it follows the file, so a portrait poster
 * does not sit in a wider matte and a view is not stretched to a poster shape.
 */
export function FittedExhibitionImage({
  src,
  alt,
  fitDesktopSlot = false,
  priority = false,
  eager = false,
  onError,
}: Props) {
  const wide = useMinWidth(640);
  const [box, setBox] = useState<FittedPosterBox | null>(null);

  useEffect(() => {
    setBox(null);
  }, [src]);

  function remember(img: HTMLImageElement) {
    const next = fittedPosterSize(img.naturalWidth, img.naturalHeight, EXHIBITION_POSTER_SLOT_PX);
    if (!next) return;
    setBox((prev) =>
      prev &&
      prev.width === next.width &&
      prev.height === next.height &&
      prev.aspectRatio === next.aspectRatio
        ? prev
        : next
    );
  }

  const desktop = fitDesktopSlot && wide && box;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      decoding="async"
      loading={priority || eager ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : "auto"}
      onLoad={(event) => remember(event.currentTarget)}
      onError={onError}
      className={
        fitDesktopSlot
          ? "block h-auto w-full sm:h-auto sm:w-auto sm:max-h-[200px] sm:max-w-[200px]"
          : "block h-auto w-full"
      }
      style={
        desktop && box
          ? { width: box.width, height: box.height, aspectRatio: box.aspectRatio }
          : box
            ? { aspectRatio: box.aspectRatio }
            : undefined
      }
    />
  );
}
