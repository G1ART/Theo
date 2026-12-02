/**
 * Collector selection PDF geometry.
 *
 * Millimetres below are the baselines measured in
 * 현혜명_Theo_작품선_A4_v5.pdf (text matrix, not the ink box).
 * They match the v5 brief. Where the brief left a size unnamed
 * (footer wordmark, rule weight, logo inset) the example's number is used.
 */

export const PT_PER_MM = 72 / 25.4;

export function mmToPt(mm: number): number {
  return mm * PT_PER_MM;
}

function roundMm(mm: number): number {
  return Math.round(mm * 1000) / 1000;
}

export type PaperId = "a4" | "letter";

export const PAPERS: Record<PaperId, { widthMm: number; heightMm: number }> = {
  a4: { widthMm: 210, heightMm: 297 },
  letter: { widthMm: 215.9, heightMm: 279.4 },
};

export const MARGIN_MM = 21;
/** Title must stop this far left of the right margin, leaving the year column. */
export const YEAR_RESERVE_MM = 35;
export const HEADER_KO_FROM_TOP_MM = 15.2;
export const HEADER_EN_FROM_TOP_MM = 20.8;
export const HEADER_RULE_FROM_TOP_MM = 25.1;
export const HEADER_KO_STEP_MM = 6.2;
export const HEADER_EN_STEP_MM = 4.5;
export const HEADER_KO_TO_EN_MM = 5.6;
export const HEADER_RULE_BELOW_EN_MM = 4.3;
export const IMAGE_BELOW_RULE_MM = 9.9;
export const DEFAULT_IMAGE_TOP_MM = 35;
export const DEFAULT_IMAGE_BOTTOM_MM = 89.8;

export const TITLE_FROM_BOTTOM_MM = 76;
export const TITLE_STEP_MM = 7.55;
export const YEAR_LABEL_FROM_BOTTOM_MM = 80.65;
export const YEAR_VALUE_FROM_BOTTOM_MM = 75.65;
export const ARTIST_FROM_BOTTOM_MM = 67.1;
export const MEDIUM_FROM_BOTTOM_MM = 60.6;
export const DIM_FROM_BOTTOM_MM = 54.2;
export const BODY_STEP_MM = 5.45;
export const PRICE_FROM_BOTTOM_MM = 42.9;
export const FX_LINE1_FROM_BOTTOM_MM = 33.7;
export const FX_LINE2_FROM_BOTTOM_MM = 29.6;
export const IMAGE_ABOVE_TITLE_MM = 13.8;

export const HEADER_RULE_PT = 0.43;
export const HEADER_ACCENT_MM = 12;
export const HEADER_ACCENT_PT = 0.93;
export const FOOTER_RULE_FROM_BOTTOM_MM = 22.2;
export const FOOTER_RULE_PT = 0.42;

export const LOGO_X_MM = 20.75;
export const LOGO_Y_MM = 10.3;
export const LOGO_W_MM = 11.5;
/** 984×675 mark in public/theo-logo.png, width locked to 11.5 mm. */
export const LOGO_H_MM = (11.5 * 675) / 984;

export const FOOTER_TEXT_X_MM = 35.9;
export const FOOTER_BRAND_FROM_BOTTOM_MM = 14.95;
export const FOOTER_URL_FROM_BOTTOM_MM = 10.9;
export const PAGE_NUM_FROM_BOTTOM_MM = 12.15;
export const URL_TRACKING_PT = 0.12;
export const PAGE_NUM_TRACKING_PT = 0.1;
/** One 8 pt line above the footer rule, clear of the FX note and the page number. */
export const THEME_LINE_SIZE = 8;
export const THEME_LINE_FROM_BOTTOM_MM = 24.5;

export const PRICE_FIELD_GAP_MM = 2.6;
export const PRICE_FIELD_W_MM = 74;
/** Field bottom sits this far under the price baseline. Measured on the example. */
export const PRICE_FIELD_BELOW_MM = 1.05;
export const PRICE_FIELD_H_MM = 5.75;

export const MAX_IMAGE_LIFT_MM = 11;
/** pt per source pixel. 72/300 keeps a 300 ppi plate. */
export const PPI_CAP_PT_PER_PX = 72 / 300;

