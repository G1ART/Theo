import { dimensionCaption } from "@/lib/selectionPdf/caption";
import {
  criteriaOf,
  sortWorks,
  type SortCriterion,
  type SortKey,
} from "@/lib/selectionPdf/order";

export { stackSort, withoutSortKind, sortKeyOf } from "@/lib/selectionPdf/order";
export type { SortCriterion, SortKind } from "@/lib/selectionPdf/order";

/** One band of a selection. `themeId` null is the unthemed band. */
export type Group = {
  themeId: string | null;
  ids: string[];
};

/**
 * One line under a selection title. Empty parts are left out.
 * Order matches the artwork detail: artist, year, medium, physical size.
 */
export function selectionRowFacts(parts: {
  artist?: string | null;
  year?: string | null;
  medium?: string | null;
  size?: string | null;
}): string {
  return [parts.artist, parts.year, parts.medium, parts.size]
    .map((part) => (part ?? "").replace(/\s+/g, " ").trim())
    .filter((part) => part.length > 0)
    .join(" · ");
}

/**
 * Works with no theme sort at this rank. A theme position smaller than
 * this is the band above them, so a new theme can sit at the top of the
 * screen without pushing the unthemed works out of place.
 */
export const UNTHEMED_RANK = -1;

export type PdfSection = {
  /** Footer label when theme names are printed. Null is the unthemed band. */
  title: string | null;
  ids: string[];
};

type Positioned = {
  position: number;
  createdAt: string;
  themeId?: string | null;
};

/**
 * Selection order. With no themes this is the existing position order.
 * Unthemed rows use `UNTHEMED_RANK`. Themes with a smaller position come
 * first; themes at 0 and above follow the unthemed rows. Nothing is
 * renumbered here.
 */
export function orderSelectionItems<T extends Positioned>(
  items: readonly T[],
  themes: readonly { id: string; position: number }[] = [],
): T[] {
  const themePos = new Map(themes.map((theme) => [theme.id, theme.position]));
  const themed = themes.length > 0;
  return [...items].sort((a, b) => {
    if (themed) {
      const aRank = a.themeId != null && themePos.has(a.themeId) ? themePos.get(a.themeId)! : UNTHEMED_RANK;
      const bRank = b.themeId != null && themePos.has(b.themeId) ? themePos.get(b.themeId)! : UNTHEMED_RANK;
      if (aRank !== bRank) return aRank - bRank;
    }
    if (a.position !== b.position) return a.position - b.position;
    if (a.createdAt === b.createdAt) return 0;
    return a.createdAt < b.createdAt ? -1 : 1;
  });
}

/** Bucket rows into the unthemed band plus every theme, including empty ones. */
export function groupsFrom(
  rows: readonly { id: string; themeId: string | null }[],
  themeIds: readonly string[],
): Group[] {
  const known = new Set(themeIds);
  const buckets = new Map<string, string[]>();
  for (const id of themeIds) buckets.set(id, []);
  const unthemed: string[] = [];
  for (const row of rows) {
    if (row.themeId && known.has(row.themeId)) buckets.get(row.themeId)!.push(row.id);
    else unthemed.push(row.id);
  }
  return [
    { themeId: null, ids: unthemed },
    ...themeIds.map((id) => ({ themeId: id, ids: buckets.get(id) ?? [] })),
  ];
}

/**
 * Lift the selected ids, keeping their current relative order, and insert
 * them as one block. `visualGap` is the gap in the target band *before*
 * the block is removed (0 = before the first row, length = after the last).
 */
