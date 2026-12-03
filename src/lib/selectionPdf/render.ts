import fontkit from "@pdf-lib/fontkit";
import {
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFString,
  rgb,
  type PDFFont,
  type PDFPage,
} from "pdf-lib";
import {
  DIM_LABEL,
  PRICE_LABEL,
  THEO_HOME,
  YEAR_LABEL,
  footerPhrase,
  selectionDisplayName,
} from "./caption";
import {
  BODY,
  BODY_STEP_MM,
  FOOTER_BRAND_FROM_BOTTOM_MM,
  FX_LINE1_FROM_BOTTOM_MM,
  FX_LINE2_FROM_BOTTOM_MM,
  FOOTER_RULE,
  FOOTER_RULE_FROM_BOTTOM_MM,
  FOOTER_RULE_PT,
  FOOTER_TEXT_X_MM,
  FOOTER_URL_FROM_BOTTOM_MM,
  HEADER_ACCENT,
  HEADER_ACCENT_MM,
  HEADER_ACCENT_PT,
  HEADER_RULE,
  HEADER_RULE_PT,
  INK,
  LOGO_H_MM,
  LOGO_W_MM,
  LOGO_X_MM,
  LOGO_Y_MM,
  MARGIN_MM,
  MUTED,
  PAGE_NUM_FROM_BOTTOM_MM,
  PAGE_NUM_TRACKING_PT,
  THEME_LINE_FROM_BOTTOM_MM,
  THEME_LINE_SIZE,
  PAPERS,
  PRICE_FROM_BOTTOM_MM,
  PT_PER_MM,
  TITLE_STEP_MM,
  URL_TRACKING_PT,
  bodyMaxWidthMm,
  captionLabelStyle,
  captionLineBudget,
  captionMetrics,
  captionValueStyle,
  contentRightMm,
  headerMetrics,
  layoutCaptionValue,
  mediumLineStyle,
  mmToPt,
  pageLabel,
  placeImage,
  wrapLines,
  type PaperId,
} from "./geometry";

const FOOTER_URL_TEXT = "withtheo.art";
const DIM_GAP_MM = 3.2;
const FOOTER_TEXT_SIZE = 8.2;
const PAGE_NUM_SIZE = 10.6;

export type SelectionPdfImage = {
  bytes: Uint8Array;
};

export type SelectionPdfPageInput = {
  id: string;
  title: string;
  yearLabel: string;
  artist: string;
  medium: string;
  dimensions: string;
  /** Blank prints no price line and no label. */
  priceText: string | null;
  fxLine1: string | null;
  fxLine2: string | null;
  image: SelectionPdfImage;
  enlarge: boolean;
  artworkHref: string | null;
  /** One footer line on this work's page. Blank prints nothing and never adds a page. */
  themeName?: string | null;
};

export type SelectionPdfInput = {
  paper: PaperId;
  selectionKo: string;
  selectionEn: string;
  issuerKo: string;
  issuerEn: string;
  issuerUrl: string | null;
  works: SelectionPdfPageInput[];
  regularFont: Uint8Array;
  mediumFont: Uint8Array;
  logoPng: Uint8Array;
  language?: string;
  /** Phrase beside the logo on every page. Omit for the default. Blank omits the phrase. */
  footerText?: string;
};

export type RenderedPageInfo = {
  id: string;
  ppi: number;
  suggestEnlarge: boolean;
  tooTight: boolean;
};

export class SelectionImageError extends Error {
  readonly code = "image" as const;
  constructor(readonly workId: string) {
    super("image");
  }
}

