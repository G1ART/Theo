/**
 * Bilingual captions. The title is the registered original, once.
 * Support is translated only when the words say it. Panel is not wood.
 */

import { formatKrw, formatUsd } from "./money";

export const PRICE_LABEL = "가격 (Price, USD):";
/** Printed under the logo unless this PDF sets another phrase. */
export const SELECTION_FOOTER = "테오 셀렉션 / Theo Selection";
export const YEAR_LABEL = "제작연도 / Year";
export const DIM_LABEL = "크기 / Dimensions";
export const MEDIUM_UNSPECIFIED = "재료 미기재 / Medium not specified";
export const MIXED_NO_SUPPORT_KO = "혼합재료 (지지체 미기재)";
export const MIXED_NO_SUPPORT_EN = "Mixed media (support not specified)";

export function originalTitle(row: {
  title?: string | null;
  title_ko?: string | null;
  title_en?: string | null;
}): string {
  const title = (row.title ?? "").trim();
  if (title) return title;
  return (row.title_en ?? "").trim() || (row.title_ko ?? "").trim() || "Untitled";
}

export function yearNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "string" && /^\d{3,4}$/.test(value.trim())) return Number(value.trim());
  return null;
}

export function yearLabel(year: number | null): string {
  return year == null ? "" : String(year);
}

export function artistLine(ko: string | null | undefined, en: string | null | undefined): {
  text: string;
  missingSide: boolean;
} {
  const korean = (ko ?? "").trim();
  const english = (en ?? "").trim();
  if (korean && english) {
    if (korean.toLowerCase() === english.toLowerCase()) return { text: korean, missingSide: false };
    return { text: `${korean} / ${english}`, missingSide: false };
  }
  if (korean || english) return { text: korean || english, missingSide: true };
  return { text: "", missingSide: true };
}

type Pair = { ko: string; en: string };

const EXACT: { key: string; ko: string; en: string }[] = [
  {
    key: "mixed media on paper mounted on wood panel",
    ko: "목재 패널에 배접한 종이에 혼합재료",
    en: "Mixed media on paper mounted on wood panel",
  },
  { key: "mixed media on wood panel", ko: "목재 패널에 혼합재료", en: "Mixed media on wood panel" },
  { key: "mixed media on canvas", ko: "캔버스에 혼합재료", en: "Mixed media on canvas" },
  { key: "acrylic on canvas", ko: "캔버스에 아크릴", en: "Acrylic on canvas" },
  { key: "mixed media on panel", ko: "패널에 혼합재료", en: "Mixed media on panel" },
  { key: "mixed media on board", ko: "보드에 혼합재료", en: "Mixed media on board" },
  { key: "mixed media", ko: MIXED_NO_SUPPORT_KO, en: MIXED_NO_SUPPORT_EN },
];

const KO_TO_EN = new Map(EXACT.map((row) => [row.ko, row.en]));

function materialOf(value: string): Pair | null {
  const key = value.trim().toLowerCase();
  const table: Record<string, Pair> = {
    "mixed media": { ko: "혼합재료", en: "Mixed media" },
    acrylic: { ko: "아크릴", en: "Acrylic" },
    oil: { ko: "유채", en: "Oil" },
    watercolor: { ko: "수채", en: "Watercolor" },
    watercolour: { ko: "수채", en: "Watercolour" },
    ink: { ko: "잉크", en: "Ink" },
    gouache: { ko: "과슈", en: "Gouache" },
    charcoal: { ko: "목탄", en: "Charcoal" },
    pencil: { ko: "연필", en: "Pencil" },
    pigment: { ko: "안료", en: "Pigment" },
    pastel: { ko: "파스텔", en: "Pastel" },
  };
  return table[key] ?? null;
}

function supportOf(value: string): Pair | null {
  const key = value.trim().toLowerCase();
  if (key === "paper mounted on wood panel") {
    return { ko: "목재 패널에 배접한 종이", en: "paper mounted on wood panel" };
  }
  if (key === "wood panel") return { ko: "목재 패널", en: "wood panel" };
  if (key === "canvas") return { ko: "캔버스", en: "canvas" };
  if (key === "linen") return { ko: "린넨", en: "linen" };
  if (key === "plywood") return { ko: "합판", en: "plywood" };
  if (key === "panel") return { ko: "패널", en: "panel" };
  if (key === "board") return { ko: "보드", en: "board" };
  if (key === "paper") return { ko: "종이", en: "paper" };
  if (key === "wood") return { ko: "목재", en: "wood" };
  return null;
}