export function moveBlockToGroup(
  groups: readonly Group[],
  selectedIds: readonly string[],
  targetThemeId: string | null,
  visualGap: number,
): Group[] {
  const wanted = new Set<string>();
  for (const id of selectedIds) {
    if (id) wanted.add(id);
  }
  const block: string[] = [];
  const seen = new Set<string>();
  for (const group of groups) {
    for (const id of group.ids) {
      if (!wanted.has(id) || seen.has(id)) continue;
      seen.add(id);
      block.push(id);
    }
  }
  if (block.length === 0) {
    return groups.map((group) => ({ themeId: group.themeId, ids: [...group.ids] }));
  }
  const removed = new Set(block);
  let placed = false;
  const next = groups.map((group) => {
    const ids = group.ids.filter((id) => !removed.has(id));
    if (group.themeId !== targetThemeId) return { themeId: group.themeId, ids };
    placed = true;
    const gap = Number.isFinite(visualGap) ? Math.floor(visualGap) : 0;
    const keptBefore = group.ids
      .slice(0, Math.max(0, gap))
      .filter((id) => !removed.has(id)).length;
    const at = Math.max(0, Math.min(ids.length, keptBefore));
    return {
      themeId: group.themeId,
      ids: [...ids.slice(0, at), ...block, ...ids.slice(at)],
    };
  });
  if (!placed) next.push({ themeId: targetThemeId, ids: [...block] });
  return next;
}

/** Position for a theme that should appear above every current band. */
export function positionForNewTheme(positions: readonly number[]): number {
  let least = UNTHEMED_RANK;
  for (const position of positions) {
    if (position < least) least = position;
  }
  return least - 1;
}

/**
 * Split themes that render above the unthemed band from the ones that
 * stay after it. With nothing above that band, `below` keeps the given order.
 */
export function themesAroundUnthemed<T extends { position?: number }>(
  themes: readonly T[],
): { above: T[]; below: T[] } {
  const lifted = themes.some((theme) => typeof theme.position === "number" && theme.position < UNTHEMED_RANK);
  if (!lifted) return { above: [], below: [...themes] };
  const ranked = themes.map((theme, index) => ({
    theme,
    index,
    position: typeof theme.position === "number" ? theme.position : Number.POSITIVE_INFINITY,
  }));
  ranked.sort((a, b) => a.position - b.position || a.index - b.index);
  const above: T[] = [];
  const below: T[] = [];
  for (const row of ranked) {
    if (row.position < UNTHEMED_RANK) above.push(row.theme);
    else below.push(row.theme);
  }
  return { above, below };
}

/**
 * Screen order. New themes (position below the unthemed rank) come first,
 * then works with no theme, then the themes that were already there.
 * Callers that do not pass those positions keep unthemed-first.
 */
export function visualGroups(
  rows: readonly { id: string; themeId: string | null }[],
  themes: readonly { id: string; position?: number }[],
): Group[] {
  const { above, below } = themesAroundUnthemed(themes);
  if (above.length === 0) return groupsFrom(rows, themes.map((theme) => theme.id));
  const themeIds = [...above, ...below].map((theme) => theme.id);
  const grouped = groupsFrom(rows, themeIds);
  const byTheme = new Map(grouped.map((group) => [group.themeId, group]));
  const unthemed = byTheme.get(null) ?? { themeId: null, ids: [] as string[] };
  return [
    ...above.map((theme) => byTheme.get(theme.id) ?? { themeId: theme.id, ids: [] }),
    unthemed,
    ...below.map((theme) => byTheme.get(theme.id) ?? { themeId: theme.id, ids: [] }),
  ];
}

/** Drop works into a theme, after the works already in that band. */
export function dropIntoTheme(
  groups: readonly Group[],
  selectedIds: readonly string[],
  themeId: string | null,
): Group[] {
  const band = groups.find((group) => group.themeId === themeId);
  return moveBlockToGroup(groups, selectedIds, themeId, band?.ids.length ?? 0);
}