export const INK = { r: 41 / 255, g: 40 / 255, b: 36 / 255 };
export const BODY = { r: 65 / 255, g: 64 / 255, b: 61 / 255 };
export const MUTED = { r: 96 / 255, g: 93 / 255, b: 85 / 255 };
export const HEADER_RULE = { r: 166 / 255, g: 160 / 255, b: 148 / 255 };
export const HEADER_ACCENT = { r: 114 / 255, g: 106 / 255, b: 92 / 255 };
export const FOOTER_RULE = { r: 187 / 255, g: 181 / 255, b: 172 / 255 };

export function contentRightMm(pageWidthMm: number): number {
  return pageWidthMm - MARGIN_MM;
}

export function titleMaxWidthMm(pageWidthMm: number): number {
  return pageWidthMm - MARGIN_MM * 2 - YEAR_RESERVE_MM;
}

export function bodyMaxWidthMm(pageWidthMm: number): number {
  return pageWidthMm - MARGIN_MM * 2;
}

export type HeaderMetrics = {
  koFromTop: number[];
  enFromTop: number[];
  ruleFromTop: number;
  imageTopFromTop: number;
};

/** One empty language still keeps its line, so a missing English name does not pull the rule up. */
export function headerMetrics(koLines: number, enLines: number): HeaderMetrics {
  const koCount = Math.max(1, koLines);
  const enCount = Math.max(1, enLines);
  const koFromTop: number[] = [];
  for (let i = 0; i < koCount; i++) koFromTop.push(roundMm(HEADER_KO_FROM_TOP_MM + i * HEADER_KO_STEP_MM));
  const enStart = koCount === 1 ? HEADER_EN_FROM_TOP_MM : roundMm(koFromTop[koFromTop.length - 1] + HEADER_KO_TO_EN_MM);
  const enFromTop: number[] = [];
  for (let i = 0; i < enCount; i++) enFromTop.push(roundMm(enStart + i * HEADER_EN_STEP_MM));
  const ruleFromTop = koCount === 1 && enCount === 1
    ? HEADER_RULE_FROM_TOP_MM
    : roundMm(enFromTop[enFromTop.length - 1] + HEADER_RULE_BELOW_EN_MM);
  return {
    koFromTop,
    enFromTop,
    ruleFromTop,
    imageTopFromTop: koCount === 1 && enCount === 1 ? DEFAULT_IMAGE_TOP_MM : roundMm(ruleFromTop + IMAGE_BELOW_RULE_MM),
  };
}

export type CaptionMetrics = {
  titleFromBottom: number;
  yearLabelFromBottom: number;
  yearValueFromBottom: number;
  artistFromBottom: number;
  mediumFromBottom: number;
  dimensionsFromBottom: number;
  priceFromBottom: number;
  imageBottomFromBottom: number;
};

/**
 * Extra lines lift that row and every row above it.
 * The last line of a wrapped row stays on the single-line baseline
 * when nothing below it wrapped. Price does not move.
 */
export function captionMetrics(maxLines: {
  title: number;
  artist: number;
  medium: number;
  dimensions: number;
}): CaptionMetrics {
  const titleExtra = (Math.max(1, maxLines.title) - 1) * TITLE_STEP_MM;
  const artistExtra = (Math.max(1, maxLines.artist) - 1) * BODY_STEP_MM;
  const mediumExtra = (Math.max(1, maxLines.medium) - 1) * BODY_STEP_MM;
  const dimExtra = (Math.max(1, maxLines.dimensions) - 1) * BODY_STEP_MM;
  const titleFromBottom = TITLE_FROM_BOTTOM_MM + titleExtra + artistExtra + mediumExtra + dimExtra;
  const artistFromBottom = ARTIST_FROM_BOTTOM_MM + artistExtra + mediumExtra + dimExtra;
  const mediumFromBottom = MEDIUM_FROM_BOTTOM_MM + mediumExtra + dimExtra;
  const dimensionsFromBottom = DIM_FROM_BOTTOM_MM + dimExtra;
  return {
    titleFromBottom,
    yearLabelFromBottom: titleFromBottom + (YEAR_LABEL_FROM_BOTTOM_MM - TITLE_FROM_BOTTOM_MM),
    yearValueFromBottom: titleFromBottom + (YEAR_VALUE_FROM_BOTTOM_MM - TITLE_FROM_BOTTOM_MM),
    artistFromBottom,
    mediumFromBottom,
    dimensionsFromBottom,
    priceFromBottom: PRICE_FROM_BOTTOM_MM,
    imageBottomFromBottom: titleFromBottom + IMAGE_ABOVE_TITLE_MM,
  };
}

