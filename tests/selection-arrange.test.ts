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

  console.log("selection-arrange: ok");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