/** Move one theme band. The unthemed band stays where it is and is not a theme. */
export function moveThemeGroup(
  groups: readonly Group[],
  themeId: string,
  overThemeId: string,
  edge: "before" | "after",
): Group[] {
  const copy = (list: readonly Group[]) => list.map((group) => ({ themeId: group.themeId, ids: [...group.ids] }));
  if (!themeId || themeId === overThemeId) return copy(groups);
  const from = groups.findIndex((group) => group.themeId === themeId);
  if (from < 0) return copy(groups);
  const moving = { themeId: groups[from].themeId, ids: [...groups[from].ids] };
  const rest = groups.filter((group) => group.themeId !== themeId);
  let at = rest.findIndex((group) => group.themeId === overThemeId);
  if (at < 0) return copy(groups);
  if (edge === "after") at += 1;
  const next = [...rest.slice(0, at), moving, ...rest.slice(at)];
  return next.map((group) => ({ themeId: group.themeId, ids: [...group.ids] }));
}

/**
 * Positions implied by visual band order. Themes before the unthemed band
 * stay above it. Themes after it are 0, 1, 2… Theme ids missing from the
 * groups are appended after that band.
 */
export function themePositionsFromGroups(
  groups: readonly Group[],
  extraThemeIds: readonly string[] = [],
): { id: string; position: number }[] {
  const cut = groups.findIndex((group) => group.themeId == null);
  const take = (list: readonly Group[]) => {
    const ids: string[] = [];
    for (const group of list) {
      if (!group.themeId || ids.includes(group.themeId)) continue;
      ids.push(group.themeId);
    }
    return ids;
  };
  const above = take(cut < 0 ? [] : groups.slice(0, cut));
  const below = take(cut < 0 ? groups : groups.slice(cut + 1));
  for (const id of extraThemeIds) {
    if (!id || above.includes(id) || below.includes(id)) continue;
    below.push(id);
  }
  return [
    ...above.map((id, index) => ({ id, position: UNTHEMED_RANK - above.length + index })),
    ...below.map((id, index) => ({ id, position: index })),
  ];
}

/** Reorder bands to match a template. Bands the template skips stay at the end, ids unchanged. */
export function orderBandsLike(
  groups: readonly Group[],
  template: readonly { themeId: string | null }[],
): Group[] {
  const byTheme = new Map<string | null, Group>();
  for (const group of groups) {
    if (!byTheme.has(group.themeId)) byTheme.set(group.themeId, { themeId: group.themeId, ids: [...group.ids] });
  }
  const next: Group[] = [];
  const used = new Set<string | null>();
  for (const band of template) {
    if (used.has(band.themeId)) continue;
    const group = byTheme.get(band.themeId);
    if (!group) continue;
    used.add(band.themeId);
    next.push(group);
  }
  for (const group of groups) {
    if (used.has(group.themeId)) continue;
    used.add(group.themeId);
    next.push({ themeId: group.themeId, ids: [...group.ids] });
  }
  return next;
}

/** Move one theme in the theme list. The unthemed band is not a theme. */
export function moveTheme(themeIds: readonly string[], themeId: string, visualGap: number): string[] {
  const from = themeIds.indexOf(themeId);
  if (from < 0) return [...themeIds];
  const without = themeIds.filter((id) => id !== themeId);
  let at = Number.isFinite(visualGap) ? Math.floor(visualGap) : 0;
  if (from < at) at -= 1;
  at = Math.max(0, Math.min(without.length, at));
  return [...without.slice(0, at), themeId, ...without.slice(at)];
}

/** One step for the keyboard control. Crossing a band changes theme. */
export function stepItem(groups: readonly Group[], id: string, dir: -1 | 1): Group[] {
  let groupIndex = -1;
  let index = -1;
  groups.forEach((group, gIndex) => {
    const found = group.ids.indexOf(id);
    if (found >= 0) {
      groupIndex = gIndex;
      index = found;
    }
  });
  if (groupIndex < 0) return groups.map((group) => ({ themeId: group.themeId, ids: [...group.ids] }));
  if (dir < 0) {
    if (index > 0) return moveBlockToGroup(groups, [id], groups[groupIndex].themeId, index - 1);
    if (groupIndex === 0) return groups.map((group) => ({ themeId: group.themeId, ids: [...group.ids] }));
    const previous = groups[groupIndex - 1];
    return moveBlockToGroup(groups, [id], previous.themeId, previous.ids.length);
  }
  const group = groups[groupIndex];
  if (index < group.ids.length - 1) return moveBlockToGroup(groups, [id], group.themeId, index + 2);
  if (groupIndex >= groups.length - 1) {
    return groups.map((row) => ({ themeId: row.themeId, ids: [...row.ids] }));
  }
  return moveBlockToGroup(groups, [id], groups[groupIndex + 1].themeId, 0);
}