export async function renderSelectionPdf(input: SelectionPdfInput): Promise<{
  bytes: Uint8Array;
  pages: RenderedPageInfo[];
}> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  // pdf-lib's subsetter writes a cmap Poppler and Preview do not draw.
  // Text still extracts, but most Hangul and Latin glyphs come out blank
  // or as scattered marks. The files on disk are already a Korean subset.
  const regular = await pdf.embedFont(input.regularFont, { subset: false });
  const medium = await pdf.embedFont(input.mediumFont, { subset: false });
  const logo = await pdf.embedPng(input.logoPng);
  const pageSize = PAPERS[input.paper];
  const right = contentRightMm(pageSize.widthMm);
  const half = (bodyMaxWidthMm(pageSize.widthMm) - 8) / 2;

  const selectionKo = selectionDisplayName(input.selectionKo);
  const selectionEn = selectionDisplayName(input.selectionEn);
  const issuerKo = selectionDisplayName(input.issuerKo);
  const issuerEn = selectionDisplayName(input.issuerEn);
  const koLines = wrapLines(selectionKo, mmToPt(half), (value) => medium.widthOfTextAtSize(value, 13));
  const enLines = wrapLines(selectionEn, mmToPt(half), (value) => regular.widthOfTextAtSize(value, 9.3));
  const issuerKoLines = wrapLines(issuerKo, mmToPt(half), (value) => medium.widthOfTextAtSize(value, 13));
  const issuerEnLines = wrapLines(issuerEn, mmToPt(half), (value) => regular.widthOfTextAtSize(value, 9.3));
  const header = headerMetrics(
    Math.max(koLines.length, issuerKoLines.length),
    Math.max(enLines.length, issuerEnLines.length),
  );

  const wrapped = input.works.map((work) => ({
    work,
    title: wrapLines(work.title, mmToPt(pageSize.widthMm - MARGIN_MM * 2 - 35), (value) =>
      medium.widthOfTextAtSize(value, 18),
    ),
    artist: wrapLines(work.artist, mmToPt(bodyMaxWidthMm(pageSize.widthMm)), (value) =>
      regular.widthOfTextAtSize(value, 10.4),
    ),
    medium: wrapLines(work.medium, mmToPt(bodyMaxWidthMm(pageSize.widthMm)), (value) =>
      regular.widthOfTextAtSize(value, mediumLineStyle.size),
    ),
    dimensions: wrapLines(work.dimensions, mmToPt(bodyMaxWidthMm(pageSize.widthMm) - 40), (value) =>
      regular.widthOfTextAtSize(value, captionValueStyle.size),
    ),
  }));
  const caption = captionMetrics({
    title: Math.max(1, ...wrapped.map((row) => row.title.length)),
    artist: Math.max(1, ...wrapped.map((row) => row.artist.length)),
    medium: Math.max(1, ...wrapped.map((row) => row.medium.length)),
    dimensions: Math.max(1, ...wrapped.map((row) => row.dimensions.length)),
  });

  const infos: RenderedPageInfo[] = [];
  const total = wrapped.length;
  const footerText = footerPhrase(input.footerText);
  const outline: { title: string; pageIndex: number }[] = [];
  const paintHeader = (page: PDFPage) => {
    drawHeader(page, {
      koLines,
      enLines,
      issuerKoLines,
      issuerEnLines,
      header,
      pageHeightMm: pageSize.heightMm,
      right,
      medium,
      regular,
      issuerUrl: input.issuerUrl,
    });
  };
  for (let index = 0; index < wrapped.length; index++) {
    const page = pdf.addPage([mmToPt(pageSize.widthMm), mmToPt(pageSize.heightMm)]);
    paintHeader(page);
    const row = wrapped[index];
    let image;
    try {
      image = await embedPlate(pdf, row.work.image.bytes);
    } catch {
      throw new SelectionImageError(row.work.id);
    }
    const placed = placeImage({
      pageWidthMm: pageSize.widthMm,
      pageHeightMm: pageSize.heightMm,
      srcW: image.width,
      srcH: image.height,
      imageTopFromTopMm: header.imageTopFromTop,
      imageBottomFromBottomMm: caption.imageBottomFromBottom,
      enlarge: row.work.enlarge,
    });
    if (!placed.tooTight && placed.wMm > 0) {
      page.drawImage(image, {
        x: mmToPt(placed.xMm),
        y: mmToPt(placed.yMm),
        width: mmToPt(placed.wMm),
        height: mmToPt(placed.hMm),
      });
    }
    infos.push({
      id: row.work.id,
      ppi: Math.round(placed.ppi),
      suggestEnlarge: placed.suggestEnlarge,
      tooTight: placed.tooTight,
    });
    drawCaption(page, {
      row,
      caption,
      right,
      medium,
      regular,
      artworkHref: row.work.artworkHref,
      priceText: row.work.priceText,
      fxLine1: row.work.fxLine1,
      fxLine2: row.work.fxLine2,
      themeName: row.work.themeName,
    });
    drawFooter(page, {
      pageHeightMm: pageSize.heightMm,
      right,
      logo,
      medium,
      regular,
      label: pageLabel(index + 1, total),
      themeName: row.work.themeName,
      footerText,
    });
    outline.push({
      title: row.work.yearLabel ? `${row.work.title} · ${row.work.yearLabel}` : row.work.title,
      pageIndex: index,
    });
  }

  addOutline(pdf, outline);
  const title = selectionDisplayName(input.selectionKo || input.selectionEn || "Theo Selection");
  pdf.setTitle(title, { showInWindowTitleBar: true });
  pdf.setLanguage(input.language === "en" ? "en-US" : "ko-KR");
  pdf.setProducer("Theo");
  pdf.setCreator("Theo");
  const bytes = await pdf.save();
  return { bytes, pages: infos };
}

