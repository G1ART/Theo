import { readViewerFields } from "@/lib/artworks/viewerFields";
import { pickDisplayStoragePath } from "@/lib/download/displayPath";
import {
  artistLine,
  artworkUrl,
  dimensionCaption,
  mediumLine,
  originalTitle,
  yearLabel,
  yearNumber,
} from "./caption";
import { orderSelectionItems } from "@/lib/shortlists/arrange";
import { shareablePrice, type ViewerPrice } from "./money";

export type RawSelectionItem = {
  artworkId: string | null;
  exhibitionId: string | null;
  position: number;
  createdAt: string;
  themeId?: string | null;
};

export function orderedSelection(
  items: readonly RawSelectionItem[],
  themes: readonly { id: string; position: number }[] = [],
): {
  artworkIds: string[];
  exhibitionCount: number;
} {
  const sorted = orderSelectionItems(items, themes);
  let exhibitionCount = 0;
  const artworkIds: string[] = [];
  const seen = new Set<string>();
  for (const item of sorted) {
    if (item.exhibitionId) exhibitionCount += 1;
    if (!item.artworkId || seen.has(item.artworkId)) continue;
    seen.add(item.artworkId);
    artworkIds.push(item.artworkId);
  }
  return { artworkIds, exhibitionCount };
}

export function viewerPriceFromFields(value: unknown): ViewerPrice {
  if (value == null) {
    return { gated: true, pricingMode: null, isPricePublic: null, amount: null, currency: null };
  }
  const fields = readViewerFields(value);
  if (fields.price_gate) {
    return { gated: true, pricingMode: null, isPricePublic: null, amount: null, currency: null };
  }
  return {
    gated: false,
    pricingMode: typeof fields.pricing_mode === "string" ? fields.pricing_mode : null,
    isPricePublic: fields.is_price_public === true ? true : fields.is_price_public === false ? false : null,
    amount: typeof fields.price_input_amount === "number" ? fields.price_input_amount : null,
    currency: typeof fields.price_input_currency === "string" ? fields.price_input_currency : null,
  };
}

export type ArtworkSource = {
  id: string;
  title: string | null;
  titleKo: string | null;
  titleEn: string | null;
  year: unknown;
  medium: string | null;
  mediumKo: string | null;
  mediumEn: string | null;
  size: string | null;
  sizeUnit: string | null;
  widthCm: number | null;
  heightCm: number | null;
  depthCm: number | null;
  dimsConfirmedAt: string | null;
  visibility: string | null;
  artistId: string | null;
  viewerFields: unknown;
  images: readonly {
    storage_path?: string | null;
    sort_order?: number | null;
    original_storage_path?: string | null;
  }[];
  artistKo: string | null;
  artistEn: string | null;
  artistHandle?: string | null;
};

export type PlanWork = {
  id: string;
  selectionIndex: number;
  available: boolean;
  title: string;
  year: number | null;
  yearLabel: string;
  artistKo: string;
  artistEn: string;
  artistHandle: string;
  artistLine: string;
  artistMissing: boolean;
  mediumKo: string;
  mediumEn: string;
  medium: string;
  mediumWarning: "conflict" | "sizeOnly" | "missing" | null;
  dimensions: string;
  dimensionRaw: string | null;
  dimensionUnclear: boolean;
  areaCm2: number | null;
  imagePath: string;
  visibility: string | null;
  artworkHref: string | null;
  shareable: "blank" | "usd" | "krw" | "unsupported";
  publicAmount: number | null;
  artistId: string | null;
};

export function planWork(source: ArtworkSource | null, id: string, selectionIndex: number): PlanWork {
  if (!source) {
    return {
      id,
      selectionIndex,
      available: false,
      title: "",
      year: null,
      yearLabel: "",
      artistKo: "",
      artistEn: "",
      artistHandle: "",
      artistLine: "",
      artistMissing: true,
      mediumKo: "",
      mediumEn: "",
      medium: "",
      mediumWarning: null,
      dimensions: "",
      dimensionRaw: null,
      dimensionUnclear: false,
      areaCm2: null,
      imagePath: "",
      visibility: null,
      artworkHref: null,
      shareable: "blank",
      publicAmount: null,
      artistId: null,
    };
  }
  const year = yearNumber(source.year);
  const artist = artistLine(source.artistKo, source.artistEn);
  const medium = mediumLine({
    mediumKo: source.mediumKo,
    mediumEn: source.mediumEn,
    legacy: source.medium,
    artistId: source.artistId,
    artistHandle: source.artistHandle,
    artistNameKo: source.artistKo,
  });
  const dimensions = dimensionCaption({
    size: source.size,
    sizeUnit: source.sizeUnit,
    widthCm: source.widthCm,
    heightCm: source.heightCm,
    depthCm: source.depthCm,
    dimsConfirmedAt: source.dimsConfirmedAt,
  });
  const shareable = shareablePrice(viewerPriceFromFields(source.viewerFields));
  const imagePath = pickDisplayStoragePath(source.images) ?? "";
  return {
    id,
    selectionIndex,
    available: true,
    title: originalTitle({
      title: source.title,
      title_ko: source.titleKo,
      title_en: source.titleEn,
    }),
    year,
    yearLabel: yearLabel(year),
    artistKo: (source.artistKo ?? "").trim(),
    artistEn: (source.artistEn ?? "").trim(),
    artistHandle: (source.artistHandle ?? "").trim(),
    artistLine: artist.text,
    artistMissing: artist.missingSide,
    mediumKo: medium.ko,
    mediumEn: medium.en,
    medium: medium.text,
    mediumWarning: medium.warning,
    dimensions: dimensions.text ?? "",
    dimensionRaw: dimensions.raw,
    dimensionUnclear: dimensions.unclear,
    areaCm2: dimensions.areaCm2,
    imagePath,
    visibility: source.visibility,
    artworkHref: artworkUrl(id, source.visibility),
    shareable: shareable.kind,
    publicAmount: shareable.kind === "usd" ? shareable.usd : shareable.kind === "krw" ? shareable.krw : null,
    artistId: source.artistId,
  };
}