type ThemedWork = {
  id: string;
  year: number | null;
  areaCm2: number | null;
  title?: string | null;
};

type WorkFacts = {
  year: number | null;
  areaCm2: number | null;
  title?: string | null;
};

/**
 * Auto-sort. With no themes, the whole selection sorts as it does today.
 * With themes, each band sorts on its own. Theme order and membership stay.
 */
export function sortWithinThemes<T extends ThemedWork>(
  groups: readonly { themeId: string | null; items: readonly T[] }[],
  key: SortKey | readonly SortCriterion[],
  themed: boolean,
): { themeId: string | null; items: T[] }[] {
  const sortBand = (items: readonly T[]) =>
    sortWorks(
      items.map((item, index) => ({ ...item, selectionIndex: index })),
      key,
    );
  if (!themed) {
    return [{ themeId: null, items: sortBand(groups.flatMap((group) => group.items)) }];
  }
  return groups.map((group) => ({
    themeId: group.themeId,
    items: sortBand(group.items),
  }));
}

/**
 * PDF bands. A theme above the unthemed rank comes before those works.
 * Otherwise unthemed works stay first. Empty themes are omitted.
 * Unthemed works contribute no title. Order inside a band follows `order`.
 * A title is only a footer label. It does not add a page.
 */
export function pdfSections(
  order: readonly string[],
  themeOf: ReadonlyMap<string, string | null>,
  themes: readonly { id: string; name: string; position?: number }[],
): PdfSection[] {
  const known = new Set(themes.map((theme) => theme.id));
  const anyThemed = order.some((id) => {
    const themeId = themeOf.get(id);
    return themeId != null && known.has(themeId);
  });
  if (!anyThemed) return [{ title: null, ids: order.filter((id) => !!id) }];
  const buckets = new Map<string | null, string[]>();
  buckets.set(null, []);
  for (const theme of themes) buckets.set(theme.id, []);
  for (const id of order) {
    if (!id) continue;
    const themeId = themeOf.get(id) ?? null;
    const key = themeId != null && buckets.has(themeId) ? themeId : null;
    buckets.get(key)!.push(id);
  }
  const sections: PdfSection[] = [];
  const unthemed = buckets.get(null) ?? [];
  const emitTheme = (theme: { id: string; name: string }) => {
    const ids = buckets.get(theme.id) ?? [];
    if (ids.length === 0) return;
    const title = theme.name.trim().slice(0, 80);
    sections.push({ title: title || null, ids });
  };
  const placed = themesAroundUnthemed(themes);
  if (placed.above.length === 0) {
    if (unthemed.length > 0) sections.push({ title: null, ids: unthemed });
    for (const theme of themes) emitTheme(theme);
    return sections;
  }
  for (const theme of placed.above) emitTheme(theme);
  if (unthemed.length > 0) sections.push({ title: null, ids: unthemed });
  for (const theme of placed.below) emitTheme(theme);
  return sections;
}

/** One page per work. Theme names do not add a page. */
export function pdfPageCount(sections: readonly PdfSection[]): number {
  return sections.reduce((sum, section) => sum + section.ids.length, 0);
}

/**
 * Footer label for one work. Off, blank, and unthemed bands print nothing.
 * A stored theme name is unchanged; this only decides what this PDF prints.
 */