export function translateMedium(english: string): Pair | null {
  const clean = english.trim().replace(/\s+/g, " ");
  if (!clean) return null;
  const exact = EXACT.find((row) => row.key === clean.toLowerCase());
  if (exact) return { ko: exact.ko, en: exact.en };
  const split = clean.match(/^(.+?)\s+on\s+(.+)$/i);
  if (!split) return null;
  const material = materialOf(split[1]);
  const support = supportOf(split[2]);
  if (!material || !support) return null;
  return { ko: `${support.ko}에 ${material.ko}`, en: `${material.en} on ${support.en}` };
}

export type SupportTag =
  | "canvas"
  | "wood-panel"
  | "paper-on-wood-panel"
  | "plywood"
  | "linen"
  | "paper"
  | "panel"
  | "board"
  | "wood";

export function supportTag(value: string): SupportTag | null {
  const text = value.toLowerCase();
  if (/woodcut|목판화/.test(text)) return null;
  if (/paper mounted on wood panel|배접한 종이/.test(text)) return "paper-on-wood-panel";
  if (/wood panel|목재 패널/.test(text)) return "wood-panel";
  if (/plywood|합판/.test(text)) return "plywood";
  if (/canvas|캔버스/.test(text)) return "canvas";
  if (/linen|린넨/.test(text)) return "linen";
  if (/paper|종이/.test(text)) return "paper";
  if (/panel|패널/.test(text)) return "panel";
  if (/board|보드/.test(text)) return "board";
  if (/목재|\bon wood\b/.test(text)) return "wood";
  return null;
}

export function looksLikeSizeOnly(value: string): boolean {
  const text = value.trim();
  if (!text || /[가-힣]/.test(text)) return false;
  if (/\b(oil|canvas|media|acrylic|panel|paper|linen|wood|ink|pigment)\b/i.test(text)) return false;
  return /^\d/.test(text) && /[x×*]/.test(text);
}

export type MediumWarning = "conflict" | "sizeOnly" | "missing" | null;

export function mediumLine(input: {
  mediumKo?: string | null;
  mediumEn?: string | null;
  legacy?: string | null;
  overrideKo?: string | null;
  overrideEn?: string | null;
}): { text: string; warning: MediumWarning; ko: string; en: string } {
  const overrideKo = (input.overrideKo ?? "").trim();
  const overrideEn = (input.overrideEn ?? "").trim();
  if (overrideKo || overrideEn) {
    const ko = overrideKo;
    const en = overrideEn;
    const warning = ko && en && supportsConflict(ko, en) ? "conflict" : null;
    return { text: joinMedium(ko, en), warning, ko, en };
  }

  let ko = (input.mediumKo ?? "").trim();
  let en = (input.mediumEn ?? "").trim();
  const legacy = (input.legacy ?? "").trim();
  if (!ko && !en && legacy) {
    if (/[가-힣]/.test(legacy)) ko = legacy;
    else en = legacy;
  }
  if (looksLikeSizeOnly(ko) || looksLikeSizeOnly(en) || looksLikeSizeOnly(legacy)) {
    return { text: MEDIUM_UNSPECIFIED, warning: "sizeOnly", ko: "", en: "" };
  }
  if (en && !ko) {
    const translated = translateMedium(en);
    if (translated) {
      ko = translated.ko;
      en = translated.en;
    }
  } else if (ko && !en) {
    const known = KO_TO_EN.get(ko);
    if (known) en = known;
  }
  if (!ko && !en) return { text: MEDIUM_UNSPECIFIED, warning: "missing", ko: "", en: "" };
  if (ko && en && supportsConflict(ko, en)) {
    return { text: MEDIUM_UNSPECIFIED, warning: "conflict", ko: "", en: "" };
  }
  return { text: joinMedium(ko, en), warning: null, ko, en };
}

function supportsConflict(ko: string, en: string): boolean {
  const left = supportTag(ko);
  const right = supportTag(en);
  if (!left || !right) return false;
  return left !== right;
}

function joinMedium(ko: string, en: string): string {
  if (ko && en) return ko.toLowerCase() === en.toLowerCase() ? ko : `${ko} / ${en}`;
  return ko || en;
}

export type DimensionResult = {
  /** Value after the Dimensions label. Null when there is nothing to print. */
  text: string | null;
  raw: string | null;
  areaCm2: number | null;
  unclear: boolean;
};