async function embedPlate(pdf: PDFDocument, bytes: Uint8Array) {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8) return pdf.embedJpg(bytes);
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50) return pdf.embedPng(bytes);
  throw new Error("image");
}

function drawHeader(
  page: PDFPage,
  input: {
    koLines: string[];
    enLines: string[];
    issuerKoLines: string[];
    issuerEnLines: string[];
    header: ReturnType<typeof headerMetrics>;
    pageHeightMm: number;
    right: number;
    medium: PDFFont;
    regular: PDFFont;
    issuerUrl: string | null;
  },
) {
  const yOf = (fromTop: number) => mmToPt(input.pageHeightMm - fromTop);
  input.koLines.forEach((line, index) => {
    const fromTop = input.header.koFromTop[index];
    if (fromTop == null || !line) return;
    page.drawText(line, {
      font: input.medium,
      size: 13,
      x: mmToPt(MARGIN_MM),
      y: yOf(fromTop),
      color: rgb(INK.r, INK.g, INK.b),
    });
  });
  input.enLines.forEach((line, index) => {
    const fromTop = input.header.enFromTop[index];
    if (fromTop == null || !line) return;
    page.drawText(line, {
      font: input.regular,
      size: 9.3,
      x: mmToPt(MARGIN_MM),
      y: yOf(fromTop),
      color: rgb(MUTED.r, MUTED.g, MUTED.b),
    });
  });
  let issuerLeft = input.right;
  input.issuerKoLines.forEach((line, index) => {
    const fromTop = input.header.koFromTop[index];
    if (fromTop == null || !line) return;
    issuerLeft = Math.min(issuerLeft, drawRight(page, line, input.medium, 13, input.right, yOf(fromTop), INK, 0));
  });
  input.issuerEnLines.forEach((line, index) => {
    const fromTop = input.header.enFromTop[index];
    if (fromTop == null || !line) return;
    issuerLeft = Math.min(issuerLeft, drawRight(page, line, input.regular, 9.3, input.right, yOf(fromTop), MUTED, 0));
  });
  const ruleY = yOf(input.header.ruleFromTop);
  page.drawLine({
    start: { x: mmToPt(MARGIN_MM), y: ruleY },
    end: { x: mmToPt(input.right), y: ruleY },
    thickness: HEADER_RULE_PT,
    color: rgb(HEADER_RULE.r, HEADER_RULE.g, HEADER_RULE.b),
  });
  page.drawLine({
    start: { x: mmToPt(MARGIN_MM), y: ruleY },
    end: { x: mmToPt(MARGIN_MM + HEADER_ACCENT_MM), y: ruleY },
    thickness: HEADER_ACCENT_PT,
    color: rgb(HEADER_ACCENT.r, HEADER_ACCENT.g, HEADER_ACCENT.b),
  });
  if (input.issuerUrl && issuerLeft < input.right) {
    const top = input.header.koFromTop[0] - 4.2;
    const lastEn = input.header.enFromTop[Math.max(0, input.issuerEnLines.length - 1)] ?? input.header.enFromTop[0];
    const bottomFromTop = lastEn + 1.2;
    addLink(page, mmToPt(issuerLeft), yOf(bottomFromTop), mmToPt(input.right - issuerLeft), mmToPt(bottomFromTop - top), input.issuerUrl);
  }
}

function priceFloor(fx: boolean, theme: boolean): { mm: number; sizePt: number } {
  let floor = { mm: FOOTER_RULE_FROM_BOTTOM_MM, sizePt: 0 };
  if (theme && THEME_LINE_FROM_BOTTOM_MM > floor.mm) {
    floor = { mm: THEME_LINE_FROM_BOTTOM_MM, sizePt: THEME_LINE_SIZE };
  }
  if (fx && FX_LINE1_FROM_BOTTOM_MM > floor.mm) floor = { mm: FX_LINE1_FROM_BOTTOM_MM, sizePt: 8 };
  return floor;
}