export function printedThemeName(showThemes: boolean, title: string | null | undefined): string | null {
  if (showThemes !== true) return null;
  const clean = (title ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  return clean.length > 0 ? clean : null;
}

/** Theme name for every work in a band, including works after the first. */
export function themeLabels(sections: readonly PdfSection[]): Map<string, string | null> {
  const map = new Map<string, string | null>();
  for (const section of sections) {
    const title = printedThemeName(true, section.title);
    for (const id of section.ids) map.set(id, title);
  }
  return map;
}

export function normalizePdfSections(
  input: readonly { title?: string | null; ids?: readonly string[] | null }[],
  allowed: ReadonlySet<string>,
): PdfSection[] {
  const seen = new Set<string>();
  const sections: PdfSection[] = [];
  for (const section of input) {
    const ids: string[] = [];
    for (const id of section.ids ?? []) {
      if (!id || seen.has(id) || !allowed.has(id)) continue;
      seen.add(id);
      ids.push(id);
    }
    if (ids.length === 0) continue;
    const title = (section.title ?? "").trim().slice(0, 80);
    sections.push({ title: title || null, ids });
  }
  return sections;
}

/**
 * Artwork-only drag saved back onto a list that also holds exhibitions.
 * Exhibitions keep their theme and stay in the same slots. The new artwork
 * order fills the slots the artworks already occupied.
 */
export function placeArtworks(
  current: readonly Group[],
  artworks: readonly Group[],
  artworkIds: ReadonlySet<string>,
): Group[] {
  const nextArt = new Map(artworks.map((group) => [group.themeId, group.ids]));
  const themeIds: (string | null)[] = [];
  const push = (themeId: string | null) => {
    if (!themeIds.includes(themeId)) themeIds.push(themeId);
  };
  push(null);
  for (const group of artworks) push(group.themeId);
  for (const group of current) push(group.themeId);
  return themeIds.map((themeId) => {
    const currentIds = current.find((group) => group.themeId === themeId)?.ids ?? [];
    const next = nextArt.get(themeId) ?? [];
    const out: string[] = [];
    let cursor = 0;
    for (const id of currentIds) {
      if (!artworkIds.has(id)) {
        out.push(id);
        continue;
      }
      if (cursor < next.length) out.push(next[cursor]);
      cursor += 1;
    }
    while (cursor < next.length) out.push(next[cursor++]);
    return { themeId, ids: out };
  });
}

/** Saved-order choices on the selection page. A stack of these writes that order. */
export const SELECTION_SORTS = [
  "selection",
  "yearAsc",
  "yearDesc",
  "areaAsc",
  "areaDesc",
  "titleAsc",
  "titleDesc",
] as const;
export type SelectionSort = (typeof SELECTION_SORTS)[number];

/**
 * Physical area the selection PDF already prints: confirmed centimetres
 * when the work has them, otherwise the size string. Missing stays null.
 */
export function workAreaCm2(input: {
  size?: string | null;
  sizeUnit?: string | null;
  widthCm?: number | null;
  heightCm?: number | null;
  depthCm?: number | null;
  dimsConfirmedAt?: string | null;
}): number | null {
  const area = dimensionCaption(input).areaCm2;
  return typeof area === "number" && Number.isFinite(area) ? area : null;
}

/**
 * Sort works inside each theme, or the whole list when there is no theme.
 * Exhibitions keep their slots. Theme order and membership stay.
 * An empty stack, `selection`, and `manual` leave the groups as they are.
 * Missing year or area stays at the end of that key; later keys still apply there.
 */
export function sortedSelectionGroups<T extends WorkFacts>(
  groups: readonly Group[],
  facts: ReadonlyMap<string, T>,
  artworkIds: ReadonlySet<string>,
  key: SortKey | readonly SortCriterion[],
): Group[] {
  if (criteriaOf(key).length === 0) {
    return groups.map((group) => ({ themeId: group.themeId, ids: [...group.ids] }));
  }
  const themed = groups.some((group) => group.themeId != null);
  const artworkGroups = groups.map((group) => ({
    themeId: group.themeId,
    items: group.ids.flatMap((id) => {
      if (!artworkIds.has(id)) return [];
      const fact = facts.get(id);
      return [{
        id,
        year: fact?.year ?? null,
        areaCm2: fact?.areaCm2 ?? null,
        title: fact?.title ?? null,
      }];
    }),
  }));
  const sorted = sortWithinThemes(artworkGroups, key, themed);
  const artOnly = sorted.map((group) => ({
    themeId: group.themeId,
    ids: group.items.map((item) => item.id),
  }));
  return orderBandsLike(placeArtworks(groups, artOnly, artworkIds), groups);
}

export function sameIds(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((id, index) => id === b[index]);
}

/**
 * Multi-select drops after a move that included a chosen work and changed
 * its place. A cancelled drag, or stepping a work that was not chosen,
 * keeps the set.
 */
export function selectionAfterMove(
  selected: readonly string[],
  movedIds: readonly string[],
  changed: boolean,
): string[] {
  if (!changed) return [...selected];
  for (const id of movedIds) {
    if (selected.includes(id)) return [];
  }
  return [...selected];
}

function presentId(id: string | null | undefined): string | null {
  if (typeof id !== "string") return null;
  const trimmed = id.trim();
  return trimmed ? trimmed : null;
}

/**
 * Selection arrange list. The row, thumbnail, and title do not navigate.
 * The view control opens the existing detail: `/artwork/:id`, or `/e/:id`
 * when the row is an exhibition. An artwork wins when both are set.
 */
export function arrangeViewHref(
  source: "row" | "view",
  target: { artworkId?: string | null; exhibitionId?: string | null },
): string | null {
  if (source !== "view") return null;
  const artworkId = presentId(target.artworkId);
  if (artworkId) return `/artwork/${artworkId}`;
  const exhibitionId = presentId(target.exhibitionId);
  if (exhibitionId) return `/e/${exhibitionId}`;
  return null;
}

export function sameGroups(a: readonly Group[], b: readonly Group[]): boolean {
  if (a.length !== b.length) return false;
  return a.every(
    (group, index) => group.themeId === b[index]?.themeId && sameIds(group.ids, b[index]?.ids ?? []),
  );
}

/** One chosen row drags alone. Two or more chosen rows move as one block. */
export function arrangeDragIds(selected: readonly string[], activeId: string): string[] {
  const picked: string[] = [];
  const seen = new Set<string>();
  for (const id of selected) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    picked.push(id);
  }
  if (!activeId || !seen.has(activeId) || picked.length < 2) return activeId ? [activeId] : [];
  return picked;
}