function round1(value: number): string {
  const rounded = Math.round((value + Number.EPSILON) * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function formatRawNumber(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return round1(value);
}

function numbersIn(size: string): number[] {
  const found = size.match(/\d+(?:\.\d+)?/g);
  if (!found) return [];
  return found.map(Number).filter((value) => Number.isFinite(value));
}

function textUnit(size: string): "cm" | "in" | "both" | null {
  const inch = /(?:"|\binch(?:es)?\b|\bin\b)/i.test(size);
  const cm = /cm\b/i.test(size);
  if (inch && cm) return "both";
  if (inch) return "in";
  if (cm) return "cm";
  return null;
}

export function dimensionCaption(input: {
  size?: string | null;
  sizeUnit?: string | null;
  widthCm?: number | null;
  heightCm?: number | null;
  depthCm?: number | null;
  dimsConfirmedAt?: string | null;
  override?: string | null;
}): DimensionResult {
  const override = (input.override ?? "").trim();
  if (override) return { text: override, raw: override, areaCm2: null, unclear: false };

  const height = finite(input.heightCm);
  const width = finite(input.widthCm);
  const depth = finite(input.depthCm);
  if (input.dimsConfirmedAt && height != null && width != null) {
    const cms = [height, width];
    if (depth != null && depth > 0) cms.push(depth);
    return {
      text: `${cms.map(round1).join(" × ")} cm (${cms.map((cm) => round1(cm / 2.54)).join(" × ")} in)`,
      raw: (input.size ?? "").trim() || null,
      areaCm2: height * width,
      unclear: false,
    };
  }

  const raw = (input.size ?? "").trim();
  if (!raw) return { text: null, raw: null, areaCm2: null, unclear: false };
  const nums = numbersIn(raw);
  if (nums.length === 0 || nums.length > 3) {
    return { text: null, raw, areaCm2: null, unclear: true };
  }
  const stored = input.sizeUnit === "cm" || input.sizeUnit === "in" ? input.sizeUnit : null;
  const marked = textUnit(raw);
  if (marked === "both" || (stored && marked && stored !== marked)) {
    return { text: null, raw, areaCm2: null, unclear: true };
  }
  const unit = stored ?? (marked === "cm" || marked === "in" ? marked : null);
  if (!unit) return { text: null, raw, areaCm2: null, unclear: true };
  if (/each|각 패널|합산|\+/.test(raw)) {
    return { text: null, raw, areaCm2: null, unclear: true };
  }

  const cm = nums.map((value) => (unit === "in" ? value * 2.54 : value));
  const inches = nums.map((value) => (unit === "in" ? value : value / 2.54));
  const area = cm.length >= 2 ? cm[0] * cm[1] : null;
  return {
    text: `${cm.map(round1).join(" × ")} cm (${inches.map(formatRawNumber).join(" × ")} in)`,
    raw,
    areaCm2: area,
    unclear: false,
  };
}

function finite(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** The feature name users see. 작품선 is not a term we show. */
export function selectionDisplayName(value: string): string {
  return value.split("작품선").join("셀렉션");
}

/** One phrase for every page. A blank string prints no phrase. Omitted keeps the default. */
export function footerPhrase(value: string | null | undefined): string {
  if (typeof value !== "string") return SELECTION_FOOTER;
  return selectionDisplayName(value).replace(/\s+/g, " ").trim();
}

/** Price shown on the preparation row. Blank means the row leaves that spot empty. */
export function prepPriceText(input: {
  shareable: "blank" | "usd" | "krw" | "unsupported";
  publicAmount: number | null;
  typed?: string | null;
  canType: boolean;
}): string {
  if (input.shareable === "usd" && input.publicAmount != null && Number.isFinite(input.publicAmount)) {
    return `USD ${formatUsd(input.publicAmount)}`;
  }
  if (input.shareable === "krw" && input.publicAmount != null && Number.isFinite(input.publicAmount)) {
    return `KRW ${formatKrw(input.publicAmount)}`;
  }
  if (!input.canType || input.shareable === "usd" || input.shareable === "krw") return "";
  return (input.typed ?? "").replace(/\s+/g, " ").trim();
}

/** Year, size, medium, and price on one preparation line. Empty parts are left out. */
export function pdfPrepLine(parts: {
  year?: string | null;
  size?: string | null;
  medium?: string | null;
  price?: string | null;
}): string {
  return [parts.year, parts.size, parts.medium, parts.price]
    .map((part) => (part ?? "").replace(/\s+/g, " ").trim())
    .filter((part) => part.length > 0)
    .join(" · ");
}

export function selectionPdfFilename(title: string, paper: "a4" | "letter"): string {
  const base = selectionDisplayName(title)
    .trim()
    .replace(/\s+/g, "_")
    .replace(/[\\/:*?"<>|]+/g, "")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");
  const paperName = paper === "letter" ? "US_Letter" : "A4";
  return `${base || "selection"}_${paperName}.pdf`;
}

export const ARTWORK_PAGE = "https://www.withtheo.art/artwork";
export const THEO_HOME = "https://withtheo.art/";

export function artworkUrl(id: string, visibility: string | null | undefined): string | null {
  if (visibility !== "public") return null;
  return `${ARTWORK_PAGE}/${id}`;
}

export function httpUrl(value: string | null | undefined): string | null {
  const raw = (value ?? "").trim();
  if (!raw) return null;
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}
