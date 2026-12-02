/**
 * Selection arrangement: a multi-select block lands at a gap, themes keep
 * their order when works move, auto-sort stays inside each theme, and the
 * PDF prints theme names without a title for the unthemed band.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = process.cwd();

(async () => {
  const arrange = await import("../src/lib/shortlists/arrange");
  const sortOrder = await import("../src/lib/selectionPdf/order");
  const { messages } = await import("../src/lib/i18n/messages");

  assert.equal(messages.ko["boards.theme.add"], "테마 추가");
  assert.equal(messages.ko["boards.theme.none"], "테마 없음");
  assert.equal(messages.ko["boards.theme.count"], "{n}점");
  assert.equal(messages.ko["boards.theme.duplicate"], "같은 이름의 테마가 있습니다.");
  assert.equal(messages.ko["boards.theme.unthemedDeleteBlocked"], "작품을 다른 테마로 옮기거나 이 구간 이름을 바꾸세요.");
  assert.equal(messages.en["boards.theme.add"], "Add theme");
  assert.equal(messages.en["boards.theme.none"], "No theme");
  assert.equal(messages.en["boards.theme.count"], "{n} works");
  assert.equal(messages.en["boards.theme.duplicate"], "A theme with this name already exists.");
  assert.equal(messages.en["boards.theme.unthemedDeleteBlocked"], "Move these works to another theme, or rename this section.");
  assert.equal(messages.ko["boards.arrange.view"], "보기");
  assert.equal(messages.en["boards.arrange.view"], "View");
  assert.equal(messages.ko["boards.arrange.sort"], "순서");
  assert.equal(messages.ko["boards.arrange.sort.selection"], "셀렉션 순서");
  assert.equal(messages.ko["boards.arrange.sort.yearAsc"], "연도 오래된순");
  assert.equal(messages.ko["boards.arrange.sort.yearDesc"], "연도 최근순");
  assert.equal(messages.ko["boards.arrange.sort.areaAsc"], "크기 작은순");
  assert.equal(messages.ko["boards.arrange.sort.areaDesc"], "크기 큰순");
  assert.equal(messages.ko["boards.arrange.sort.titleAsc"], "제목 오름차순");
  assert.equal(messages.ko["boards.arrange.sort.titleDesc"], "제목 내림차순");
  assert.equal(messages.ko["boards.arrange.sort.add"], "정렬 추가");
  assert.equal(messages.ko["boards.arrange.sort.remove"], "빼기");
  assert.equal(messages.ko["boards.pdf.sort.titleAsc"], "제목 오름차순");
  assert.equal(messages.ko["boards.pdf.sort.titleDesc"], "제목 내림차순");
  assert.equal(messages.ko["boards.pdf.sort.add"], "정렬 추가");
  assert.equal(messages.en["boards.arrange.sort"], "Order");
  assert.equal(messages.en["boards.arrange.sort.selection"], "Selection order");
  assert.equal(messages.en["boards.arrange.sort.yearAsc"], "Year, oldest first");
  assert.equal(messages.en["boards.arrange.sort.yearDesc"], "Year, newest first");
  assert.equal(messages.en["boards.arrange.sort.areaAsc"], "Size, smallest first");
  assert.equal(messages.en["boards.arrange.sort.areaDesc"], "Size, largest first");
  assert.equal(messages.en["boards.arrange.sort.titleAsc"], "Title, ascending");
  assert.equal(messages.en["boards.arrange.sort.titleDesc"], "Title, descending");
  assert.equal(messages.en["boards.arrange.sort.add"], "Add sort");
  assert.equal(messages.en["boards.pdf.sort.titleAsc"], "Title, ascending");
  assert.equal(messages.en["boards.pdf.sort.titleDesc"], "Title, descending");

  assert.equal(arrange.arrangeViewHref("row", { artworkId: "art-1" }), null);
  assert.equal(arrange.arrangeViewHref("row", { artworkId: "art-1", exhibitionId: "ex-1" }), null);
  assert.equal(arrange.arrangeViewHref("view", { artworkId: "art-1" }), "/artwork/art-1");
  assert.equal(arrange.arrangeViewHref("view", { artworkId: " art-1 ", exhibitionId: "ex-1" }), "/artwork/art-1");
  assert.equal(arrange.arrangeViewHref("view", { exhibitionId: "ex-1" }), "/e/ex-1");
  assert.equal(arrange.arrangeViewHref("view", { artworkId: " ", exhibitionId: "" }), null);

  const facts = arrange.selectionRowFacts({
    artist: "현혜명",
    year: "1995",
    medium: "혼합재료",
    size: "177.8 × 203.2 cm",
  });
  assert.equal(facts, "현혜명 · 1995 · 혼합재료 · 177.8 × 203.2 cm");
  assert.equal(facts.includes("177.8 × 203.2 cm"), true);
  assert.equal(facts.includes("1995"), true);
  assert.equal(facts.includes("혼합재료"), true);
  assert.equal(facts.includes("현혜명"), true);
  assert.equal(arrange.selectionRowFacts({ artist: "  ", year: null, medium: "", size: "30 × 40 cm" }), "30 × 40 cm");

  const page = readFileSync(`${root}/src/app/my/shortlists/[id]/page.tsx`, "utf8");
  assert.equal(page.includes("selectionRowFacts"), true);
  assert.equal(page.includes("boards.arrange.view"), true);
  const list = readFileSync(`${root}/src/components/board/SelectionArrangeList.tsx`, "utf8");
  const receive = list.slice(list.indexOf("const markReceive"), list.indexOf("const follow"));
  assert.equal(receive.includes("setCollapsed"), false);

  const flat = arrange.groupsFrom(
    [
      { id: "a", themeId: null },
      { id: "b", themeId: null },
      { id: "c", themeId: null },
      { id: "d", themeId: null },
      { id: "e", themeId: null },
    ],
    [],
  );
  const moved = arrange.moveBlockToGroup(flat, ["b", "d"], null, 2);
  assert.deepEqual(moved[0].ids, ["a", "b", "d", "c", "e"]);

  const toEnd = arrange.moveBlockToGroup(flat, ["b", "d"], null, 5);
  assert.deepEqual(toEnd[0].ids, ["a", "c", "e", "b", "d"]);

  const sameSpot = arrange.moveBlockToGroup(flat, ["b"], null, 1);
  assert.deepEqual(sameSpot[0].ids, ["a", "b", "c", "d", "e"]);

  const themed = arrange.groupsFrom(
    [
      { id: "a", themeId: null },
      { id: "b", themeId: null },
      { id: "c", themeId: "A" },
      { id: "d", themeId: "A" },
      { id: "e", themeId: "B" },
    ],
    ["A", "B"],
  );
  const across = arrange.moveBlockToGroup(themed, ["b"], "A", 1);
  assert.deepEqual(across.map((group) => group.ids), [["a"], ["c", "b", "d"], ["e"]]);
  assert.deepEqual(across.map((group) => group.themeId), [null, "A", "B"]);

  const emptied = arrange.moveBlockToGroup(themed, ["e"], "A", 0);
  assert.deepEqual(emptied[2].ids, []);
  assert.deepEqual(emptied[1].ids, ["e", "c", "d"]);

  assert.deepEqual(arrange.moveTheme(["A", "B", "C"], "C", 0), ["C", "A", "B"]);
  assert.deepEqual(arrange.moveTheme(["A", "B", "C"], "A", 3), ["B", "C", "A"]);
  assert.deepEqual(arrange.moveTheme(["A", "B", "C"], "B", 1), ["A", "B", "C"]);

  const stepped = arrange.stepItem(themed, "a", 1);
  assert.deepEqual(stepped[0].ids, ["b", "a"]);
  const intoTheme = arrange.stepItem(
    arrange.groupsFrom(
      [
        { id: "a", themeId: null },
        { id: "c", themeId: "A" },
      ],
      ["A"],
    ),
    "a",
    1,
  );
  assert.deepEqual(intoTheme[0].ids, []);
  assert.deepEqual(intoTheme[1].ids, ["a", "c"]);

  const bands = [
    {
      themeId: null,
      items: [
        { id: "a", year: 2020, areaCm2: 1 },
        { id: "b", year: 1990, areaCm2: 9 },
      ],
    },
    {
      themeId: "A",
      items: [
        { id: "c", year: 2010, areaCm2: 3 },
        { id: "d", year: 2000, areaCm2: 4 },
      ],
    },
    {
      themeId: "B",
      items: [{ id: "e", year: 1980, areaCm2: 2 }],
    },
  ];
  const inside = arrange.sortWithinThemes(bands, "yearAsc", true);
  assert.deepEqual(inside.map((group) => group.themeId), [null, "A", "B"]);
  assert.deepEqual(inside[0].items.map((item) => item.id), ["b", "a"]);
  assert.deepEqual(inside[1].items.map((item) => item.id), ["d", "c"]);
  assert.deepEqual(inside[2].items.map((item) => item.id), ["e"]);

  const whole = arrange.sortWithinThemes(bands, "yearAsc", false);
  assert.equal(whole.length, 1);
  assert.deepEqual(whole[0].items.map((item) => item.id), ["e", "b", "d", "c", "a"]);

  const kept = arrange.sortWithinThemes(bands, "selection", true);
  assert.deepEqual(kept.flatMap((group) => group.items.map((item) => item.id)), ["a", "b", "c", "d", "e"]);

  const order = inside.flatMap((group) => group.items.map((item) => item.id));
  const themeOf = new Map<string, string | null>([
    ["a", null],
    ["b", null],
    ["c", "A"],
    ["d", "A"],
    ["e", "B"],
  ]);
  const sections = arrange.pdfSections(order, themeOf, [
    { id: "A", name: "회화" },
    { id: "B", name: "조각" },
    { id: "C", name: "빈 테마" },
  ]);
  assert.deepEqual(sections, [
    { title: null, ids: ["b", "a"] },
    { title: "회화", ids: ["d", "c"] },
    { title: "조각", ids: ["e"] },
  ]);
  const untitled = arrange.pdfSections(["e"], new Map([["e", "B"]]), [{ id: "B", name: "  " }]);
  assert.deepEqual(untitled, [{ title: null, ids: ["e"] }]);
  assert.equal(sections.some((section) => section.title === "테마 없음"), false);
  assert.equal(arrange.pdfPageCount(sections), 5);
  const labels = arrange.themeLabels(sections);
  assert.equal(labels.get("b"), null);
  assert.equal(labels.get("a"), null);
  assert.equal(labels.get("d"), "회화");
  assert.equal(labels.get("c"), "회화");
  assert.equal(labels.get("e"), "조각");
  assert.equal(arrange.printedThemeName(false, labels.get("d")), null);
  assert.equal(arrange.printedThemeName(true, labels.get("d")), "회화");
  assert.equal(arrange.printedThemeName(true, labels.get("c")), "회화");
  assert.equal(arrange.printedThemeName(true, labels.get("b")), null);
  assert.equal(arrange.printedThemeName(true, "   "), null);
  assert.equal(arrange.printedThemeName(true, null), null);

  const plain = arrange.pdfSections(["a", "b"], themeOf, []);
  assert.deepEqual(plain, [{ title: null, ids: ["a", "b"] }]);
  assert.equal(arrange.pdfPageCount(plain), 2);

  const normalized = arrange.normalizePdfSections(
    [
      { title: "  테마 없음  ", ids: ["nope", "a", "a"] },
      { title: "", ids: ["b"] },
      { title: "회화", ids: ["c"] },
    ],
    new Set(["a", "b", "c"]),
  );
  assert.deepEqual(normalized, [
    { title: "테마 없음", ids: ["a"] },
    { title: null, ids: ["b"] },
    { title: "회화", ids: ["c"] },
  ]);

  const placed = arrange.placeArtworks(
    [
      { themeId: null, ids: ["show", "a"] },
      { themeId: "A", ids: ["c", "room"] },
    ],
    [
      { themeId: null, ids: ["a"] },
      { themeId: "A", ids: ["c"] },
    ],
    new Set(["a", "c"]),
  );
  assert.deepEqual(placed, [
    { themeId: null, ids: ["show", "a"] },
    { themeId: "A", ids: ["c", "room"] },
  ]);
  const around = arrange.placeArtworks(
    [{ themeId: "A", ids: ["a", "room", "b"] }],
    [{ themeId: null, ids: [] }, { themeId: "A", ids: ["b", "a"] }],
    new Set(["a", "b"]),
  );
  assert.deepEqual(around.find((group) => group.themeId === "A")?.ids, ["b", "room", "a"]);

  const legacy = arrange.orderSelectionItems([
    { id: "b", position: 2, createdAt: "2020-01-01", themeId: null },
    { id: "a", position: 1, createdAt: "2020-01-02", themeId: "gone" },
    { id: "a2", position: 1, createdAt: "2020-01-01", themeId: null },
  ]);
  assert.deepEqual(legacy.map((row) => row.id), ["a2", "a", "b"]);

  const grouped = arrange.orderSelectionItems(
    [
      { id: "late", position: 0, createdAt: "2020-01-01", themeId: "A" },
      { id: "top", position: 5, createdAt: "2020-01-02", themeId: null },
      { id: "mid", position: 1, createdAt: "2020-01-01", themeId: "B" },
    ],
    [
      { id: "B", position: 0 },
      { id: "A", position: 1 },
    ],
  );
  assert.deepEqual(grouped.map((row) => row.id), ["top", "mid", "late"]);

  const existing = [
    { id: "A", position: 0 },
    { id: "B", position: 1 },
  ];
  const firstPosition = arrange.positionForNewTheme(existing.map((theme) => theme.position));
  const secondPosition = arrange.positionForNewTheme([...existing.map((theme) => theme.position), firstPosition]);
  assert.equal(firstPosition, -2);
  assert.equal(secondPosition, -3);
  assert.deepEqual(existing.map((theme) => theme.position), [0, 1]);
  const stacked = arrange.themesAroundUnthemed([
    ...existing,
    { id: "C", position: firstPosition },
    { id: "D", position: secondPosition },
  ]);
  assert.deepEqual(stacked.above.map((theme) => theme.id), ["D", "C"]);
  assert.deepEqual(stacked.below.map((theme) => theme.id), ["A", "B"]);

  const withNew = arrange.visualGroups(
    [
      { id: "free1", themeId: null },
      { id: "free2", themeId: null },
      { id: "a1", themeId: "A" },
      { id: "b1", themeId: "B" },
    ],
    [
      { id: "B", position: 1 },
      { id: "A", position: 0 },
      { id: "C", position: firstPosition },
    ],
  );
  assert.deepEqual(withNew.map((group) => group.themeId), ["C", null, "A", "B"]);
  assert.deepEqual(withNew.find((group) => group.themeId === null)?.ids, ["free1", "free2"]);
  assert.deepEqual(withNew.find((group) => group.themeId === "A")?.ids, ["a1"]);
  assert.deepEqual(withNew.find((group) => group.themeId === "B")?.ids, ["b1"]);

  const dropped = arrange.dropIntoTheme(withNew, ["free1", "free2"], "C");
  assert.deepEqual(dropped.find((group) => group.themeId === "C")?.ids, ["free1", "free2"]);
  assert.deepEqual(dropped.find((group) => group.themeId === null)?.ids, []);
  assert.deepEqual(dropped.find((group) => group.themeId === "A")?.ids, ["a1"]);
  assert.deepEqual(dropped.find((group) => group.themeId === "B")?.ids, ["b1"]);
  assert.deepEqual(arrange.themePositionsFromGroups(dropped), [
    { id: "C", position: -2 },
    { id: "A", position: 0 },
    { id: "B", position: 1 },
  ]);
  assert.deepEqual(
    arrange.themePositionsFromGroups([
      { themeId: null, ids: [] },
      { themeId: "A", ids: [] },
      { themeId: "B", ids: [] },
    ]),
    [
      { id: "A", position: 0 },
      { id: "B", position: 1 },
    ],
  );

  const lifted = arrange.orderSelectionItems(
    [
      { id: "a1", position: 1, createdAt: "2020-01-01", themeId: "A" },
      { id: "free", position: 0, createdAt: "2020-01-01", themeId: null },
      { id: "c1", position: 4, createdAt: "2020-01-03", themeId: "C" },
    ],
    [
      { id: "A", position: 0 },
      { id: "B", position: 1 },
      { id: "C", position: -2 },
    ],
  );
  assert.deepEqual(lifted.map((row) => row.id), ["c1", "free", "a1"]);

  const liftedSections = arrange.pdfSections(
    ["c1", "free", "a1"],
    new Map<string, string | null>([
      ["c1", "C"],
      ["free", null],
      ["a1", "A"],
    ]),
    [
      { id: "A", name: "회화", position: 0 },
      { id: "C", name: "새 테마", position: -2 },
      { id: "B", name: "빈 테마", position: 1 },
    ],
  );
  assert.deepEqual(liftedSections, [
    { title: "새 테마", ids: ["c1"] },
    { title: null, ids: ["free"] },
    { title: "회화", ids: ["a1"] },
  ]);

  const keptBands = arrange.orderBandsLike(
    [
      { themeId: null, ids: ["show", "free"] },
      { themeId: "A", ids: ["a1"] },
      { themeId: "C", ids: ["c1"] },
    ],
    [{ themeId: "C" }, { themeId: null }, { themeId: "A" }],
  );
  assert.deepEqual(keptBands.map((group) => [group.themeId, group.ids]), [
    ["C", ["c1"]],
    [null, ["show", "free"]],
    ["A", ["a1"]],
  ]);

  const source = [
    { themeId: "C", ids: ["c1"] },
    { themeId: null, ids: ["a", "b"] },
    { themeId: "A", ids: ["a1"] },
  ];
  const renamed = arrange.promoteUnthemed(source, ["위", "아래"], "소묘", "N");
  assert.equal(renamed.ok, true);
  if (renamed.ok) {
    assert.equal(renamed.name, "소묘");
    assert.deepEqual(renamed.groups.map((group) => [group.themeId, group.ids]), [
      ["C", ["c1"]],
      ["N", ["a", "b"]],
      [null, []],
      ["A", ["a1"]],
    ]);
    const positions = arrange.themePositionsFromGroups(renamed.groups);
    const placedN = positions.find((row) => row.id === "N");
    const placedC = positions.find((row) => row.id === "C");
    const placedA = positions.find((row) => row.id === "A");
    assert.ok(placedN && placedC && placedA);
    assert.ok(placedN.position < arrange.UNTHEMED_RANK);
    assert.ok(placedC.position < placedN.position);
    assert.ok(placedA.position >= 0);
    const visual = arrange.visualGroups(
      renamed.groups.flatMap((group) => group.ids.map((id) => ({ id, themeId: group.themeId }))),
      positions,
    );
    const visible = visual.filter(
      (group) => group.themeId != null || arrange.showUnthemedBand(positions.length, 0, true, true),
    );
    assert.deepEqual(visible.map((group) => [group.themeId, group.ids]), [
      ["C", ["c1"]],
      ["N", ["a", "b"]],
      ["A", ["a1"]],
    ]);
  }
  assert.deepEqual(source[1].ids, ["a", "b"]);

  const duplicate = arrange.promoteUnthemed(source, ["소묘", "위"], "  소묘  ", "X");
  assert.equal(duplicate.ok, false);
  if (!duplicate.ok) assert.equal(duplicate.reason, "duplicate");
  const blank = arrange.promoteUnthemed(source, [], "   ", "X");
  assert.equal(blank.ok, false);
  if (!blank.ok) assert.equal(blank.reason, "empty");

  const only = [{ themeId: null, ids: ["a", "b", "c"] }];
  const removed = arrange.dismissUnthemed(only);
  assert.equal(removed.ok, true);
  if (removed.ok) {
    assert.equal(removed.pinned, false);
    assert.deepEqual(removed.groups, [{ themeId: null, ids: ["a", "b", "c"] }]);
    assert.equal(arrange.showUnthemedBand(0, removed.groups[0].ids.length, false, true), true);
    assert.equal(arrange.showUnthemedBand(0, removed.groups[0].ids.length, true, removed.pinned), false);
  }
  assert.deepEqual(only[0].ids, ["a", "b", "c"]);

  const blocked = arrange.dismissUnthemed([
    { themeId: null, ids: ["a", "b"] },
    { themeId: "A", ids: ["c"] },
  ]);
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.equal(blocked.reason, "occupied");
  assert.equal(arrange.showUnthemedBand(1, 2, false, true), true);
  assert.equal(arrange.showUnthemedBand(1, 2, true, true), true);

  const cleared = arrange.dismissUnthemed([
    { themeId: null, ids: [] },
    { themeId: "A", ids: ["c"] },
  ]);
  assert.equal(cleared.ok, true);
  if (cleared.ok) {
    assert.equal(cleared.pinned, true);
    assert.deepEqual(cleared.groups[1].ids, ["c"]);
    assert.equal(arrange.showUnthemedBand(1, 0, false, true), true);
    assert.equal(arrange.showUnthemedBand(1, 0, true, cleared.pinned), false);
  }

  assert.equal(arrange.showUnthemedBand(0, 4, false, false), false);

  const marked = arrange.arrangementThemePayload(source, [], { hideUnthemed: true, pinUnthemed: false });
  assert.deepEqual(marked.slice(0, -1), arrange.themePositionsFromGroups(source, []));
  assert.deepEqual(marked[marked.length - 1], { unthemed_hidden: true, unthemed_pinned: false });
  assert.deepEqual(
    arrange.arrangementThemePayload(source, []),
    arrange.themePositionsFromGroups(source, []),
  );

  assert.deepEqual(arrange.selectionAfterMove(["b", "d", "e"], ["b", "d"], true), []);
  assert.deepEqual(arrange.selectionAfterMove(["b", "d"], ["b", "d"], false), ["b", "d"]);
  assert.deepEqual(arrange.selectionAfterMove(["b", "d"], ["a"], true), ["b", "d"]);

  const flatPick = ["a", "b", "c", "d", "e"];
  const ranged = arrange.toggleArrangeSelection(["a"], flatPick, "c", true, "a");
  assert.deepEqual(ranged.selected, ["a", "b", "c"]);
  assert.equal(ranged.anchor, "a");
  const toggledOff = arrange.toggleArrangeSelection(ranged.selected, flatPick, "b", false, ranged.anchor);
  assert.deepEqual(toggledOff.selected, ["a", "c"]);
  assert.equal(toggledOff.anchor, "b");

  const pdfBands = arrange.groupsFrom(
    [
      { id: "a", themeId: null },
      { id: "b", themeId: null },
      { id: "c", themeId: "A" },
      { id: "d", themeId: "A" },
      { id: "e", themeId: "B" },
    ],
    ["A", "B"],
  );
  const dragIds = arrange.arrangeDragIds(["b", "d", "e"], "d");
  assert.deepEqual(dragIds, ["b", "d", "e"]);
  assert.deepEqual(arrange.arrangeDragIds(["b"], "b"), ["b"]);
  assert.deepEqual(arrange.arrangeDragIds(["b", "d"], "a"), ["a"]);
  const landed = arrange.moveBlockToGroup(pdfBands, dragIds, "A", 1);
  assert.deepEqual(landed.map((group) => group.ids), [["a"], ["c", "b", "d", "e"], []]);
  assert.deepEqual(arrange.selectionAfterArrange(["b", "d", "e"], dragIds, pdfBands, landed), []);
  const unmoved = arrange.moveBlockToGroup(pdfBands, ["b"], null, 1);
  assert.equal(arrange.sameGroups(pdfBands, unmoved), true);
  assert.deepEqual(arrange.selectionAfterArrange(["b", "d"], ["b"], pdfBands, unmoved), ["b", "d"]);
  const intoA = arrange.dropIntoTheme(pdfBands, ["a", "b"], "B");
  assert.deepEqual(intoA.find((group) => group.themeId === "B")?.ids, ["e", "a", "b"]);
  assert.deepEqual(intoA.find((group) => group.themeId === null)?.ids, []);
  assert.deepEqual(intoA.find((group) => group.themeId === "A")?.ids, ["c", "d"]);
  assert.deepEqual(arrange.selectionAfterArrange(["a", "b"], ["a", "b"], pdfBands, intoA), []);

  const gesture = {
    included: ["a", "c"],
    picked: ["a", "b"],
    anchor: "a",
    flat: flatPick,
    id: "a",
  };
  const inclusion = arrange.pdfClickResult("inclusion", { ...gesture, include: false });
  assert.deepEqual(inclusion.included, ["c"]);
  assert.deepEqual(inclusion.picked, ["a", "b"]);
  assert.equal(inclusion.href, null);
  assert.equal(inclusion.wording, false);
  const orderPress = arrange.pdfClickResult("row", gesture);
  assert.deepEqual(orderPress.included, ["a", "c"]);
  assert.deepEqual(orderPress.picked, ["b"]);
  assert.equal(orderPress.href, null);
  const viewPress = arrange.pdfClickResult("view", gesture);
  assert.equal(viewPress.href, "/artwork/a");
  assert.deepEqual(viewPress.included, ["a", "c"]);
  assert.deepEqual(viewPress.picked, ["a", "b"]);
  const wordingPress = arrange.pdfClickResult("wording", gesture);
  assert.equal(wordingPress.wording, true);
  assert.deepEqual(wordingPress.included, ["a", "c"]);
  assert.deepEqual(wordingPress.picked, ["a", "b"]);
  assert.equal(wordingPress.href, null);

  const savedPdf = {
    ids: ["a", "b", "c", "d"],
    themeOf: { a: null, b: null, c: "A", d: "A" } as Record<string, string | null>,
    themeIds: ["A"],
  };
  const pdfWorks = new Map([
    ["a", { year: 2020, areaCm2: 9 }],
    ["b", { year: 1990, areaCm2: 1 }],
    ["c", { year: 2010, areaCm2: 4 }],
    ["d", { year: 2000, areaCm2: 3 }],
  ]);
  const shown = arrange.pdfDisplayedOrder(savedPdf, pdfWorks, "yearAsc");
  assert.equal(shown.saves, false);
  assert.deepEqual(shown.themeOf, savedPdf.themeOf);
  assert.deepEqual(shown.themeIds, ["A"]);
  const shownBands = arrange.visualGroups(
    shown.order.map((id) => ({ id, themeId: shown.themeOf[id] ?? null })),
    [{ id: "A", position: 0 }],
  );
  assert.deepEqual(shownBands.find((group) => group.themeId === null)?.ids, ["b", "a"]);
  assert.deepEqual(shownBands.find((group) => group.themeId === "A")?.ids, ["d", "c"]);
  const nudged = arrange.moveBlockToGroup(shownBands, ["a"], null, 0);
  const committed = arrange.pdfArrangeCommit(nudged, ["A"], { showThemes: false, included: ["b", "c"] });
  assert.equal(committed.sort, "manual");
  assert.equal(committed.showThemes, false);
  assert.deepEqual(committed.included, ["b", "c"]);
  assert.equal(committed.themeOf.a, null);
  assert.equal(committed.themeOf.c, "A");
  assert.equal(committed.themeOf.d, "A");
  assert.deepEqual(committed.order, ["a", "b", "d", "c"]);

  const panel = readFileSync(`${root}/src/components/board/SelectionPdfPanel.tsx`, "utf8");
  assert.equal(panel.includes("pdfArrangeCommit"), true);
  assert.equal(panel.includes("pdfDisplayedOrder"), true);
  assert.equal(panel.includes("pdfClickResult"), true);
  assert.equal(panel.includes("boards.arrange.view"), true);
  assert.equal(panel.includes("SELECTION_SCREEN_VARIANT"), true);
  assert.equal(panel.includes("loadSelectionPrintImages"), false);
  assert.equal(panel.includes("const [showThemes, setShowThemes] = useState(false)"), true);
  assert.equal(panel.includes('t("boards.pdf.themes")'), true);
  const arrangeFn = panel.slice(panel.indexOf("const arrangePdf"), panel.indexOf("const generate"));
  assert.equal(arrangeFn.includes("setShowThemes"), false);
  assert.equal(arrangeFn.includes("onPersist"), true);
  const sortEffect = panel.slice(panel.indexOf("if (sortRef.current === \"manual\")"), panel.indexOf("const selectedIds"));
  assert.equal(sortEffect.includes("onPersist"), false);
  assert.equal(sortEffect.includes("pdfDisplayedOrder"), true);
  assert.equal(list.includes("toggleArrangeSelection"), true);
  assert.equal(list.includes("arrangeDragIds"), true);
  assert.equal(list.includes("selectionAfterArrange"), true);
  assert.equal(list.includes("draggable={false}"), true);
  assert.equal(list.includes("WebkitUserSelect"), true);
  assert.equal(list.includes('event.preventDefault()'), true);

  const inch = arrange.workAreaCm2({ size: "26x20", sizeUnit: "in" });
  assert.ok(inch != null && Math.abs(inch - 66.04 * 50.8) < 1e-6);
  assert.equal(
    arrange.workAreaCm2({
      size: "10x10",
      sizeUnit: "cm",
      widthCm: 10,
      heightCm: 20,
      dimsConfirmedAt: "2026-01-01",
    }),
    200,
  );
  assert.equal(arrange.workAreaCm2({ size: "91x72" }), null);

  const sortFacts = new Map<string, { year: number | null; areaCm2: number | null }>([
    ["c1", { year: 2020, areaCm2: 8 }],
    ["c2", { year: 1990, areaCm2: 2 }],
    ["c3", { year: 1990, areaCm2: 5 }],
    ["a", { year: 2010, areaCm2: 9 }],
    ["b", { year: 2000, areaCm2: null }],
    ["missing", { year: null, areaCm2: 1 }],
    ["a1", { year: 1980, areaCm2: 4 }],
  ]);
  const sortArt = new Set(["c1", "c2", "c3", "a", "b", "missing", "a1"]);
  const sortBands = [
    { themeId: "C", ids: ["c1", "c2", "c3"] },
    { themeId: null, ids: ["show", "a", "missing", "b"] },
    { themeId: "A", ids: ["a1"] },
  ];
  const byYear = arrange.sortedSelectionGroups(sortBands, sortFacts, sortArt, "yearAsc");
  assert.deepEqual(byYear.map((group) => [group.themeId, group.ids]), [
    ["C", ["c2", "c3", "c1"]],
    [null, ["show", "b", "a", "missing"]],
    ["A", ["a1"]],
  ]);
  assert.deepEqual(arrange.themePositionsFromGroups(byYear), arrange.themePositionsFromGroups(sortBands));
  const byYearDesc = arrange.sortedSelectionGroups(sortBands, sortFacts, sortArt, "yearDesc");
  assert.deepEqual(byYearDesc[0].ids, ["c1", "c2", "c3"]);
  assert.deepEqual(byYearDesc[1].ids, ["show", "a", "b", "missing"]);
  const byArea = arrange.sortedSelectionGroups(sortBands, sortFacts, sortArt, "areaAsc");
  assert.deepEqual(byArea[0].ids, ["c2", "c3", "c1"]);
  assert.deepEqual(byArea[1].ids, ["show", "missing", "a", "b"]);
  const byAreaDesc = arrange.sortedSelectionGroups(sortBands, sortFacts, sortArt, "areaDesc");
  assert.deepEqual(byAreaDesc[0].ids, ["c1", "c3", "c2"]);
  assert.deepEqual(byAreaDesc[1].ids, ["show", "a", "missing", "b"]);
  const keptOrder = arrange.sortedSelectionGroups(sortBands, sortFacts, sortArt, "selection");
  assert.deepEqual(keptOrder, sortBands);
  const flatBands = [{ themeId: null, ids: ["show", "c1", "c2", "missing"] }];
  const flatYear = arrange.sortedSelectionGroups(flatBands, sortFacts, sortArt, "yearAsc");
  assert.deepEqual(flatYear, [{ themeId: null, ids: ["show", "c2", "c1", "missing"] }]);

  const titled = [
    { id: "old-ha", year: 1990, areaCm2: 1, title: "하", selectionIndex: 0 },
    { id: "new-ga", year: 2020, areaCm2: 1, title: "가", selectionIndex: 1 },
    { id: "none-ha", year: null, areaCm2: 1, title: "하", selectionIndex: 2 },
    { id: "none-ga", year: null, areaCm2: 1, title: "가", selectionIndex: 3 },
    { id: "none-empty", year: null, areaCm2: null, title: "  ", selectionIndex: 4 },
  ];
  const yearThenTitle = sortOrder.sortWorks(titled, [
    { kind: "year", direction: "asc" },
    { kind: "title", direction: "desc" },
  ]);
  assert.deepEqual(yearThenTitle.map((row) => row.id), ["old-ha", "new-ga", "none-ha", "none-ga", "none-empty"]);
  const yearDescThenTitle = sortOrder.sortWorks(titled, [
    { kind: "year", direction: "desc" },
    { kind: "title", direction: "desc" },
  ]);
  assert.deepEqual(yearDescThenTitle.map((row) => row.id), ["new-ga", "old-ha", "none-ha", "none-ga", "none-empty"]);

  const numerals = sortOrder.sortWorks(
    [
      { id: "ten", year: 2000, areaCm2: null, title: "10", selectionIndex: 0 },
      { id: "two", year: 2000, areaCm2: null, title: "2", selectionIndex: 1 },
      { id: "nine", year: 2000, areaCm2: null, title: "작품 9", selectionIndex: 2 },
      { id: "workTen", year: 2000, areaCm2: null, title: "작품 10", selectionIndex: 3 },
      { id: "workTwo", year: 2000, areaCm2: null, title: "작품 2", selectionIndex: 4 },
    ],
    "titleAsc",
  );
  assert.deepEqual(numerals.map((row) => row.id), ["two", "ten", "workTwo", "nine", "workTen"]);

  const hangul = sortOrder.sortWorks(
    [
      { id: "da", year: null, areaCm2: null, title: "다람쥐", selectionIndex: 0 },
      { id: "ga", year: null, areaCm2: null, title: "가을", selectionIndex: 1 },
      { id: "na", year: null, areaCm2: null, title: "나비", selectionIndex: 2 },
      { id: "empty", year: null, areaCm2: null, title: "", selectionIndex: 3 },
    ],
    "titleAsc",
  );
  assert.deepEqual(hangul.map((row) => row.id), ["ga", "na", "da", "empty"]);
  const hangulDesc = sortOrder.sortWorks(hangul, "titleDesc");
  assert.deepEqual(hangulDesc.map((row) => row.id), ["da", "na", "ga", "empty"]);

  const cased = sortOrder.sortWorks(
    [
      { id: "b", year: null, areaCm2: null, title: "Banana", selectionIndex: 0 },
      { id: "a2", year: null, areaCm2: null, title: "apple", selectionIndex: 1 },
      { id: "a1", year: null, areaCm2: null, title: "Apple", selectionIndex: 2 },
    ],
    "titleAsc",
  );
  assert.deepEqual(cased.map((row) => row.id), ["a2", "a1", "b"]);

  let rules = sortOrder.stackSort([], "yearAsc");
  rules = sortOrder.stackSort(rules, "titleDesc");
  assert.deepEqual(rules, [
    { kind: "year", direction: "asc" },
    { kind: "title", direction: "desc" },
  ]);
  rules = sortOrder.stackSort(rules, "yearDesc");
  assert.deepEqual(rules, [
    { kind: "year", direction: "desc" },
    { kind: "title", direction: "desc" },
  ]);
  assert.equal(rules.filter((item) => item.kind === "year").length, 1);
  const withArea = sortOrder.stackSort(rules, "areaAsc");
  const three = sortOrder.stackSort(withArea, "titleAsc");
  assert.deepEqual(three, [
    { kind: "year", direction: "desc" },
    { kind: "title", direction: "asc" },
    { kind: "area", direction: "asc" },
  ]);
  assert.equal(three.filter((item) => item.kind === "year").length, 1);
  assert.deepEqual(sortOrder.stackSort(three, "selection"), []);
  assert.deepEqual(sortOrder.sortWorks(titled, "selection").map((row) => row.id), titled.map((row) => row.id));

  const titleBands = [
    { themeId: "A", ids: ["old-ha", "new-ga", "none-ha", "none-ga", "none-empty"] },
    { themeId: null, ids: ["show", "ten", "two"] },
    { themeId: "B", ids: ["da", "ga", "na"] },
  ];
  const titleFacts = new Map<string, { year: number | null; areaCm2: number | null; title: string | null }>([
    ["old-ha", { year: 1990, areaCm2: 1, title: "하" }],
    ["new-ga", { year: 2020, areaCm2: 1, title: "가" }],
    ["none-ha", { year: null, areaCm2: 1, title: "하" }],
    ["none-ga", { year: null, areaCm2: 1, title: "가" }],
    ["none-empty", { year: null, areaCm2: null, title: "" }],
    ["ten", { year: 2000, areaCm2: 5, title: "10" }],
    ["two", { year: 2000, areaCm2: 5, title: "2" }],
    ["da", { year: 1980, areaCm2: 1, title: "다람쥐" }],
    ["ga", { year: 1980, areaCm2: 1, title: "가을" }],
    ["na", { year: 1980, areaCm2: 1, title: "나비" }],
  ]);
  const titleArt = new Set([...titleFacts.keys()]);
  const stackedBands = arrange.sortedSelectionGroups(titleBands, titleFacts, titleArt, [
    { kind: "year", direction: "asc" },
    { kind: "title", direction: "desc" },
  ]);
  assert.deepEqual(stackedBands.map((group) => group.themeId), ["A", null, "B"]);
  assert.deepEqual(stackedBands[0].ids, ["old-ha", "new-ga", "none-ha", "none-ga", "none-empty"]);
  assert.deepEqual(stackedBands[1].ids, ["show", "ten", "two"]);
  assert.deepEqual(stackedBands[2].ids, ["da", "na", "ga"]);
  assert.deepEqual(arrange.themePositionsFromGroups(stackedBands), arrange.themePositionsFromGroups(titleBands));
  const titleOnly = arrange.sortedSelectionGroups(titleBands, titleFacts, titleArt, "titleAsc");
  assert.deepEqual(titleOnly.map((group) => group.themeId), ["A", null, "B"]);
  assert.deepEqual(titleOnly[0].ids, ["new-ga", "none-ga", "old-ha", "none-ha", "none-empty"]);
  assert.deepEqual(titleOnly[1].ids, ["show", "two", "ten"]);
  assert.deepEqual(titleOnly[2].ids, ["ga", "na", "da"]);
  const keptStack = arrange.sortedSelectionGroups(titleBands, titleFacts, titleArt, []);
  assert.deepEqual(keptStack, titleBands);

  const pdfStacked = arrange.pdfDisplayedOrder(
    {
      ids: ["new-ga", "old-ha", "none-ha", "none-empty"],
      themeOf: { "new-ga": "A", "old-ha": "A", "none-ha": "A", "none-empty": null },
      themeIds: ["A"],
    },
    titleFacts,
    [
      { kind: "year", direction: "asc" },
      { kind: "title", direction: "desc" },
    ],
  );
  assert.equal(pdfStacked.saves, false);
  assert.deepEqual(pdfStacked.themeIds, ["A"]);
  assert.deepEqual(pdfStacked.themeOf, { "new-ga": "A", "old-ha": "A", "none-ha": "A", "none-empty": null });
  assert.deepEqual(
    pdfStacked.order.filter((id) => pdfStacked.themeOf[id] === "A"),
    ["old-ha", "new-ga", "none-ha"],
  );
  assert.deepEqual(
    pdfStacked.order.filter((id) => pdfStacked.themeOf[id] == null),
    ["none-empty"],
  );

  const orderSrc = readFileSync(`${root}/src/lib/selectionPdf/order.ts`, "utf8");
  assert.equal(orderSrc.includes('new Intl.Collator(["ko", "en"], { numeric: true, sensitivity: "base" })'), true);
  assert.equal(readFileSync(`${root}/src/lib/shortlists/arrange.ts`, "utf8").includes("Intl.Collator"), false);
  assert.equal(page.includes("Intl.Collator"), false);
  assert.equal(panel.includes("Intl.Collator"), false);

  assert.equal(page.includes("sortedSelectionGroups"), true);
  assert.equal(page.includes("workAreaCm2"), true);
  assert.equal(page.includes("boards.arrange.sort"), true);
  assert.equal(page.includes("setListSort(\"selection\")"), true);
  assert.equal(page.includes("setSortStack([])"), true);
  assert.equal(page.includes("boards.arrange.sort.add"), true);
  assert.equal(page.includes("stackSort"), true);
  const sortApply = page.slice(page.indexOf("const applyListSort"), page.indexOf("const addTheme"));
  assert.equal(sortApply.includes("persistArrangement"), true);
  assert.equal(sortApply.includes("stackSort"), true);
  assert.equal(sortApply.includes("fetch("), false);
  assert.equal(panel.includes("boards.arrange.sort"), false);
  assert.equal(panel.includes("\"titleAsc\""), true);
  assert.equal(panel.includes("\"titleDesc\""), true);
  assert.equal(panel.includes("boards.pdf.sort.add"), true);
  assert.equal(panel.includes("stackSort"), true);
  assert.equal(panel.includes("pdfDisplayedOrder"), true);
  const addWorks = readFileSync(`${root}/src/components/board/SelectionAddWorks.tsx`, "utf8");
  assert.equal(addWorks.includes("{extra}"), true);

  console.log("selection-arrange: ok");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