function drawCaption(
  page: PDFPage,
  input: {
    row: {
      title: string[];
      artist: string[];
      medium: string[];
      dimensions: string[];
      work: SelectionPdfPageInput;
    };
    caption: ReturnType<typeof captionMetrics>;
    right: number;
    medium: PDFFont;
    regular: PDFFont;
    artworkHref: string | null;
    priceText: string | null;
    fxLine1: string | null;
    fxLine2: string | null;
    themeName?: string | null;
  },
) {
  const y = (fromBottom: number) => mmToPt(fromBottom);
  let titleWidth = 0;
  input.row.title.forEach((line, index) => {
    const baseline = input.caption.titleFromBottom - index * TITLE_STEP_MM;
    page.drawText(line, {
      font: input.medium,
      size: 18,
      x: mmToPt(MARGIN_MM),
      y: y(baseline),
      color: rgb(INK.r, INK.g, INK.b),
    });
    titleWidth = Math.max(titleWidth, input.medium.widthOfTextAtSize(line, 18));
  });
  drawRight(page, YEAR_LABEL, input.regular, 8, input.right, y(input.caption.yearLabelFromBottom), MUTED, 0);
  if (input.row.work.yearLabel) {
    drawRight(page, input.row.work.yearLabel, input.medium, 11.6, input.right, y(input.caption.yearValueFromBottom), INK, 0);
  }
  if (input.artworkHref && input.row.title.length > 0) {
    const top = input.caption.titleFromBottom + 6.35;
    const bottom = input.caption.titleFromBottom - (input.row.title.length - 1) * TITLE_STEP_MM - 1.06;
    addLink(page, mmToPt(MARGIN_MM), y(bottom), titleWidth, mmToPt(top - bottom), input.artworkHref);
  }
  input.row.artist.forEach((line, index) => {
    page.drawText(line, {
      font: input.regular,
      size: 10.4,
      x: mmToPt(MARGIN_MM),
      y: y(input.caption.artistFromBottom - index * BODY_STEP_MM),
      color: rgb(INK.r, INK.g, INK.b),
    });
  });
  input.row.medium.forEach((line, index) => {
    page.drawText(line, {
      font: input.regular,
      size: mediumLineStyle.size,
      x: mmToPt(MARGIN_MM),
      y: y(input.caption.mediumFromBottom - index * BODY_STEP_MM),
      color: rgb(mediumLineStyle.color.r, mediumLineStyle.color.g, mediumLineStyle.color.b),
    });
  });
  const dimBaseline = input.caption.dimensionsFromBottom;
  page.drawText(DIM_LABEL, {
    font: input.regular,
    size: captionLabelStyle.size,
    x: mmToPt(MARGIN_MM),
    y: y(dimBaseline),
    color: rgb(captionLabelStyle.color.r, captionLabelStyle.color.g, captionLabelStyle.color.b),
  });
  const dimX = MARGIN_MM + input.regular.widthOfTextAtSize(DIM_LABEL, captionLabelStyle.size) / PT_PER_MM + DIM_GAP_MM;
  input.row.dimensions.forEach((line, index) => {
    page.drawText(line, {
      font: input.regular,
      size: captionValueStyle.size,
      x: mmToPt(index === 0 ? dimX : MARGIN_MM),
      y: y(dimBaseline - index * BODY_STEP_MM),
      color: rgb(captionValueStyle.color.r, captionValueStyle.color.g, captionValueStyle.color.b),
    });
  });

  const priceClean = (input.priceText ?? "").replace(/\s+/g, " ").trim();
  if (priceClean) {
    const priceXmm = MARGIN_MM + input.regular.widthOfTextAtSize(PRICE_LABEL, captionLabelStyle.size) / PT_PER_MM + DIM_GAP_MM;
    const floor = priceFloor(Boolean(input.fxLine1), Boolean((input.themeName ?? "").trim()));
    const laid = layoutCaptionValue({
      text: priceClean,
      firstWidth: mmToPt(Math.max(1, input.right - priceXmm)),
      nextWidth: mmToPt(Math.max(1, input.right - MARGIN_MM)),
      maxLines: captionLineBudget({
        baselineMm: PRICE_FROM_BOTTOM_MM,
        stepMm: BODY_STEP_MM,
        sizePt: captionValueStyle.size,
        floorMm: floor.mm,
        floorSizePt: floor.sizePt,
      }),
      widthAt: (value, size) => input.regular.widthOfTextAtSize(value, size),
      size: captionValueStyle.size,
      minSize: 7,
    });
    if (laid.lines.length > 0) {
      page.drawText(PRICE_LABEL, {
        font: input.regular,
        size: captionLabelStyle.size,
        x: mmToPt(MARGIN_MM),
        y: y(PRICE_FROM_BOTTOM_MM),
        color: rgb(captionLabelStyle.color.r, captionLabelStyle.color.g, captionLabelStyle.color.b),
      });
      laid.lines.forEach((line, index) => {
        page.drawText(line, {
          font: input.regular,
          size: laid.size,
          x: mmToPt(index === 0 ? priceXmm : MARGIN_MM),
          y: y(PRICE_FROM_BOTTOM_MM - index * BODY_STEP_MM),
          color: rgb(captionValueStyle.color.r, captionValueStyle.color.g, captionValueStyle.color.b),
        });
      });
    }
  }
  if (input.fxLine1) {
    page.drawText(input.fxLine1, {
      font: input.regular,
      size: 8,
      x: mmToPt(MARGIN_MM),
      y: y(FX_LINE1_FROM_BOTTOM_MM),
      color: rgb(MUTED.r, MUTED.g, MUTED.b),
    });
  }
  if (input.fxLine2) {
    page.drawText(input.fxLine2, {
      font: input.regular,
      size: 8,
      x: mmToPt(MARGIN_MM),
      y: y(FX_LINE2_FROM_BOTTOM_MM),
      color: rgb(MUTED.r, MUTED.g, MUTED.b),
    });
  }
}