/**
 * Click adds or removes one row. Shift replaces the set with the range
 * from the anchor through the clicked row, and leaves the anchor.
 */
export function toggleArrangeSelection(
  selected: readonly string[],
  flat: readonly string[],
  id: string,
  shift: boolean,
  anchor: string | null,
): { selected: string[]; anchor: string | null } {
  if (shift && anchor) {
    const start = flat.indexOf(anchor);
    const end = flat.indexOf(id);
    if (start >= 0 && end >= 0) {
      const lo = Math.min(start, end);
      const hi = Math.max(start, end);
      return { selected: flat.slice(lo, hi + 1), anchor };
    }
  }
  const next: string[] = [];
  const seen = new Set<string>();
  let removed = false;
  for (const item of selected) {
    if (!item || seen.has(item)) continue;
    seen.add(item);
    if (item === id) {
      removed = true;
      continue;
    }
    next.push(item);
  }
  if (!removed && id) next.push(id);
  return { selected: next, anchor: id };
}

/** Clear the order selection only when a chosen row actually moved. */
export function selectionAfterArrange(
  selected: readonly string[],
  movedIds: readonly string[],
  before: readonly Group[],
  after: readonly Group[],
): string[] {
  return selectionAfterMove(selected, movedIds, !sameGroups(before, after));
}

export type PdfClick = "inclusion" | "row" | "view" | "wording";