export type ImagePlacement = {
  xMm: number;
  yMm: number;
  wMm: number;
  hMm: number;
  ppi: number;
  tooTight: boolean;
  suggestEnlarge: boolean;
};

export function placeImage(input: {
  pageWidthMm: number;
  pageHeightMm: number;
  srcW: number;
  srcH: number;
  imageTopFromTopMm: number;
  imageBottomFromBottomMm: number;
  enlarge: boolean;
}): ImagePlacement {
  const areaW = input.pageWidthMm - MARGIN_MM * 2;
  const areaH = input.pageHeightMm - input.imageTopFromTopMm - input.imageBottomFromBottomMm;
  if (!(input.srcW > 0) || !(input.srcH > 0) || areaW <= 1 || areaH <= 1) {
    return {
      xMm: MARGIN_MM,
      yMm: input.imageBottomFromBottomMm,
      wMm: 0,
      hMm: 0,
      ppi: 0,
      tooTight: true,
      suggestEnlarge: false,
    };
  }
  const areaWpt = mmToPt(areaW);
  const areaHpt = mmToPt(areaH);
  const fit = Math.min(areaWpt / input.srcW, areaHpt / input.srcH);
  const scale = input.enlarge ? fit : Math.min(fit, PPI_CAP_PT_PER_PX);
  const wMm = (input.srcW * scale) / PT_PER_MM;
  const hMm = (input.srcH * scale) / PT_PER_MM;
  const lift = Math.min(Math.max(0, (areaH - hMm) / 2), MAX_IMAGE_LIFT_MM);
  const ppi = scale > 0 ? 72 / scale : 0;
  const suggestEnlarge =
    !input.enlarge &&
    fit > PPI_CAP_PT_PER_PX + 1e-6 &&
    (wMm * hMm) / (areaW * areaH) < 0.5;
  return {
    xMm: MARGIN_MM + (areaW - wMm) / 2,
    yMm: input.imageBottomFromBottomMm + lift,
    wMm,
    hMm,
    ppi,
    tooTight: false,
    suggestEnlarge,
  };
}

export function plateMm(
  paper: PaperId,
  imageBottomFromBottomMm = DEFAULT_IMAGE_BOTTOM_MM,
  imageTopFromTopMm = DEFAULT_IMAGE_TOP_MM,
): { width: number; height: number } {
  const page = PAPERS[paper];
  return {
    width: page.widthMm - MARGIN_MM * 2,
    height: page.heightMm - imageTopFromTopMm - imageBottomFromBottomMm,
  };
}

export function pageLabel(index: number, total: number): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(index)} / ${pad(total)}`;
}

export function wrapLines(text: string, maxWidth: number, widthOf: (value: string) => number): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  if (widthOf(clean) <= maxWidth) return [clean];
  const lines: string[] = [];
  let current = "";
  const pushLong = (word: string) => {
    let chunk = "";
    for (const ch of word) {
      const next = chunk + ch;
      if (widthOf(next) <= maxWidth) chunk = next;
      else {
        if (chunk) lines.push(chunk);
        chunk = ch;
      }
    }
    current = chunk;
  };
  for (const word of clean.split(" ")) {
    if (!current) {
      if (widthOf(word) <= maxWidth) current = word;
      else pushLong(word);
      continue;
    }
    const next = `${current} ${word}`;
    if (widthOf(next) <= maxWidth) current = next;
    else {
      lines.push(current);
      if (widthOf(word) <= maxWidth) current = word;
      else pushLong(word);
    }
  }
  if (current) lines.push(current);
  return lines;
}