function drawFooter(
  page: PDFPage,
  input: {
    pageHeightMm: number;
    right: number;
    logo: Awaited<ReturnType<PDFDocument["embedPng"]>>;
    medium: PDFFont;
    regular: PDFFont;
    label: string;
    themeName?: string | null;
    footerText: string;
  },
) {
  const ruleY = mmToPt(FOOTER_RULE_FROM_BOTTOM_MM);
  page.drawLine({
    start: { x: mmToPt(MARGIN_MM), y: ruleY },
    end: { x: mmToPt(input.right), y: ruleY },
    thickness: FOOTER_RULE_PT,
    color: rgb(FOOTER_RULE.r, FOOTER_RULE.g, FOOTER_RULE.b),
  });
  page.drawImage(input.logo, {
    x: mmToPt(LOGO_X_MM),
    y: mmToPt(LOGO_Y_MM),
    width: mmToPt(LOGO_W_MM),
    height: mmToPt(LOGO_H_MM),
  });
  const pageWidth = trackedWidth(input.label, input.medium, PAGE_NUM_SIZE, PAGE_NUM_TRACKING_PT);
  const pageLeft = mmToPt(input.right) - pageWidth;
  const footerMax = pageLeft - mmToPt(2) - mmToPt(FOOTER_TEXT_X_MM);
  const footerLine = input.footerText
    ? fitLine(input.footerText, input.medium, FOOTER_TEXT_SIZE, Math.max(0, footerMax))
    : "";
  if (footerLine) {
    page.drawText(footerLine, {
      font: input.medium,
      size: FOOTER_TEXT_SIZE,
      x: mmToPt(FOOTER_TEXT_X_MM),
      y: mmToPt(FOOTER_BRAND_FROM_BOTTOM_MM),
      color: rgb(BODY.r, BODY.g, BODY.b),
    });
  }
  drawTracked(page, FOOTER_URL_TEXT, input.regular, 8, mmToPt(FOOTER_TEXT_X_MM), mmToPt(FOOTER_URL_FROM_BOTTOM_MM), MUTED, URL_TRACKING_PT);
  drawTracked(
    page,
    input.label,
    input.medium,
    PAGE_NUM_SIZE,
    pageLeft,
    mmToPt(PAGE_NUM_FROM_BOTTOM_MM),
    INK,
    PAGE_NUM_TRACKING_PT,
  );
  const logoRight = LOGO_X_MM + LOGO_W_MM;
  const textRight = footerLine
    ? FOOTER_TEXT_X_MM + input.medium.widthOfTextAtSize(footerLine, FOOTER_TEXT_SIZE) / PT_PER_MM
    : logoRight;
  const linkRight = Math.min(pageLeft / PT_PER_MM - 1, Math.max(logoRight, textRight) + 1);
  addLink(page, mmToPt(MARGIN_MM), mmToPt(9.5), mmToPt(Math.max(0, linkRight - MARGIN_MM)), mmToPt(19 - 9.5), THEO_HOME);
  const theme = fitLine(
    (input.themeName ?? "").replace(/\s+/g, " ").trim(),
    input.regular,
    THEME_LINE_SIZE,
    mmToPt(Math.max(0, input.right - MARGIN_MM)),
  );
  if (!theme) return;
  page.drawText(theme, {
    font: input.regular,
    size: THEME_LINE_SIZE,
    x: mmToPt(MARGIN_MM),
    y: mmToPt(THEME_LINE_FROM_BOTTOM_MM),
    color: rgb(MUTED.r, MUTED.g, MUTED.b),
  });
}