/**
 * PDF list presses stay on one job.
 * The checkbox chooses this file. The row chooses order.
 * View opens the work. Wording stays on the row.
 */
export function pdfClickResult(
  click: PdfClick,
  state: {
    included: readonly string[];
    picked: readonly string[];
    anchor: string | null;
    flat: readonly string[];
    id: string;
    shift?: boolean;
    include?: boolean;
  },
): {
  included: string[];
  picked: string[];
  anchor: string | null;
  href: string | null;
  wording: boolean;
} {
  const included = listedIds(state.included);
  const hold = {
    included,
    picked: listedIds(state.picked),
    anchor: state.anchor,
    href: null as string | null,
    wording: false,
  };
  if (click === "inclusion") {
    const next = included.filter((item) => item !== state.id);
    if (state.include === true && state.id) next.push(state.id);
    return { ...hold, included: next };
  }
  if (click === "view") {
    return { ...hold, href: arrangeViewHref("view", { artworkId: state.id }) };
  }
  if (click === "wording") return { ...hold, wording: true };
  const picked = toggleArrangeSelection(state.picked, state.flat, state.id, state.shift === true, state.anchor);
  return {
    ...hold,
    picked: picked.selected,
    anchor: picked.anchor,
    href: arrangeViewHref("row", { artworkId: state.id }),
  };
}

/**
 * Drag in the PDF list commits the bands you dropped.
 * The theme-name option and the checkboxes for this file stay as they were.
 */
export function pdfArrangeCommit(
  groups: readonly Group[],
  themeIds: readonly string[],
  kept: { showThemes: boolean; included: readonly string[] },
): {
  sort: "manual";
  order: string[];
  themeOf: Record<string, string | null>;
  themeIds: string[];
  showThemes: boolean;
  included: string[];
} {
  const themeOf: Record<string, string | null> = {};
  const order: string[] = [];
  const seen = new Set<string>();
  for (const group of groups) {
    for (const id of group.ids) {
      if (!id || seen.has(id)) continue;
      seen.add(id);
      order.push(id);
      themeOf[id] = group.themeId;
    }
  }
  return {
    sort: "manual",
    order,
    themeOf,
    themeIds: listedIds(themeIds),
    showThemes: kept.showThemes === true,
    included: listedIds(kept.included),
  };
}

/**
 * Year, size, and title in the PDF panel reorder this file only.
 * Theme membership stays on the saved map, and nothing here is a save.
 */
export function pdfDisplayedOrder<T extends WorkFacts>(
  saved: {
    ids: readonly string[];
    themeOf: Readonly<Record<string, string | null>>;
    themeIds: readonly string[];
  },
  works: ReadonlyMap<string, T>,
  sort: SortKey | readonly SortCriterion[],
): {
  order: string[];
  themeOf: Record<string, string | null>;
  themeIds: string[];
  saves: false;
} {
  const themeOf: Record<string, string | null> = {};
  for (const id of Object.keys(saved.themeOf)) themeOf[id] = saved.themeOf[id] ?? null;
  const themeIds = [...saved.themeIds];
  if (criteriaOf(sort).length === 0) {
    return { order: [...saved.ids], themeOf, themeIds, saves: false };
  }
  const order = sortWithinThemes(
    groupsFrom(
      saved.ids.map((id) => ({ id, themeId: saved.themeOf[id] ?? null })),
      themeIds,
    ).map((band) => ({
      themeId: band.themeId,
      items: band.ids.flatMap((id) => {
        const work = works.get(id);
        if (!work) return [];
        return [{ id, year: work.year, areaCm2: work.areaCm2, title: work.title ?? null }];
      }),
    })),
    sort,
    themeIds.length > 0,
  ).flatMap((band) => band.items.map((item) => item.id));
  return { order, themeOf, themeIds, saves: false };
}

function listedIds(ids: readonly string[]): string[] {
  const next: string[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    next.push(id);
  }
  return next;
}

