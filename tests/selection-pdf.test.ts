import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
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
  assert.equal(messages.ko["boards.pdf.footer"], "꼬리말");
  assert.equal(messages.en["boards.pdf.footer"], "Footer");
  assert.equal(messages.ko["boards.pdf.themes"], "테마 표시");
  assert.equal(messages.en["boards.pdf.themes"], "Show themes");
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
  assert.equal(geometry.captionValueStyle.font, "regular");
  assert.equal(geometry.captionValueStyle.size, 10.1);
  assert.equal(geometry.captionValueStyle.color, geometry.BODY);
  assert.equal(geometry.captionLabelStyle.font, "regular");
  assert.equal(geometry.captionLabelStyle.color, geometry.MUTED);
  assert.equal(geometry.mediumLineStyle.font, geometry.captionValueStyle.font);
  assert.equal(geometry.mediumLineStyle.color, geometry.captionValueStyle.color);
  assert.equal(geometry.captionLineBudget({
    baselineMm: 42.9,
    stepMm: 5.45,
    sizePt: 10.1,
    floorMm: 33.7,
    floorSizePt: 8,
  }), 1);
  assert.equal(geometry.captionLineBudget({
    baselineMm: 42.9,
    stepMm: 5.45,
    sizePt: 10.1,
    floorMm: 24.5,
    floorSizePt: 8,
  }), 3);
  const widthAt = (value: string, size: number) => value.length * size;
  assert.deepEqual(geometry.layoutCaptionValue({
    text: "5,000",
    firstWidth: 80,
    nextWidth: 120,
    maxLines: 2,
    widthAt,
    size: 10.1,
    minSize: 7,
  }), { lines: ["5,000"], size: 10.1 });
  assert.deepEqual(geometry.layoutCaptionValue({
    text: "abcdefghij",
    firstWidth: 50,
    nextWidth: 50,
    maxLines: 2,
    widthAt,
    size: 10,
    minSize: 7,
  }), { lines: ["abcde", "fghij"], size: 10 });
  const shrunk = geometry.layoutCaptionValue({
    text: "abcdefghij",
    firstWidth: 50,
    nextWidth: 50,
    maxLines: 1,
    widthAt,
    size: 10,
    minSize: 7,
  });
  assert.equal(shrunk.lines.length, 1);
  assert.ok(shrunk.size < 10);
  assert.ok(widthAt(shrunk.lines[0], shrunk.size) <= 50);
  assert.equal(caption.pdfPrepLine({
    year: "1995",
    size: "30 × 40 cm",
    medium: "아크릴",
    price: "5,000",
  }), "1995 · 30 × 40 cm · 아크릴 · 5,000");
  assert.equal(caption.pdfPrepLine({
    year: "1995",
    size: "30 × 40 cm",
    medium: "아크릴",
    price: "   ",
  }), "1995 · 30 × 40 cm · 아크릴");
  assert.equal(caption.pdfPrepLine({
    year: "1995",
    size: "30 × 40 cm",
    medium: "아크릴",
    price: "",
  }).includes("가격"), false);
  assert.equal(caption.prepPriceText({
    shareable: "blank",
    publicAmount: null,
    typed: "  ",
    canType: true,
  }), "");
  assert.equal(caption.prepPriceText({
    shareable: "blank",
    publicAmount: null,
    typed: "5,000",
    canType: true,
  }), "5,000");
  assert.equal(caption.prepPriceText({
    shareable: "usd",
    publicAmount: 5000,
    typed: "1",
    canType: true,
  }), "USD 5,000");
  assert.equal(caption.footerPhrase(undefined), caption.SELECTION_FOOTER);
  assert.equal(caption.footerPhrase("   "), "");
  assert.equal(caption.footerPhrase("갤러리 작품선"), "갤러리 셀렉션");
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
  assert.equal(geometry.THEME_LINE_SIZE, 8);
  assert.equal(geometry.THEME_LINE_FROM_BOTTOM_MM, 24.5);
  assert.ok(geometry.THEME_LINE_FROM_BOTTOM_MM > geometry.FOOTER_RULE_FROM_BOTTOM_MM + 1.5);
  assert.ok(
    geometry.THEME_LINE_FROM_BOTTOM_MM + (geometry.THEME_LINE_SIZE * 25.4) / 72
      < geometry.FX_LINE2_FROM_BOTTOM_MM - 1,
  );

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

  const unspecified = "혼합재료 (지지체 미기재) / Mixed media (support not specified)";
  const heiCanvas = "캔버스에 혼합 재료 (Mixed media on canvas)";
  const woodPanel = "목재 패널에 혼합재료 / Mixed media on wood panel";
  assert.equal(caption.mediumLine({ mediumEn: "Mixed media on wood panel" }).text, woodPanel);
  assert.equal(caption.mediumLine({ mediumEn: "Acrylic on canvas" }).text, "캔버스에 아크릴 / Acrylic on canvas");
  assert.equal(caption.mediumLine({ mediumEn: "Mixed Media" }).text, unspecified);
  assert.equal(caption.mediumLine({ mediumKo: "Mixed media" }).text, unspecified);
  assert.equal(caption.mediumLine({ mediumEn: "Mixed media on panel" }).text, "패널에 혼합재료 / Mixed media on panel");
  assert.equal(caption.mediumLine({ mediumEn: "Graphite on Paper" }).text, "종이에 흑연 / Graphite on paper");
  assert.equal(caption.mediumLine({ mediumEn: "Acrylic, mixed midea" }).text, "Acrylic, mixed midea");
  assert.equal(caption.mediumLine({}).text, "");
  assert.equal(caption.mediumLine({ mediumKo: " ", mediumEn: null, legacy: " " }).text, "");
  assert.equal(caption.mediumLine({
    mediumKo: "순지에 혼합재료".normalize("NFD"),
    mediumEn: "Mixed media on Sunji paper",
  }).text, "순지에 혼합재료 / Mixed media on Sunji paper");
  assert.equal(caption.mediumLine({
    mediumEn: "Mixed media",
    artistId: caption.HEI_MYUNG_HYUN_ID,
  }).text, heiCanvas);
  assert.equal(caption.mediumLine({
    mediumKo: "Mixed Media",
    artistHandle: "@heimyunghyun",
  }).text, heiCanvas);
  assert.equal(caption.mediumLine({
    mediumEn: "mixed media",
    artistNameKo: "현혜명",
  }).text, heiCanvas);
  assert.equal(caption.mediumLine({
    mediumKo: "혼합재료 (지지체 미기재)",
    mediumEn: "Mixed media (support not specified)",
    artistNameKo: "현혜명",
  }).text, heiCanvas);
  assert.equal(caption.mediumLine({
    mediumKo: "혼합재료 (지지체 미기재)",
    mediumEn: "Mixed media",
    artistId: caption.HEI_MYUNG_HYUN_ID,
  }).text, heiCanvas);
  assert.equal(caption.mediumLine({
    legacy: "혼합재료 (지지체 미기재)",
    artistHandle: "heimyunghyun",
  }).text, heiCanvas);
  assert.equal(caption.mediumLine({
    mediumKo: "혼합재료",
    artistNameKo: "현혜명",
  }).text, heiCanvas);
  assert.equal(caption.mediumLine({
    mediumEn: "Mixed media (support not specified)",
    artistId: caption.HEI_MYUNG_HYUN_ID,
  }).text, heiCanvas);
  assert.equal(caption.mediumLine({
    mediumKo: "Mixed media on wood panel",
    artistId: caption.HEI_MYUNG_HYUN_ID,
    artistHandle: "heimyunghyun",
    artistNameKo: "현혜명",
  }).text, woodPanel);
  assert.equal(caption.mediumLine({
    mediumKo: "목재 패널에 혼합재료",
    mediumEn: "Mixed media on wood panel",
    artistId: caption.HEI_MYUNG_HYUN_ID,
  }).text, woodPanel);
  assert.equal(caption.mediumLine({
    mediumEn: "Mixed media on canvas",
    artistNameKo: "현혜명",
  }).text, "캔버스에 혼합재료 / Mixed media on canvas");
  assert.equal(caption.mediumLine({
    mediumKo: "캔버스에 혼합 재료",
    mediumEn: "Mixed media on canvas",
    artistId: caption.HEI_MYUNG_HYUN_ID,
  }).text, heiCanvas);
  assert.equal(caption.mediumLine({
    mediumEn: "Mixed media",
    artistNameKo: "현혜명희",
  }).text, unspecified);
  assert.equal(caption.mediumLine({
    mediumEn: "Mixed media",
    artistHandle: "heimyunghyun2",
  }).text, unspecified);
  assert.equal(caption.mediumLine({
    mediumEn: "Mixed media",
    artistNameKo: "Hei Myung Hyun",
  }).text, unspecified);
  assert.equal(caption.mediumLine({
    mediumEn: "Mixed media",
    artistId: "11111111-1111-4111-8111-111111111111",
  }).text, unspecified);
  assert.equal(caption.mediumLine({
    mediumKo: "혼합재료 (지지체 미기재)",
    mediumEn: "Mixed media",
    artistNameKo: "다른작가",
  }).text, "혼합재료 (지지체 미기재) / Mixed media");
  assert.equal(caption.mediumLine({
    mediumKo: "목재 패널",
    artistId: caption.HEI_MYUNG_HYUN_ID,
  }).text, "목재 패널");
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

  const planned = (partial: {
    medium?: string | null;
    mediumKo?: string | null;
    mediumEn?: string | null;
    artistId?: string | null;
    artistKo?: string | null;
    artistEn?: string | null;
    artistHandle?: string | null;
  }) => assemble.planWork({
    id: "w-medium",
    title: "Once Upon a Time",
    titleKo: null,
    titleEn: null,
    year: 1996,
    medium: partial.medium ?? null,
    mediumKo: partial.mediumKo ?? null,
    mediumEn: partial.mediumEn ?? null,
    size: "16x16",
    sizeUnit: "in",
    widthCm: null,
    heightCm: null,
    depthCm: null,
    dimsConfirmedAt: null,
    visibility: "public",
    artistId: partial.artistId ?? null,
    viewerFields: null,
    images: [],
    artistKo: partial.artistKo ?? null,
    artistEn: partial.artistEn ?? null,
    artistHandle: partial.artistHandle ?? null,
  }, "w-medium", 0);
  const heiStored = planned({
    medium: "Mixed media",
    mediumKo: null,
    mediumEn: "Mixed media",
    artistId: caption.HEI_MYUNG_HYUN_ID,
    artistKo: "현혜명",
    artistEn: "Hei Myung Hyun",
    artistHandle: "heimyunghyun",
  });
  assert.equal(heiStored.medium, "캔버스에 혼합 재료 (Mixed media on canvas)");
  assert.equal(caption.mediumLine({
    mediumKo: heiStored.mediumKo,
    mediumEn: heiStored.mediumEn,
    artistId: heiStored.artistId,
    artistHandle: heiStored.artistHandle,
    artistNameKo: heiStored.artistKo,
  }).text, "캔버스에 혼합 재료 (Mixed media on canvas)");
  assert.equal(planned({
    mediumKo: "혼합재료 (지지체 미기재)",
    mediumEn: "Mixed media",
    artistId: caption.HEI_MYUNG_HYUN_ID,
    artistHandle: "heimyunghyun",
    artistKo: "현혜명",
  }).medium, "캔버스에 혼합 재료 (Mixed media on canvas)");
  assert.equal(planned({
    medium: "Mixed media on wood panel",
    mediumKo: "Mixed media on wood panel",
    artistHandle: "heimyunghyun",
  }).medium, "목재 패널에 혼합재료 / Mixed media on wood panel");
  assert.equal(planned({
    medium: "Mixed media",
    mediumEn: "Mixed media",
    artistId: "22222222-2222-4222-8222-222222222222",
    artistKo: "다른작가",
    artistHandle: "other-artist",
  }).medium, "혼합재료 (지지체 미기재) / Mixed media (support not specified)");
  assert.equal(planned({ medium: null, mediumKo: null, mediumEn: null }).medium, "");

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
  assert.equal(lines.some((line) => line.str.includes("가격")), false);
  const pageNo = lines
    .filter((line) => Math.abs(line.baseline - 12.15) < 0.08)
    .sort((a, b) => a.x - b.x);
  assert.equal(pageNo.map((line) => line.str).join(""), "01 / 03");
  assert.ok(Math.abs(pageNo[pageNo.length - 1].right - 189) < 0.4);
  assert.equal(lines.some((line) => line.str.includes("999999")), false);
  assert.equal(lines.some((line) => line.str.includes("작품선")), false);

  const annotations = await page.getAnnotations();
  assert.equal(annotations.some((item) => item.subtype === "Widget"), false);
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
  const pricedLines = pricedText.items
    .filter((item): item is typeof item & { str: string; transform: number[]; width: number; fontName: string } => "str" in item && item.str.length > 0)
    .map((item) => ({
      str: item.str,
      baseline: mm(item.transform[5]),
      size: Math.hypot(item.transform[2], item.transform[3]) || Math.abs(item.transform[0]),
      right: mm(item.transform[4] + item.width),
      fontName: item.fontName,
    }));
  const pricedFind = (value: string) => {
    const found = pricedLines.find((line) => line.str === value);
    assert.ok(found, value);
    return found;
  };
  const pricedAmount = pricedFind("5,000");
  const pricedLabel = pricedFind("가격 (Price, USD):");
  const pricedDim = pricedFind("66 × 50.8 cm (26 × 20 in)");
  const pricedMedium = pricedFind("목재 패널에 혼합재료 / Mixed media on wood panel");
  const pricedSizeLabel = pricedFind("크기 / Dimensions");
  assert.ok(Math.abs(pricedAmount.size - pricedDim.size) < 0.05);
  assert.ok(Math.abs(pricedAmount.size - geometry.captionValueStyle.size) < 0.05);
  assert.equal(pricedAmount.fontName, pricedDim.fontName);
  assert.equal(pricedAmount.fontName, pricedMedium.fontName);
  assert.ok(Math.abs(pricedAmount.baseline - pricedLabel.baseline) < 0.05);
  assert.ok(Math.abs(pricedAmount.baseline - 42.9) < 0.05);
  assert.equal(pricedLabel.fontName, pricedSizeLabel.fontName);
  assert.ok(Math.abs(pricedLabel.size - pricedSizeLabel.size) < 0.05);
  assert.ok(pricedAmount.right <= 215.9 - 21 + 0.4);
  const pricedAnnots = await pricedPage.getAnnotations();
  assert.equal(pricedAnnots.some((item) => item.subtype === "Widget"), false);

  const longTitle =
    "땅의 노래, 130cm x 162cm, 순지에 콩테와 먹과 안료, 2026 edited, 그리고 아주 긴 제목이 연도 칸을 덮지 않아야 한다";
  const longMedium =
    "순지에 콩테와 먹과 안료 / Conte, Ink and pigments on Mulberry paper, with a second clause that wraps clear of the dimensions";
  const longCatalog = await render.renderSelectionPdf({
    paper: "a4",
    selectionKo: "정은지 개인전 2027",
    selectionEn: "Eunchi Chong Solo Exhibition 2027",
    issuerKo: "김현민",
    issuerEn: "Henry Kim",
    issuerUrl: "https://www.g-1.art/",
    regularFont: regular,
    mediumFont: medium,
    logoPng: logo,
    works: [0, 1, 2, 3].map((n) => ({
      id: `long-${n}`,
      title: n === 0 ? longTitle : ["돌이라는 별", "돌과 이끼 그리고 바람", "돌의 노래"][n - 1],
      yearLabel: "2026",
      artist: "정은지 / Eunchi Chong",
      medium: n === 2 ? "순지에 콩테와 먹과 안료" : longMedium,
      dimensions: "162 × 130 cm (63.8 × 51.2 in)",
      priceText: n === 3 ? "5,000" : null,
      fxLine1: null,
      fxLine2: null,
      image: { bytes: images[n % images.length] },
      enlarge: false,
      artworkHref: null,
    })),
  });
  assert.equal(longCatalog.pages.length, 4);
  const longBytes = Uint8Array.from(longCatalog.bytes);
  assert.ok(longBytes.byteLength > 10000);
  writeFileSync("/tmp/selection-long.pdf", longBytes);
  const manyDoc = await pdfjs.getDocument({ data: longBytes, disableWorker: true } as Parameters<typeof pdfjs.getDocument>[0]).promise;
  assert.equal(manyDoc.numPages, 4);
  const OPS = pdfjs.OPS;
  for (let pageNo = 1; pageNo <= 4; pageNo++) {
    const pg = await manyDoc.getPage(pageNo);
    const vp = pg.getViewport({ scale: 1 });
    const text = await pg.getTextContent();
    const boxes = text.items
      .filter((item): item is typeof item & { str: string; transform: number[]; width: number; height: number } =>
        "str" in item && item.str.trim().length > 0)
      .map((item) => {
        const size = Math.hypot(item.transform[2], item.transform[3]) || Math.abs(item.transform[0]);
        const x = mm(item.transform[4]);
        const baseline = mm(item.transform[5]);
        const height = mm(size);
        return {
          str: item.str,
          x,
          right: mm(item.transform[4] + item.width),
          bottom: baseline - height * 0.25,
          top: baseline + height * 0.92,
          size,
        };
      })
      .filter((box) => box.bottom > -5);
    for (const box of boxes) {
      assert.ok(box.x >= 18, `${box.str} left ${box.x}`);
      assert.ok(box.right <= 190.5, `${box.str} right ${box.right}`);
      if (box.size > 16) assert.ok(box.right <= 156, `title into year ${box.str} ${box.right}`);
    }
    for (let a = 0; a < boxes.length; a++) {
      for (let b = a + 1; b < boxes.length; b++) {
        const left = Math.max(boxes[a].x, boxes[b].x);
        const right = Math.min(boxes[a].right, boxes[b].right);
        const bottom = Math.max(boxes[a].bottom, boxes[b].bottom);
        const top = Math.min(boxes[a].top, boxes[b].top);
        if (right - left > 0.6 && top - bottom > 0.6) {
          assert.fail(`overlap p${pageNo} ${JSON.stringify(boxes[a].str)} / ${JSON.stringify(boxes[b].str)}`);
        }
      }
    }
    const ops = await pg.getOperatorList();
    let ctm = [1, 0, 0, 1, 0, 0];
    const stack: number[][] = [];
    const mul = (a: number[], b: number[]) => [
      a[0] * b[0] + a[1] * b[2],
      a[0] * b[1] + a[1] * b[3],
      a[2] * b[0] + a[3] * b[2],
      a[2] * b[1] + a[3] * b[3],
      a[4] * b[0] + a[5] * b[2] + b[4],
      a[4] * b[1] + a[5] * b[3] + b[5],
    ];
    const nameById = Object.fromEntries(Object.entries(OPS).map(([k, v]) => [v, k]));
    for (let i = 0; i < ops.fnArray.length; i++) {
      const name = nameById[ops.fnArray[i]];
      const args = ops.argsArray[i] as number[];
      if (name === "save") stack.push(ctm.slice());
      else if (name === "restore") ctm = stack.pop() ?? ctm;
      else if (name === "transform") ctm = mul(ctm, args);
      else if (name === "paintImageXObject") {
        const w = mm(Math.hypot(ctm[0], ctm[1]));
        const h = mm(Math.hypot(ctm[2], ctm[3]));
        const x = mm(ctm[4]);
        const y = mm(ctm[5]);
        if (w < 20) continue;
        assert.ok(w > 20 && h > 20, "plate missing");
        const image = { x, right: x + w, bottom: y, top: y + h };
        for (const box of boxes) {
          const left = Math.max(image.x, box.x);
          const right = Math.min(image.right, box.right);
          const bottom = Math.max(image.bottom, box.bottom);
          const top = Math.min(image.top, box.top);
          if (right - left > 1 && top - bottom > 1) {
            assert.fail(`image covers ${box.str}`);
          }
        }
      }
    }
    void vp;
  }
  execFileSync("pdftoppm", ["-png", "-r", "72", "-f", "1", "-l", "1", "/tmp/selection-long.pdf", "/tmp/selection-long"]);
  const raster = await sharp("/tmp/selection-long-1.png").raw().toBuffer({ resolveWithObject: true });
  const y0 = Math.round((10 * 72) / 25.4);
  const y1 = Math.round((28 * 72) / 25.4);
  const x0 = Math.round((18 * 72) / 25.4);
  const x1 = Math.round((90 * 72) / 25.4);
  let dark = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * raster.info.width + x) * raster.info.channels;
      if (raster.data[i] < 90) dark++;
    }
  }
  assert.ok(dark > 200, `header glyphs did not paint (${dark})`);

  const imagePlan = await import("../src/lib/selectionPdf/images");
  const imageTargets = await import("../src/lib/selectionPdf/imageTargets");

  assert.ok(imageTargets.PDF_IMAGE_CONCURRENCY >= 4 && imageTargets.PDF_IMAGE_CONCURRENCY <= 8);
  assert.equal(imageTargets.clampImageConcurrency(1), 4);
  assert.equal(imageTargets.clampImageConcurrency(6), 6);
  assert.equal(imageTargets.clampImageConcurrency(100), 8);
  assert.ok(imageTargets.SELECTION_PDF_MAX_WORKS >= 250);
  assert.equal(imageTargets.SELECTION_SCREEN_VARIANT, "thumb");
  assert.equal(imageTargets.screenImageTransform().width, 400);
  assert.equal(imageTargets.screenImageTransform().height, 400);
  assert.equal(imageTargets.screenImageTransform().quality, 70);

  for (const paper of ["a4", "letter"] as const) {
    const box = imageTargets.printPlatePixels(paper);
    const slot = geometry.plateMm(paper);
    const dpiW = box.width / (slot.width / 25.4);
    const dpiH = box.height / (slot.height / 25.4);
    assert.ok(dpiW >= 150 && dpiW <= 200, `${paper} width dpi ${dpiW}`);
    assert.ok(dpiH >= 150 && dpiH <= 200, `${paper} height dpi ${dpiH}`);
    assert.ok(box.width > imageTargets.screenImageTransform().width);
    assert.ok(box.height > imageTargets.screenImageTransform().height);
  }

  const screenUrl = imageTargets.selectionImageUrl({
    supabaseUrl: "https://proj.supabase.co",
    objectPath: "works/display.jpg",
    use: "screen",
  });
  const printUrl = imageTargets.selectionImageUrl({
    supabaseUrl: "https://proj.supabase.co",
    objectPath: "works/display.jpg",
    use: "print",
    paper: "a4",
  });
  const screenParams = new URL(screenUrl).searchParams;
  const printParams = new URL(printUrl).searchParams;
  assert.equal(screenUrl.includes("/storage/v1/object/"), false);
  assert.equal(printUrl.includes("/storage/v1/object/"), false);
  assert.ok(screenUrl.includes("/storage/v1/render/image/public/artworks/works/display.jpg"));
  assert.ok(printUrl.includes("/storage/v1/render/image/authenticated/artworks/works/display.jpg"));
  assert.equal(screenParams.get("width"), "400");
  assert.equal(screenParams.get("height"), "400");
  assert.equal(screenParams.get("quality"), "70");
  assert.equal(printParams.get("width"), String(imageTargets.printImageTransform("a4").width));
  assert.equal(printParams.get("height"), String(imageTargets.printImageTransform("a4").height));
  assert.notEqual(printParams.get("width"), screenParams.get("width"));
  assert.ok(Number(printParams.get("quality")) > Number(screenParams.get("quality")));

  const artworksSrc = readFileSync(path.join(root, "src/lib/supabase/artworks.ts"), "utf8");
  assert.match(artworksSrc, /thumb:\s*\{\s*width:\s*400,\s*height:\s*400,\s*quality:\s*70\s*\}/);
  const pageSrc = readFileSync(path.join(root, "src/app/my/shortlists/[id]/page.tsx"), "utf8");
  const panelSrc = readFileSync(path.join(root, "src/components/board/SelectionPdfPanel.tsx"), "utf8");
  assert.ok(pageSrc.includes("SELECTION_SCREEN_VARIANT"));
  assert.ok(panelSrc.includes("SELECTION_SCREEN_VARIANT"));
  assert.equal(pageSrc.includes("loadSelectionPrintImages"), false);
  assert.equal(panelSrc.includes("loadSelectionPrintImages"), false);
  const routeSrc = readFileSync(path.join(root, "src/app/api/shortlists/[id]/artwork-pdf/route.ts"), "utf8");
  const modeGate = routeSrc.indexOf('body.mode !== "pdf"');
  const loadAt = routeSrc.indexOf("await loadSelectionPrintImages");
  assert.ok(modeGate > 0 && loadAt > modeGate);
  assert.equal(routeSrc.includes(".download(work.imagePath)"), false);
  assert.ok(routeSrc.includes("{ transform }"));
  assert.ok(routeSrc.includes("printPlacementEnlarge"));
  assert.equal(routeSrc.includes("subset: true"), false);
  assert.ok(routeSrc.includes("themeLabels"));
  assert.ok(routeSrc.includes("printedThemeName"));
  assert.ok(routeSrc.includes("body.showThemes === true"));
  assert.equal(routeSrc.includes("sectionBreak"), false);
  const renderSrc = readFileSync(path.join(root, "src/lib/selectionPdf/render.ts"), "utf8");
  assert.equal(renderSrc.includes("drawSectionDivider"), false);
  assert.equal(renderSrc.includes('kind: "divider"'), false);
  assert.ok(renderSrc.includes("subset: false"));
  assert.equal(renderSrc.includes("subset: true"), false);
  assert.ok(panelSrc.includes("const [showThemes, setShowThemes] = useState(false)"));
  assert.ok(panelSrc.includes('t("boards.pdf.themes")'));
  assert.ok(panelSrc.includes("showThemes,"));
  assert.ok(panelSrc.includes('const PREP_META = "text-xs text-zinc-500"'));
  assert.ok(panelSrc.includes("className={PREP_META}"));
  assert.ok(panelSrc.includes("${PREP_META}"));
  assert.ok(panelSrc.includes("pdfPrepLine"));
  assert.equal(panelSrc.includes('t("boards.pdf.noPrice")'), false);
  assert.ok(panelSrc.includes('t("boards.pdf.footer")'));
  assert.ok(panelSrc.includes("footerText,"));
  assert.ok(routeSrc.includes("footerText"));
  assert.equal(routeSrc.includes("footer_text"), false);
  assert.ok(renderSrc.includes("captionValueStyle"));
  assert.ok(renderSrc.includes("subset: false"));

  const solid = async (width: number, height: number, color: { r: number; g: number; b: number }) =>
    new Uint8Array(await sharp({
      create: { width, height, channels: 3, background: color },
    }).jpeg({ quality: 80 }).toBuffer());
  const tiny = await solid(32, 24, { r: 180, g: 160, b: 140 });

  let releaseFirst: () => void = () => {};
  const holdFirst = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  const orderedPromise = imagePlan.loadSelectionPrintImages(
    [
      { id: "a", imagePath: "works/a.jpg" },
      { id: "b", imagePath: "works/b.jpg" },
      { id: "c", imagePath: "works/c.jpg" },
    ],
    "a4",
    async ({ id, transform, signal }) => {
      assert.equal(transform.width, imageTargets.printImageTransform("a4").width);
      assert.ok(transform.width > imageTargets.screenImageTransform().width);
      assert.equal(transform.resize, "contain");
      if (id === "a") {
        await new Promise<void>((resolve, reject) => {
          holdFirst.then(() => resolve());
          signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
        });
      }
      const color = id === "a"
        ? { r: 220, g: 10, b: 10 }
        : id === "b"
          ? { r: 10, g: 200, b: 10 }
          : { r: 10, g: 10, b: 220 };
      return solid(40, 30, color);
    },
  );
  await new Promise((resolve) => setTimeout(resolve, 30));
  releaseFirst();
  const orderedPlates = await orderedPromise;
  assert.equal(orderedPlates.ok, true);
  if (orderedPlates.ok) {
    assert.deepEqual(orderedPlates.images.map((image) => image.width), [40, 40, 40]);
    const channel = async (bytes: Uint8Array) => {
      const raw = await sharp(bytes).raw().toBuffer();
      return [raw[0], raw[1], raw[2]];
    };
    const red = await channel(orderedPlates.images[0].bytes);
    const green = await channel(orderedPlates.images[1].bytes);
    const blue = await channel(orderedPlates.images[2].bytes);
    assert.ok(red[0] > red[1] && red[0] > red[2]);
    assert.ok(green[1] > green[0] && green[1] > green[2]);
    assert.ok(blue[2] > blue[0] && blue[2] > blue[1]);
  }

  let active = 0;
  let maxActive = 0;
  let releasePool: () => void = () => {};
  const poolGate = new Promise<void>((resolve) => {
    releasePool = resolve;
  });
  const pooled = imagePlan.loadSelectionPrintImages(
    Array.from({ length: 12 }, (_, index) => ({ id: `w${index}`, imagePath: `works/${index}.jpg` })),
    "a4",
    async ({ signal }) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      try {
        await new Promise<void>((resolve, reject) => {
          poolGate.then(() => resolve());
          signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
        });
      } finally {
        active -= 1;
      }
      return tiny;
    },
    { limit: 100 },
  );
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(maxActive, 8);
  releasePool();
  const pooledResult = await pooled;
  assert.equal(pooledResult.ok, true);
  if (pooledResult.ok) assert.equal(pooledResult.images.length, 12);

  const startedFail = Date.now();
  const failedOne = await imagePlan.loadSelectionPrintImages(
    [
      { id: "ok", imagePath: "works/ok.jpg" },
      { id: "hang", imagePath: "works/hang.jpg" },
      { id: "later", imagePath: "works/later.jpg" },
    ],
    "a4",
    async ({ id, signal }) => {
      if (id === "hang") throw new Error("decode");
      if (id === "later") {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, 5_000);
          signal.addEventListener("abort", () => {
            clearTimeout(timer);
            reject(new DOMException("aborted", "AbortError"));
          }, { once: true });
        });
      }
      return tiny;
    },
  );
  assert.equal(failedOne.ok, false);
  if (!failedOne.ok) assert.equal(failedOne.id, "hang");
  assert.ok(Date.now() - startedFail < 1500, `failure waited ${Date.now() - startedFail}ms`);

  const startedTimeout = Date.now();
  const timedOut = await imagePlan.loadSelectionPrintImages(
    [
      { id: "stuck", imagePath: "works/stuck.jpg" },
      { id: "next", imagePath: "works/next.jpg" },
    ],
    "a4",
    ({ signal }) => new Promise<Uint8Array>((_, reject) => {
      signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
    }),
    { timeoutMs: 80 },
  );
  assert.equal(timedOut.ok, false);
  assert.ok(Date.now() - startedTimeout < 1500, `timeout waited ${Date.now() - startedTimeout}ms`);

  const source = await solid(3200, 4000, { r: 90, g: 110, b: 140 });
  const fitted = await imagePlan.fitPrintPlate(source, "a4");
  const printBox = imageTargets.printPlatePixels("a4");
  assert.ok(fitted.width <= printBox.width);
  assert.ok(fitted.height <= printBox.height);
  assert.ok(fitted.width < 3200 && fitted.height < 4000);
  assert.equal(fitted.bytes[0], 0xff);
  assert.equal(fitted.bytes[1], 0xd8);
  assert.equal(imageTargets.plateFillsSlot(fitted.width, fitted.height, "a4"), true);
  const highRes = geometry.placeImage({
    pageWidthMm: 210,
    pageHeightMm: 297,
    srcW: 3200,
    srcH: 4000,
    imageTopFromTopMm: 35,
    imageBottomFromBottomMm: 89.8,
    enlarge: false,
  });
  const printedPlacement = geometry.placeImage({
    pageWidthMm: 210,
    pageHeightMm: 297,
    srcW: fitted.width,
    srcH: fitted.height,
    imageTopFromTopMm: 35,
    imageBottomFromBottomMm: 89.8,
    enlarge: imageTargets.printPlacementEnlarge(false, fitted.width, fitted.height, "a4"),
  });
  assert.ok(Math.abs(printedPlacement.wMm - highRes.wMm) < 0.2);
  assert.ok(Math.abs(printedPlacement.hMm - highRes.hMm) < 0.2);
  assert.ok(printedPlacement.ppi >= 150 && printedPlacement.ppi <= 200, `printed ppi ${printedPlacement.ppi}`);

  const small = await imagePlan.fitPrintPlate(await solid(400, 300, { r: 20, g: 20, b: 20 }), "a4");
  assert.equal(small.width, 400);
  assert.equal(small.height, 300);
  assert.equal(imageTargets.plateFillsSlot(small.width, small.height, "a4"), false);
  assert.equal(imageTargets.printPlacementEnlarge(false, small.width, small.height, "a4"), false);
  assert.equal(imageTargets.printPlacementEnlarge(true, small.width, small.height, "a4"), true);

  const themeTitles = ["앞 작품", "뒤 작품", "같은 테마", "긴 테마", "빈 칸"];
  const longTheme = "힣".repeat(80);
  const themeCases = [
    { id: "plain", title: "앞 작품", year: "1995", on: null as string | null, fx: false },
    { id: "painted", title: "뒤 작품", year: "2022", on: "회화", fx: true },
    { id: "same", title: "같은 테마", year: "2010", on: "회화", fx: false },
    { id: "long", title: "긴 테마", year: "2001", on: longTheme, fx: false },
    { id: "blank", title: "빈 칸", year: "2000", on: "   ", fx: false },
  ];
  const themeInput = (show: boolean) => ({
    paper: "a4" as const,
    selectionKo: "현혜명 셀렉션",
    selectionEn: "Selected Works",
    issuerKo: "지원닷아트",
    issuerEn: "G1.ART",
    issuerUrl: null,
    regularFont: regular,
    mediumFont: medium,
    logoPng: logo,
    works: themeCases.map((work) => ({
      id: work.id,
      title: work.title,
      yearLabel: work.year,
      artist: "현혜명 / Hei Myung Hyun",
      medium: "캔버스에 아크릴 / Acrylic on canvas",
      dimensions: "30 × 30 cm",
      priceText: null as string | null,
      fxLine1: work.fx ? "환율 / FX 1,340.19 KRW/USD · ECB · 30일 평균 / 30-day average" : null,
      fxLine2: work.fx ? "2026-11-01–2026-11-30 · 21일 / 21 days" : null,
      image: { bytes: images[0] },
      enlarge: false,
      artworkHref: null,
      themeName: show ? work.on : null,
    })),
  });
  const offPdf = await render.renderSelectionPdf(themeInput(false));
  const onPdf = await render.renderSelectionPdf(themeInput(true));
  const onFontBytes = Uint8Array.from(onPdf.bytes);
  const offDoc = await pdfjs.getDocument({ data: offPdf.bytes, disableWorker: true } as Parameters<typeof pdfjs.getDocument>[0]).promise;
  const onDoc = await pdfjs.getDocument({ data: onPdf.bytes, disableWorker: true } as Parameters<typeof pdfjs.getDocument>[0]).promise;
  assert.equal(offDoc.numPages, themeCases.length);
  assert.equal(onDoc.numPages, themeCases.length);
  assert.equal(offPdf.pages.length, themeCases.length);
  assert.equal(onPdf.pages.length, themeCases.length);
  const expectedOutline = themeCases.map((work) => `${work.title} · ${work.year}`);
  assert.deepEqual((await offDoc.getOutline())?.map((item) => item.title), expectedOutline);
  assert.deepEqual((await onDoc.getOutline())?.map((item) => item.title), expectedOutline);
  const readLines = async (doc: typeof offDoc, pageNumber: number) => {
    const page = await doc.getPage(pageNumber);
    const content = await page.getTextContent();
    return content.items
      .filter((item): item is typeof item & { str: string; transform: number[]; width: number } => "str" in item && item.str.length > 0)
      .map((item) => ({
        str: item.str,
        x: (item.transform[4] * 25.4) / 72,
        baseline: (item.transform[5] * 25.4) / 72,
        size: Math.hypot(item.transform[2], item.transform[3]) || Math.abs(item.transform[0]),
        width: (item.width * 25.4) / 72,
        fontName: "fontName" in item ? String(item.fontName) : "",
      }));
  };
  const titlesOf = async (doc: typeof offDoc) => {
    const found: string[] = [];
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
      const lines = await readLines(doc, pageNumber);
      found.push(lines.find((line) => themeTitles.includes(line.str))?.str ?? "");
    }
    return found;
  };
  assert.deepEqual(await titlesOf(offDoc), themeTitles);
  assert.deepEqual(await titlesOf(onDoc), themeTitles);
  for (let pageNumber = 1; pageNumber <= offDoc.numPages; pageNumber += 1) {
    const lines = await readLines(offDoc, pageNumber);
    assert.equal(
      lines.some((line) => Math.abs(line.baseline - geometry.THEME_LINE_FROM_BOTTOM_MM) < 0.2),
      false,
      `theme line on hidden page ${pageNumber}`,
    );
    assert.equal(lines.some((line) => line.str.includes("회화") || line.str.includes("힣") || line.str.includes("테마 없음")), false);
  }
  const atBaseline = (
    lines: Awaited<ReturnType<typeof readLines>>,
    baseline: number,
  ) => lines.filter((line) => Math.abs(line.baseline - baseline) < 0.15).sort((a, b) => a.x - b.x);
  const onPages = [];
  for (let pageNumber = 1; pageNumber <= onDoc.numPages; pageNumber += 1) {
    onPages.push(await readLines(onDoc, pageNumber));
  }
  assert.equal(atBaseline(onPages[0], geometry.THEME_LINE_FROM_BOTTOM_MM).length, 0);
  assert.equal(onPages[0].some((line) => line.str.includes("회화") || line.str.includes("힣")), false);
  const firstTitle = onPages[0].find((line) => line.str === "앞 작품");
  assert.ok(firstTitle);
  assert.ok(Math.abs(firstTitle.baseline - 76) < 0.05);
  const painted = atBaseline(onPages[1], geometry.THEME_LINE_FROM_BOTTOM_MM);
  assert.equal(painted.map((line) => line.str).join(""), "회화");
  assert.equal(onPages[1].filter((line) => line.str === "회화").length, 1);
  assert.ok(Math.abs(painted[0].x - 21) < 0.05);
  assert.ok(Math.abs(painted[0].size - geometry.THEME_LINE_SIZE) < 0.05);
  const paintedTitle = onPages[1].find((line) => line.str === "뒤 작품");
  assert.ok(paintedTitle);
  assert.ok(Math.abs(paintedTitle.baseline - 76) < 0.05);
  const fx = onPages[1].find((line) => line.str.includes("days"));
  assert.ok(fx);
  assert.ok(Math.abs(fx.baseline - geometry.FX_LINE2_FROM_BOTTOM_MM) < 0.05);
  assert.ok(fx.baseline - painted[0].baseline > 4);
  const brand = onPages[1].find((line) => line.str.includes("테오 셀렉션"));
  assert.ok(brand);
  assert.ok(Math.abs(brand.baseline - geometry.FOOTER_BRAND_FROM_BOTTOM_MM) < 0.05);
  assert.equal(
    atBaseline(onPages[1], geometry.FOOTER_BRAND_FROM_BOTTOM_MM).map((line) => line.str).join(""),
    caption.SELECTION_FOOTER,
  );
  assert.ok(painted[0].baseline - brand.baseline > 8);
  assert.ok(onPages[1].some((line) => Math.abs(line.baseline - geometry.PAGE_NUM_FROM_BOTTOM_MM) < 0.05));
  assert.equal(onPages[1].some((line) => line.str.includes("테마 없음")), false);
  const artistLine = onPages[1].find((line) => line.str === "현혜명 / Hei Myung Hyun");
  const titleLine = onPages[1].find((line) => line.str === "뒤 작품");
  const urlChar = onPages[1].find((line) => line.str === "w" && Math.abs(line.baseline - geometry.FOOTER_URL_FROM_BOTTOM_MM) < 0.2);
  assert.ok(artistLine && titleLine && urlChar);
  assert.equal(painted[0].fontName, artistLine.fontName);
  assert.equal(painted[0].fontName, urlChar.fontName);
  assert.notEqual(painted[0].fontName, titleLine.fontName);
  const sameTheme = atBaseline(onPages[2], geometry.THEME_LINE_FROM_BOTTOM_MM);
  assert.equal(sameTheme.map((line) => line.str).join(""), "회화");
  assert.ok(onPages[2].some((line) => line.str === "같은 테마"));
  const longLine = atBaseline(onPages[3], geometry.THEME_LINE_FROM_BOTTOM_MM);
  const longText = longLine.map((line) => line.str).join("");
  assert.ok(longText.startsWith("힣"));
  assert.ok(longText.endsWith("…"));
  assert.ok(longText.length < longTheme.length);
  assert.equal(longText.includes(longTheme), false);
  assert.ok(Math.abs(longLine[0].x - 21) < 0.05);
  assert.ok(longLine[0].width > 10);
  const longRight = Math.max(...longLine.map((line) => line.x + line.width));
  assert.ok(longRight <= 210 - 21 + 0.4, `theme ran to ${longRight}`);
  assert.equal(onPages[3].some((line) => line.str.includes("회화")), false);
  assert.equal(atBaseline(onPages[4], geometry.THEME_LINE_FROM_BOTTOM_MM).length, 0);
  assert.ok(onPages[4].some((line) => line.str === "빈 칸"));
  assert.equal(onPages[4].some((line) => line.str.includes("회화") || line.str.includes("힣")), false);
  const pdfLib = await import("pdf-lib");
  const loaded = await pdfLib.PDFDocument.load(onFontBytes);
  const fullFonts = loaded.context.enumerateIndirectObjects().filter((entry) => {
    const obj = entry[1];
    return obj instanceof pdfLib.PDFRawStream && obj.contents.length > 500_000;
  });
  assert.ok(fullFonts.length >= 2, `embedded font streams ${fullFonts.length}`);

  const readPageLines = async (pdfPage: { getTextContent: () => Promise<{ items: unknown[] }> }) => {
    const content = await pdfPage.getTextContent();
    return content.items
      .filter((item): item is { str: string; transform: number[]; width: number } =>
        !!item && typeof item === "object" && "str" in item && typeof item.str === "string" && item.str.length > 0)
      .map((item) => ({
        str: item.str,
        x: (item.transform[4] * 25.4) / 72,
        baseline: (item.transform[5] * 25.4) / 72,
        size: Math.hypot(item.transform[2], item.transform[3]) || Math.abs(item.transform[0]),
        right: ((item.transform[4] + item.width) * 25.4) / 72,
      }));
  };
  const pageImages = async (pdfPage: { getOperatorList: () => Promise<{ fnArray: number[]; argsArray: unknown[] }> }) => {
    const ops = await pdfPage.getOperatorList();
    const nameById = Object.fromEntries(Object.entries(pdfjs.OPS).map(([key, value]) => [value, key]));
    const mm = (pt: number) => (pt * 25.4) / 72;
    let origin = { x: 0, y: 0 };
    let scale = { w: 0, h: 0 };
    const found: { x: number; y: number; w: number; h: number }[] = [];
    for (let i = 0; i < ops.fnArray.length; i += 1) {
      const name = nameById[ops.fnArray[i]];
      const args = ops.argsArray[i] as number[];
      if (name === "transform" && args.length >= 6) {
        const [a, b, c, d, e, f] = args;
        if (a === 1 && b === 0 && c === 0 && d === 1 && (e !== 0 || f !== 0)) origin = { x: e, y: f };
        else if (b === 0 && c === 0 && e === 0 && f === 0 && a > 0 && d > 0 && (a !== 1 || d !== 1)) {
          scale = { w: a, h: d };
        }
      } else if (name === "paintImageXObject" && scale.w > 0) {
        found.push({ x: mm(origin.x), y: mm(origin.y), w: mm(scale.w), h: mm(scale.h) });
      }
    }
    return found;
  };
  const assertLogoAndPage = (
    lines: { str: string; x: number; baseline: number; right: number }[],
    images: { x: number; y: number; w: number; h: number }[],
    pageCount: number,
    index: number,
  ) => {
    const logo = images.find((image) => Math.abs(image.w - geometry.LOGO_W_MM) < 0.4);
    assert.ok(logo, `logo missing among ${images.map((image) => `${image.x.toFixed(2)},${image.y.toFixed(2)} ${image.w.toFixed(2)}x${image.h.toFixed(2)}`).join(" | ")}`);
    assert.ok(
      Math.abs(logo.x - geometry.LOGO_X_MM) < 0.25,
      `logo x ${logo.x.toFixed(2)} y ${logo.y.toFixed(2)} w ${logo.w.toFixed(2)} h ${logo.h.toFixed(2)}`,
    );
    assert.ok(Math.abs(logo.y - geometry.LOGO_Y_MM) < 0.25, `logo y ${logo.y.toFixed(2)}`);
    const nums = lines
      .filter((line) => Math.abs(line.baseline - geometry.PAGE_NUM_FROM_BOTTOM_MM) < 0.12)
      .sort((a, b) => a.x - b.x);
    assert.equal(nums.map((line) => line.str).join(""), geometry.pageLabel(index, pageCount));
    assert.ok(Math.abs(nums[nums.length - 1].right - (210 - 21)) < 0.5);
  };

  const longPrice = `${"12,500 ".repeat(16)}(약 / approx. KRW ${"8".repeat(30)})`;
  const fittingPrice = "5,000 (약 / approx. KRW 6,700,933)";
  const pricePdf = await render.renderSelectionPdf({
    paper: "a4",
    selectionKo: "가격 표기",
    selectionEn: "Prices",
    issuerKo: "테오",
    issuerEn: "Theo",
    issuerUrl: null,
    regularFont: regular,
    mediumFont: medium,
    logoPng: logo,
    works: [longPrice, fittingPrice, ""].map((priceText, index) => ({
      id: `price-${index}`,
      title: index === 2 ? "빈 가격" : "가격 있는 작품",
      yearLabel: "2020",
      artist: "현혜명",
      medium: "캔버스에 아크릴",
      dimensions: "40 × 40 cm",
      priceText: priceText || null,
      fxLine1: index === 0 ? "환율 / FX 1,340.19 KRW/USD" : null,
      fxLine2: null,
      image: { bytes: images[0] },
      enlarge: false,
      artworkHref: null,
      themeName: index === 0 ? "회화" : null,
    })),
  });
  const priceDoc = await pdfjs.getDocument({ data: pricePdf.bytes, disableWorker: true } as Parameters<typeof pdfjs.getDocument>[0]).promise;
  assert.equal(priceDoc.numPages, 3);
  for (let pageNumber = 1; pageNumber <= 3; pageNumber += 1) {
    const pdfPage = await priceDoc.getPage(pageNumber);
    const lines = await readPageLines(pdfPage);
    const boxes = lines.map((line) => ({
      ...line,
      bottom: line.baseline - (line.size * 25.4) / 72 * 0.25,
      top: line.baseline + (line.size * 25.4) / 72 * 0.92,
    }));
    for (const box of boxes) {
      assert.ok(box.x >= 18, `${box.str} left ${box.x}`);
      assert.ok(box.right <= 190.5, `${box.str} right ${box.right}`);
    }
    for (let a = 0; a < boxes.length; a += 1) {
      for (let b = a + 1; b < boxes.length; b += 1) {
        const left = Math.max(boxes[a].x, boxes[b].x);
        const right = Math.min(boxes[a].right, boxes[b].right);
        const bottom = Math.max(boxes[a].bottom, boxes[b].bottom);
        const top = Math.min(boxes[a].top, boxes[b].top);
        if (right - left > 0.6 && top - bottom > 0.6) {
          assert.fail(`price overlap p${pageNumber} ${boxes[a].str} / ${boxes[b].str}`);
        }
      }
    }
  }
  const blankPrice = await readPageLines(await priceDoc.getPage(3));
  assert.equal(blankPrice.some((line) => line.str.includes("가격 (Price")), false);
  assert.equal(blankPrice.some((line) => line.str === "빈 가격"), true);
  const fitLines = await readPageLines(await priceDoc.getPage(2));
  const fitAmount = fitLines.filter((line) => line.str.includes("5,000") || line.str.includes("KRW"));
  assert.ok(fitAmount.length > 0);
  for (const line of fitAmount) {
    assert.ok(Math.abs(line.size - geometry.captionValueStyle.size) < 0.05, `size ${line.size}`);
    assert.ok(line.right <= 189.4);
  }
  const longLines = await readPageLines(await priceDoc.getPage(1));
  const longBits = longLines.filter((line) => line.str.includes("12,500") || line.str.includes("…"));
  assert.ok(longBits.length > 0);
  for (const line of longBits) assert.ok(line.right <= 189.4);
  const themeBits = longLines.filter((line) => Math.abs(line.baseline - geometry.THEME_LINE_FROM_BOTTOM_MM) < 0.15);
  assert.equal(themeBits.map((line) => line.str).join(""), "회화");

  const customFooter = "갤러리 셀렉션";
  const footerPdf = await render.renderSelectionPdf({
    paper: "a4",
    selectionKo: "꼬리말",
    selectionEn: "Footer",
    issuerKo: "테오",
    issuerEn: "Theo",
    issuerUrl: null,
    footerText: customFooter,
    regularFont: regular,
    mediumFont: medium,
    logoPng: logo,
    works: [0, 1, 2].map((index) => ({
      id: `foot-${index}`,
      title: `작품 ${index + 1}`,
      yearLabel: "2019",
      artist: "현혜명",
      medium: "종이에 잉크",
      dimensions: "20 × 20 cm",
      priceText: null,
      fxLine1: null,
      fxLine2: null,
      image: { bytes: images[0] },
      enlarge: false,
      artworkHref: null,
      themeName: index === 1 ? "회화" : null,
    })),
  });
  const footerDoc = await pdfjs.getDocument({ data: footerPdf.bytes, disableWorker: true } as Parameters<typeof pdfjs.getDocument>[0]).promise;
  assert.equal(footerDoc.numPages, 3);
  for (let pageNumber = 1; pageNumber <= 3; pageNumber += 1) {
    const pdfPage = await footerDoc.getPage(pageNumber);
    const lines = await readPageLines(pdfPage);
    const phrase = lines
      .filter((line) => Math.abs(line.baseline - geometry.FOOTER_BRAND_FROM_BOTTOM_MM) < 0.12)
      .sort((a, b) => a.x - b.x);
    assert.equal(phrase.map((line) => line.str).join(""), customFooter);
    assert.ok(Math.abs(phrase[0].x - geometry.FOOTER_TEXT_X_MM) < 0.2);
    const nums = lines
      .filter((line) => Math.abs(line.baseline - geometry.PAGE_NUM_FROM_BOTTOM_MM) < 0.12)
      .sort((a, b) => a.x - b.x);
    assert.ok(phrase[phrase.length - 1].right < nums[0].x - 0.8);
    await assertLogoAndPage(lines, await pageImages(pdfPage), 3, pageNumber);
    if (pageNumber === 2) {
      const theme = lines.filter((line) => Math.abs(line.baseline - geometry.THEME_LINE_FROM_BOTTOM_MM) < 0.15);
      assert.equal(theme.map((line) => line.str).join(""), "회화");
      assert.ok(theme[0].baseline - phrase[0].baseline > 8);
    }
  }

  const emptyFooter = await render.renderSelectionPdf({
    paper: "a4",
    selectionKo: "빈 꼬리말",
    selectionEn: "No footer",
    issuerKo: "테오",
    issuerEn: "Theo",
    issuerUrl: null,
    footerText: "   ",
    regularFont: regular,
    mediumFont: medium,
    logoPng: logo,
    works: [{
      id: "empty-footer",
      title: "문구 없음",
      yearLabel: "2018",
      artist: "현혜명",
      medium: "종이에 잉크",
      dimensions: "20 × 20 cm",
      priceText: null,
      fxLine1: null,
      fxLine2: null,
      image: { bytes: images[0] },
      enlarge: false,
      artworkHref: null,
      themeName: "회화",
    }],
  });
  const emptyDoc = await pdfjs.getDocument({ data: emptyFooter.bytes, disableWorker: true } as Parameters<typeof pdfjs.getDocument>[0]).promise;
  const emptyPage = await emptyDoc.getPage(1);
  const emptyLines = await readPageLines(emptyPage);
  assert.equal(emptyLines.some((line) => Math.abs(line.baseline - geometry.FOOTER_BRAND_FROM_BOTTOM_MM) < 0.15), false);
  assert.equal(emptyLines.some((line) => line.str.includes("테오 셀렉션")), false);
  assert.ok(emptyLines.some((line) => line.str === "w" && Math.abs(line.baseline - geometry.FOOTER_URL_FROM_BOTTOM_MM) < 0.2));
  const emptyTheme = emptyLines.filter((line) => Math.abs(line.baseline - geometry.THEME_LINE_FROM_BOTTOM_MM) < 0.15);
  assert.equal(emptyTheme.map((line) => line.str).join(""), "회화");
  await assertLogoAndPage(emptyLines, await pageImages(emptyPage), 1, 1);

  const longFooterPdf = await render.renderSelectionPdf({
    paper: "a4",
    selectionKo: "긴 꼬리말",
    selectionEn: "Long footer",
    issuerKo: "테오",
    issuerEn: "Theo",
    issuerUrl: null,
    footerText: "가".repeat(80),
    regularFont: regular,
    mediumFont: medium,
    logoPng: logo,
    works: [{
      id: "long-footer",
      title: "긴 문구",
      yearLabel: "2017",
      artist: "현혜명",
      medium: "종이에 잉크",
      dimensions: "20 × 20 cm",
      priceText: null,
      fxLine1: null,
      fxLine2: null,
      image: { bytes: images[0] },
      enlarge: false,
      artworkHref: null,
      themeName: "회화",
    }],
  });
  const longFooterDoc = await pdfjs.getDocument({ data: longFooterPdf.bytes, disableWorker: true } as Parameters<typeof pdfjs.getDocument>[0]).promise;
  const longFooterPage = await longFooterDoc.getPage(1);
  const longFooterLines = await readPageLines(longFooterPage);
  const longPhrase = longFooterLines
    .filter((line) => Math.abs(line.baseline - geometry.FOOTER_BRAND_FROM_BOTTOM_MM) < 0.12)
    .sort((a, b) => a.x - b.x);
  const longPhraseText = longPhrase.map((line) => line.str).join("");
  assert.ok(longPhraseText.startsWith("가"));
  assert.ok(longPhraseText.endsWith("…"));
  assert.ok(longPhraseText.length < 80);
  const longNums = longFooterLines
    .filter((line) => Math.abs(line.baseline - geometry.PAGE_NUM_FROM_BOTTOM_MM) < 0.12)
    .sort((a, b) => a.x - b.x);
  assert.ok(longPhrase[longPhrase.length - 1].right < longNums[0].x - 0.8);
  const longFooterTheme = longFooterLines.filter((line) => Math.abs(line.baseline - geometry.THEME_LINE_FROM_BOTTOM_MM) < 0.15);
  assert.equal(longFooterTheme.map((line) => line.str).join(""), "회화");
  assert.ok(longFooterTheme[0].baseline - longPhrase[0].baseline > 8);
  await assertLogoAndPage(longFooterLines, await pageImages(longFooterPage), 1, 1);

  console.log("selection-pdf: ok");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