function fitLine(text: string, font: PDFFont, size: number, maxWidth: number): string {
  if (!text || !(maxWidth > 0)) return "";
  if (font.widthOfTextAtSize(text, size) <= maxWidth) return text;
  const ellipsis = "…";
  if (font.widthOfTextAtSize(ellipsis, size) > maxWidth) return "";
  let out = "";
  for (const ch of text) {
    const next = out + ch;
    if (font.widthOfTextAtSize(`${next}${ellipsis}`, size) > maxWidth) break;
    out = next;
  }
  return out ? `${out}${ellipsis}` : "";
}

function drawRight(
  page: PDFPage,
  text: string,
  font: PDFFont,
  size: number,
  rightMm: number,
  y: number,
  color: { r: number; g: number; b: number },
  tracking: number,
): number {
  const width = trackedWidth(text, font, size, tracking);
  const x = mmToPt(rightMm) - width;
  drawTracked(page, text, font, size, x, y, color, tracking);
  return x / PT_PER_MM;
}

function trackedWidth(text: string, font: PDFFont, size: number, tracking: number): number {
  if (!tracking) return font.widthOfTextAtSize(text, size);
  const chars = [...text];
  let width = 0;
  chars.forEach((ch, index) => {
    width += font.widthOfTextAtSize(ch, size);
    if (index < chars.length - 1) width += tracking;
  });
  return width;
}

function drawTracked(
  page: PDFPage,
  text: string,
  font: PDFFont,
  size: number,
  x: number,
  y: number,
  color: { r: number; g: number; b: number },
  tracking: number,
) {
  if (!tracking) {
    page.drawText(text, { font, size, x, y, color: rgb(color.r, color.g, color.b) });
    return;
  }
  let cursor = x;
  for (const ch of text) {
    page.drawText(ch, { font, size, x: cursor, y, color: rgb(color.r, color.g, color.b) });
    cursor += font.widthOfTextAtSize(ch, size) + tracking;
  }
}

function addLink(page: PDFPage, x: number, y: number, width: number, height: number, url: string) {
  if (!(width > 0) || !(height > 0)) return;
  const ctx = page.doc.context;
  const annot = ctx.obj({
    Type: "Annot",
    Subtype: "Link",
    Rect: [x, y, x + width, y + height],
    Border: [0, 0, 0],
    A: {
      Type: "Action",
      S: "URI",
      URI: PDFString.of(url),
    },
  });
  page.node.normalizedEntries().Annots.push(ctx.register(annot));
}

function addOutline(pdf: PDFDocument, items: { title: string; pageIndex: number }[]) {
  if (items.length === 0) return;
  const ctx = pdf.context;
  const outlinesRef = ctx.nextRef();
  const refs = items.map(() => ctx.nextRef());
  items.forEach((item, index) => {
    const dest = ctx.obj([pdf.getPage(item.pageIndex).ref, PDFName.of("Fit")]);
    const dict = ctx.obj({});
    dict.set(PDFName.of("Title"), PDFHexString.fromText(item.title));
    dict.set(PDFName.of("Parent"), outlinesRef);
    dict.set(PDFName.of("Dest"), dest);
    if (index > 0) dict.set(PDFName.of("Prev"), refs[index - 1]);
    if (index < items.length - 1) dict.set(PDFName.of("Next"), refs[index + 1]);
    ctx.assign(refs[index], dict);
  });
  const outlines = ctx.obj({});
  outlines.set(PDFName.of("Type"), PDFName.of("Outlines"));
  outlines.set(PDFName.of("First"), refs[0]);
  outlines.set(PDFName.of("Last"), refs[refs.length - 1]);
  outlines.set(PDFName.of("Count"), PDFNumber.of(items.length));
  ctx.assign(outlinesRef, outlines);
  pdf.catalog.set(PDFName.of("Outlines"), outlinesRef);
}