/** Trimmed theme title, capped at the column limit. Blank is empty. */
export function canonicalThemeName(name: string): string {
  return name.trim().slice(0, 80);
}

/** Whether a typed title can become a theme in this selection. */
export function themeNameDecision(name: string, names: readonly string[]): "empty" | "duplicate" | "ok" {
  const trimmed = canonicalThemeName(name);
  if (!trimmed) return "empty";
  if (names.some((existing) => canonicalThemeName(existing) === trimmed)) return "duplicate";
  return "ok";
}

/**
 * Turn the unthemed band into a real theme in the same slot.
 * Works keep their order. An empty unthemed band stays after it so the
 * new theme remains above the themes that used to sit below that band.
 */
export function promoteUnthemed(
  groups: readonly Group[],
  names: readonly string[],
  name: string,
  newId: string,
): { ok: true; name: string; groups: Group[] } | { ok: false; reason: "empty" | "duplicate" } {
  const decision = themeNameDecision(name, names);
  if (decision !== "ok") return { ok: false, reason: decision };
  const trimmed = canonicalThemeName(name);
  const next: Group[] = [];
  let replaced = false;
  for (const group of groups) {
    if (!replaced && group.themeId == null) {
      next.push({ themeId: newId, ids: [...group.ids] });
      next.push({ themeId: null, ids: [] });
      replaced = true;
      continue;
    }
    next.push({ themeId: group.themeId, ids: [...group.ids] });
  }
  if (!replaced) {
    next.unshift({ themeId: null, ids: [] });
    next.unshift({ themeId: newId, ids: [] });
  }
  return { ok: true, name: trimmed, groups: next };
}

/**
 * Hide the unthemed header. Works stay in their bands.
 * Refused while some other theme exists and this band still has works —
 * those works would have nowhere to show.
 * `pinned` stays true when other themes remain, and becomes false when
 * this band was the only one, so the list goes flat without deleting works.
 */
export function dismissUnthemed(
  groups: readonly Group[],
): { ok: true; hidden: true; pinned: boolean; groups: Group[] } | { ok: false; reason: "occupied" } {
  const named = groups.some((group) => group.themeId != null);
  const unthemed = groups.find((group) => group.themeId == null);
  if (named && (unthemed?.ids.length ?? 0) > 0) return { ok: false, reason: "occupied" };
  return {
    ok: true,
    hidden: true,
    pinned: named,
    groups: groups.map((group) => ({ themeId: group.themeId, ids: [...group.ids] })),
  };
}

/**
 * Whether the unthemed header is on screen.
 * A selection that has never used a theme stays a flat list.
 * After a theme has been used, the header stays until it is dismissed,
 * including when it is the only band left. An empty band can stay hidden.
 * Works that sit outside every named theme bring the header back.
 */
export function showUnthemedBand(
  namedThemeCount: number,
  unthemedCount: number,
  hidden: boolean,
  pinned: boolean,
): boolean {
  if (namedThemeCount === 0 && !pinned) return false;
  if (unthemedCount > 0 && (namedThemeCount > 0 || pinned)) return true;
  if (namedThemeCount > 0 && !hidden) return true;
  return false;
}

/** Theme positions, plus the hide/pin marker the arrangement save understands. */
export function arrangementThemePayload(
  groups: readonly Group[],
  extraThemeIds: readonly string[] = [],
  options?: { hideUnthemed?: boolean; pinUnthemed?: boolean },
): ({ id: string; position: number } | { unthemed_hidden?: boolean; unthemed_pinned?: boolean })[] {
  const positions = themePositionsFromGroups(groups, extraThemeIds);
  if (!options || (options.hideUnthemed == null && options.pinUnthemed == null)) return positions;
  const marker: { unthemed_hidden?: boolean; unthemed_pinned?: boolean } = {};
  if (options.hideUnthemed != null) marker.unthemed_hidden = options.hideUnthemed;
  if (options.pinUnthemed != null) marker.unthemed_pinned = options.pinUnthemed;
  return [...positions, marker];
}
