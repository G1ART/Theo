import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

const root = process.cwd();

(async () => {
  const { messages } = await import("../src/lib/i18n/messages");
  for (const locale of ["en", "ko"] as const) {
    for (const [key, value] of Object.entries(messages[locale])) {
      assert.equal(String(value).includes("작품선"), false, `${locale} ${key}`);
    }
  }
  assert.equal(messages.ko["boards.pdf.open"], "셀렉션 PDF");
  assert.equal(messages.ko["boards.pdf.title"], "셀렉션 PDF");
  assert.equal(messages.ko["boards.pdf.issuePrice"], "이번 셀렉션의 USD 가격");
  assert.equal(messages.en["boards.pdf.open"], "Export selection");
  assert.equal(messages.en["boards.pdf.title"], "Selection PDF");
  assert.equal(/artwork pdf/i.test(messages.en["boards.pdf.open"]), false);
  assert.equal(/artwork pdf/i.test(messages.en["boards.pdf.title"]), false);

  const geometry = await import("../src/lib/selectionPdf/geometry");
  const money = await import("../src/lib/selectionPdf/money");
  const caption = await import("../src/lib/selectionPdf/caption");
  const order = await import("../src/lib/selectionPdf/order");
  const assemble = await import("../src/lib/selectionPdf/assemble");
  const render = await import("../src/lib/selectionPdf/render");

  assert.equal(geometry.plateMm("a4").width, 168);
  assert.ok(Math.abs(geometry.plateMm("a4").height - 172.2) < 1e-9);
  assert.ok(Math.abs(geometry.plateMm("letter").width - 173.9) < 1e-9);
  assert.ok(Math.abs(geometry.plateMm("letter").height - 154.6) < 1e-9);

  const single = geometry.captionMetrics({ title: 1, artist: 1, medium: 1, dimensions: 1 });
  assert.equal(single.titleFromBottom, 76);
  assert.equal(single.yearLabelFromBottom, 80.65);
  assert.equal(single.yearValueFromBottom, 75.65);
  assert.equal(single.artistFromBottom, 67.1);
  assert.equal(single.mediumFromBottom, 60.6);
  assert.equal(single.dimensionsFromBottom, 54.2);
  assert.equal(single.priceFromBottom, 42.9);
  assert.equal(single.imageBottomFromBottom, 89.8);
  const header = geometry.headerMetrics(1, 1);
  assert.equal(header.koFromTop[0], 15.2);
  assert.equal(header.enFromTop[0], 20.8);
  assert.equal(header.ruleFromTop, 25.1);
  assert.equal(header.imageTopFromTop, 35);

  const wrappedTitle = geometry.captionMetrics({ title: 2, artist: 1, medium: 1, dimensions: 1 });
  assert.equal(wrappedTitle.titleFromBottom, 76 + 7.55);
  assert.equal(wrappedTitle.artistFromBottom, 67.1);
  assert.equal(wrappedTitle.priceFromBottom, 42.9);
  assert.equal(wrappedTitle.imageBottomFromBottom, 76 + 7.55 + 13.8);

  const wrappedMedium = geometry.captionMetrics({ title: 1, artist: 1, medium: 2, dimensions: 1 });
  assert.equal(wrappedMedium.mediumFromBottom, 60.6 + 5.45);
  assert.equal(wrappedMedium.artistFromBottom, 67.1 + 5.45);
  assert.equal(wrappedMedium.titleFromBottom, 76 + 5.45);
  assert.equal(wrappedMedium.dimensionsFromBottom, 54.2);
  assert.equal(wrappedMedium.priceFromBottom, 42.9);

  const plates = [
    { w: 1610, h: 2027, x: 36.843, y: 90.09, dw: 136.313, dh: 171.619 },
    { w: 1718, h: 1711, x: 32.271, y: 100.8, dw: 145.457, dh: 144.865 },
    { w: 2160, h: 1773, x: 21, y: 100.8, dw: 168, dh: 137.9 },
  ];
  for (const plate of plates) {
    const placed = geometry.placeImage({
      pageWidthMm: 210,
      pageHeightMm: 297,
      srcW: plate.w,
      srcH: plate.h,
      imageTopFromTopMm: 35,
      imageBottomFromBottomMm: 89.8,
      enlarge: false,
    });
    assert.ok(Math.abs(placed.xMm - plate.x) < 0.02, `x ${placed.xMm}`);
    assert.ok(Math.abs(placed.yMm - plate.y) < 0.02, `y ${placed.yMm}`);
    assert.ok(Math.abs(placed.wMm - plate.dw) < 0.02, `w ${placed.wMm}`);
    assert.ok(Math.abs(placed.hMm - plate.dh) < 0.02, `h ${placed.hMm}`);
  }
  assert.equal(geometry.pageLabel(1, 3), "01 / 03");
  assert.equal(geometry.pageLabel(61, 61), "61 / 61");

  const day = money.issueDay(new Date("2026-12-01T15:00:00Z"), "Asia/Seoul");
  assert.equal(day, "2026-12-02");
  const window = money.fxWindow("2026-12-01");
  assert.equal(window.start, "2026-11-01");
  assert.equal(window.end, "2026-11-30");
  assert.equal(window.days.length, 30);
  assert.equal(window.days.includes("2026-12-01"), false);
  const usd = new Map<string, number>([["2026-11-03", 1.1], ["2026-11-04", 1.2], ["2026-11-05", 9]]);
  const krw = new Map<string, number>([["2026-11-03", 1100], ["2026-11-06", 1400]]);
  const aligned = money.alignEcb(usd, krw, window.days);
  assert.deepEqual(aligned.map((row) => row.date), ["2026-11-03"]);
  const sum = 28143.920665;
  const observations = Array.from({ length: 21 }, (_, index) => ({
    date: window.days[index],
    usdPerEur: 1,
    krwPerEur: index === 0 ? sum - 20 * 1340 : 1340,
  }));
  const average = money.averageKrwPerUsd(observations, window.days);
  assert.ok(average);
  assert.equal(average.count, 21);
  assert.equal(Math.round(5000 * average.rate), 6700933);
  assert.equal(money.formatFxRate(average.rate), "1,340.19");
  assert.equal(money.formatUsd(5000), "5,000");
  assert.equal(money.formatUsd(5000.5), "5,000.50");
  assert.equal(money.formatKrw(6700933.491), "6,700,933");
  const note = money.fxNote({ rate: average.rate, count: 21, start: window.start, end: window.end });
  const printed = money.printPrice({
    shareable: { kind: "usd", usd: 5000 },
    includeKrw: true,
    fx: note,
    issueUsd: 1,
    allowIssuePrice: true,
  });
  assert.equal(printed.text, "5,000 (약 / approx. KRW 6,700,933)");
  assert.equal(money.printPrice({
    shareable: { kind: "krw", krw: 5000 },
    includeKrw: false,
    fx: note,
    issueUsd: null,
    allowIssuePrice: false,
  }).text, `≈ ${money.formatUsd(5000 / average.rate)}`);
  assert.equal(money.issuedUsd({ kind: "usd", usd: 10 }, 99, true), null);
  assert.equal(money.issuedUsd({ kind: "blank" }, 99, false), null);
  assert.equal(money.issuedUsd({ kind: "blank" }, 99, true), 99);
  assert.equal(money.shareablePrice({
    gated: true,
    pricingMode: "fixed",
    isPricePublic: true,
    amount: 999999,
    currency: "USD",
  }).kind, "blank");
  assert.equal(money.shareablePrice({
    gated: false,
    pricingMode: "fixed",
    isPricePublic: false,
    amount: 999999,
    currency: "USD",
  }).kind, "blank");
  assert.deepEqual(money.shareablePrice({
    gated: false,
    pricingMode: "fixed",
    isPricePublic: true,
    amount: 0,
    currency: "USD",
  }), { kind: "usd", usd: 0 });
  assert.equal(money.shareablePrice({
    gated: false,
    pricingMode: "inquire",
    isPricePublic: true,
    amount: 10,
    currency: "USD",
  }).kind, "blank");

  const csv = "KEY,TIME_PERIOD,OBS_VALUE\nX,2026-11-03,1.5\nX,2026-11-03,9\nX,,\n";
  const parsed = money.parseEcbCsv(csv);
  assert.equal(parsed.get("2026-11-03"), 1.5);
  assert.equal(parsed.size, 1);

  assert.equal(
    caption.dimensionCaption({ size: "26x20", sizeUnit: "in", widthCm: 66.04, heightCm: 50.8, dimsConfirmedAt: null }).text,
    "66 × 50.8 cm (26 × 20 in)",
  );
  assert.equal(
    caption.dimensionCaption({ size: "12x12", sizeUnit: "in" }).text,
    "30.5 × 30.5 cm (12 × 12 in)",
  );
  assert.equal(
    caption.dimensionCaption({ size: "40x50", sizeUnit: "in" }).text,
    "101.6 × 127 cm (40 × 50 in)",
  );
  const gardenArea = caption.dimensionCaption({ size: "26x20", sizeUnit: "in" }).areaCm2;
  assert.ok(gardenArea != null && Math.abs(gardenArea - 66.04 * 50.8) < 1e-6);
  const confirmed = caption.dimensionCaption({
    size: "26x20",
    sizeUnit: "in",
    widthCm: 50.8,
    heightCm: 66.04,
    dimsConfirmedAt: "2026-01-01",
  });
  assert.equal(confirmed.text?.startsWith("66 × 50.8 cm"), true);
  assert.equal(caption.dimensionCaption({ size: "91x72" }).unclear, true);
  assert.equal(caption.dimensionCaption({ size: "91x72" }).areaCm2, null);

  assert.equal(caption.mediumLine({ mediumEn: "Mixed media on wood panel" }).text, "목재 패널에 혼합재료 / Mixed media on wood panel");
  assert.equal(caption.mediumLine({ mediumEn: "Acrylic on canvas" }).text, "캔버스에 아크릴 / Acrylic on canvas");
  assert.equal(caption.mediumLine({ mediumEn: "Mixed Media" }).text, "혼합재료 (지지체 미기재) / Mixed media (support not specified)");
  assert.equal(caption.mediumLine({ mediumEn: "Mixed media on panel" }).text, "패널에 혼합재료 / Mixed media on panel");
  assert.equal(caption.supportTag("woodcut on paper"), null);
  assert.equal(caption.mediumLine({ mediumKo: "캔버스에 유채", mediumEn: "Oil on wood panel" }).warning, "conflict");
  assert.equal(caption.mediumLine({ mediumKo: "캔버스에 유채", mediumEn: "Oil on wood panel" }).text, caption.MEDIUM_UNSPECIFIED);
  assert.equal(caption.mediumLine({ legacy: "16x12" }).warning, "sizeOnly");
  assert.equal(caption.originalTitle({ title: "Romance 2204", title_ko: "로맨스", title_en: "Romance 2204" }), "Romance 2204");
  assert.equal(caption.artistLine("현혜명", "Hei Myung Hyun").text, "현혜명 / Hei Myung Hyun");
  assert.equal(caption.artistLine("G1.ART", "G1.ART").text, "G1.ART");
  assert.equal(caption.selectionDisplayName("현혜명 작품선"), "현혜명 셀렉션");
  assert.equal(caption.selectionPdfFilename("현혜명 작품선", "a4"), "현혜명_셀렉션_A4.pdf");
  assert.equal(caption.selectionPdfFilename("현혜명 작품선", "letter"), "현혜명_셀렉션_US_Letter.pdf");
  assert.equal(caption.selectionPdfFilename("현혜명 셀렉션", "a4").includes("작품선"), false);
  assert.equal(caption.artworkUrl("abc", "private"), null);
  assert.equal(caption.artworkUrl("abc", "public"), "https://www.withtheo.art/artwork/abc");

  const ranked = order.sortWorks(
    [
      { id: "a", year: 2022, areaCm2: 10, selectionIndex: 0 },
      { id: "b", year: null, areaCm2: 1, selectionIndex: 1 },
      { id: "c", year: 1995, areaCm2: null, selectionIndex: 2 },
      { id: "d", year: 1995, areaCm2: 4, selectionIndex: 3 },
    ],
    "yearDesc",
  );
  assert.deepEqual(ranked.map((row) => row.id), ["a", "c", "d", "b"]);
  const byArea = order.sortWorks(
    [
      { id: "a", year: 1, areaCm2: 2000, selectionIndex: 2 },
      { id: "b", year: 1, areaCm2: 144, selectionIndex: 0 },
      { id: "c", year: 1, areaCm2: null, selectionIndex: 1 },
    ],
    "areaAsc",
  );
  assert.deepEqual(byArea.map((row) => row.id), ["b", "a", "c"]);
  const many = Array.from({ length: 61 }, (_, index) => `id-${index}`);
  assert.equal(order.resolveArtworkIds(many, null).ids.length, 61);
  const partial = order.resolveArtworkIds(["a", "b", "c", "d", "e"], ["c", "a", "c", "nope"]);
  assert.deepEqual(partial.ids, ["c", "a"]);
  assert.deepEqual(partial.foreign, ["nope"]);

  const gated = assemble.planWork({
    id: "w1",
    title: "Secret",
    titleKo: null,
    titleEn: null,
    year: 1995,
    medium: "Acrylic on canvas",
    mediumKo: null,
    mediumEn: "Acrylic on canvas",
    size: "12x12",
    sizeUnit: "in",
    widthCm: null,
    heightCm: null,
    depthCm: null,
    dimsConfirmedAt: null,
    visibility: "public",
    artistId: "artist",
    viewerFields: {
      pricing_mode: "fixed",
      is_price_public: false,
      price_input_amount: 999999,
      price_input_currency: "USD",
      price_usd: 999999,
    },
    images: [{ storage_path: "works/display.jpg", sort_order: 0, original_storage_path: "original/camera.jpg" }],
    artistKo: "현혜명",
    artistEn: "Hei Myung Hyun",
  }, "w1", 0);
  assert.equal(gated.publicAmount, null);
  assert.equal(gated.shareable, "blank");
  assert.equal(gated.imagePath, "works/display.jpg");
  assert.equal(JSON.stringify(gated).includes("999999"), false);

  const ordered = assemble.orderedSelection([
    { artworkId: null, exhibitionId: "ex", position: 0, createdAt: "2020-01-01" },
    { artworkId: "b", exhibitionId: null, position: 2, createdAt: "2020-01-01" },
    { artworkId: "a", exhibitionId: null, position: 1, createdAt: "2020-01-02" },
    { artworkId: "a", exhibitionId: null, position: 1, createdAt: "2020-01-01" },
  ]);
  assert.deepEqual(ordered.artworkIds, ["a", "b"]);
  assert.equal(ordered.exhibitionCount, 1);

  const regular = new Uint8Array(readFileSync(path.join(root, "src/lib/selectionPdf/fonts/NotoSansKR-Regular.ttf")));
  const medium = new Uint8Array(readFileSync(path.join(root, "src/lib/selectionPdf/fonts/NotoSansKR-Medium.ttf")));
  const logo = new Uint8Array(readFileSync(path.join(root, "public/theo-logo.png")));
  const jpeg = async (width: number, height: number) =>
    new Uint8Array(await sharp({
      create: { width, height, channels: 3, background: { r: 180, g: 170, b: 160 } },
    }).jpeg({ quality: 40 }).toBuffer());
  const images = await Promise.all(plates.map((plate) => jpeg(plate.w, plate.h)));
  const works = [
    ["Romance Garden", "1995", "16026d51-08b0-4f7c-a607-9a66f65aa071", "목재 패널에 혼합재료 / Mixed media on wood panel", "66 × 50.8 cm (26 × 20 in)"],
    ["Roses (Yellow Dot)", "1997", "5787fcc3-2cf7-430e-9d28-7752aba99ffa", "캔버스에 아크릴 / Acrylic on canvas", "30.5 × 30.5 cm (12 × 12 in)"],
    ["Romance 2204", "2022", "86d3ac30-50b5-435c-a8e2-9b52ea6fc323", "혼합재료 (지지체 미기재) / Mixed media (support not specified)", "101.6 × 127 cm (40 × 50 in)"],
  ] as const;
  const built = await render.renderSelectionPdf({
    paper: "a4",
    selectionKo: "현혜명 작품선",
    selectionEn: "Selected Works by Hei Myung Hyun",
    issuerKo: "지원닷아트",
    issuerEn: "G1.ART",
    issuerUrl: "https://www.g-1.art/",
    regularFont: regular,
    mediumFont: medium,
    logoPng: logo,
    works: works.map((work, index) => ({
      id: work[2],
      title: work[0],
      yearLabel: work[1],
      artist: "현혜명 / Hei Myung Hyun",
      medium: work[3],
      dimensions: work[4],
      priceText: null,
      fxLine1: null,
      fxLine2: null,
      image: { bytes: images[index] },
      enlarge: false,
      artworkHref: `https://www.withtheo.art/artwork/${work[2]}`,
    })),
  });
  assert.equal(built.pages.length, 3);
  assert.equal(JSON.stringify(built).includes("999999"), false);

  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({ data: built.bytes, disableWorker: true } as Parameters<typeof pdfjs.getDocument>[0]).promise;
  assert.equal(doc.numPages, 3);
  const outline = await doc.getOutline();
  assert.deepEqual(outline?.map((item) => item.title), [
    "Romance Garden · 1995",
    "Roses (Yellow Dot) · 1997",
    "Romance 2204 · 2022",
  ]);
  const page = await doc.getPage(1);
  const view = page.getViewport({ scale: 1 });
  assert.ok(Math.abs(view.width - geometry.mmToPt(210)) < 0.05);
  assert.ok(Math.abs(view.height - geometry.mmToPt(297)) < 0.05);
  const text = await page.getTextContent();
  const mm = (pt: number) => (pt * 25.4) / 72;
  const lines = text.items
    .filter((item): item is typeof item & { str: string; transform: number[]; width: number } => "str" in item && item.str.length > 0)
    .map((item) => ({
      str: item.str,
      x: mm(item.transform[4]),
      baseline: mm(item.transform[5]),
      size: Math.hypot(item.transform[2], item.transform[3]) || Math.abs(item.transform[0]),
      right: mm(item.transform[4] + item.width),
    }));
  const find = (value: string) => {
    const found = lines.find((line) => line.str === value);
    assert.ok(found, value);
    return found;
  };
  const title = find("현혜명 셀렉션");
  assert.ok(Math.abs(title.x - 21) < 0.05);
  assert.ok(Math.abs(title.baseline - (297 - 15.2)) < 0.05);
  assert.ok(Math.abs(title.size - 13) < 0.05);
  const english = find("Selected Works by Hei Myung Hyun");
  assert.ok(Math.abs(english.baseline - (297 - 20.8)) < 0.05);
  const issuer = find("지원닷아트");
  assert.ok(Math.abs(issuer.right - 189) < 0.4);
  assert.ok(Math.abs(issuer.baseline - (297 - 15.2)) < 0.05);
  const workTitle = find("Romance Garden");
  assert.ok(Math.abs(workTitle.x - 21) < 0.05);
  assert.ok(Math.abs(workTitle.baseline - 76) < 0.05);
  assert.ok(Math.abs(workTitle.size - 18) < 0.05);
  const year = find("1995");
  assert.ok(Math.abs(year.baseline - 75.65) < 0.05);
  assert.ok(Math.abs(year.right - 189) < 0.4);
  const price = find("가격 (Price, USD):");
  assert.ok(Math.abs(price.baseline - 42.9) < 0.05);
  const pageNo = lines
    .filter((line) => Math.abs(line.baseline - 12.15) < 0.08)
    .sort((a, b) => a.x - b.x);
  assert.equal(pageNo.map((line) => line.str).join(""), "01 / 03");
  assert.ok(Math.abs(pageNo[pageNo.length - 1].right - 189) < 0.4);
  assert.equal(lines.some((line) => line.str.includes("999999")), false);
  assert.equal(lines.some((line) => line.str.includes("작품선")), false);

  const annotations = await page.getAnnotations();
  const widget = annotations.find((item) => item.fieldName === "price_16026d51-08b0-4f7c-a607-9a66f65aa071");
  assert.ok(widget);
  const field = widget.rect;
  const fieldMm = field.map((value: number) => mm(value));
  assert.ok(Math.abs(fieldMm[2] - fieldMm[0] - 74) < 0.15);
  const link = annotations.find((item) => item.url === "https://www.withtheo.art/artwork/16026d51-08b0-4f7c-a607-9a66f65aa071");
  assert.ok(link);
  const home = annotations.find((item) => item.url === "https://withtheo.art/");
  assert.ok(home);

  const priced = await render.renderSelectionPdf({
    paper: "letter",
    selectionKo: "현혜명 작품선",
    selectionEn: "Selected Works by Hei Myung Hyun",
    issuerKo: "지원닷아트",
    issuerEn: "G1.ART",
    issuerUrl: null,
    regularFont: regular,
    mediumFont: medium,
    logoPng: logo,
    works: [{
      id: "priced",
      title: "Romance Garden",
      yearLabel: "1995",
      artist: "현혜명 / Hei Myung Hyun",
      medium: "목재 패널에 혼합재료 / Mixed media on wood panel",
      dimensions: "66 × 50.8 cm (26 × 20 in)",
      priceText: "5,000",
      fxLine1: null,
      fxLine2: null,
      image: { bytes: images[0] },
      enlarge: false,
      artworkHref: null,
    }],
  });
  const pricedDoc = await pdfjs.getDocument({ data: priced.bytes, disableWorker: true } as Parameters<typeof pdfjs.getDocument>[0]).promise;
  const pricedPage = await pricedDoc.getPage(1);
  const pricedSize = pricedPage.getViewport({ scale: 1 });
  assert.ok(Math.abs(pricedSize.width - geometry.mmToPt(215.9)) < 0.05);
  const pricedText = await pricedPage.getTextContent();
  assert.equal(pricedText.items.some((item) => "str" in item && item.str === "5,000"), true);
  const pricedAnnots = await pricedPage.getAnnotations();
  assert.equal(pricedAnnots.some((item) => item.subtype === "Widget"), false);

  console.log("selection-pdf: ok");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
