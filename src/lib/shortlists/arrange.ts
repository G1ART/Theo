import { sortWorks, type SortKey } from "@/lib/selectionPdf/order";

/** One band of a selection. `themeId` null is the unthemed band, always first. */
export type Group = {
  themeId: string | null;
  ids: string[];
};

export type PdfSection = {
  /** Printed on its own divider page. Null is the unthemed band — no title. */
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
 * With themes, unthemed rows stay first and each theme follows its own
 * position. Nothing is renumbered here.
 */
export function orderSelectionItems<T extends Positioned>(
  items: readonly T[],
  themes: readonly { id: string; position: number }[] = [],
): T[] {
  const themePos = new Map(themes.map((theme) => [theme.id, theme.position]));
  const themed = themes.length > 0;
  return [...items].sort((a, b) => {
    if (themed) {
      const aRank = a.themeId != null && themePos.has(a.themeId) ? themePos.get(a.themeId)! : -1;
      const bRank = b.themeId != null && themePos.has(b.themeId) ? themePos.get(b.themeId)! : -1;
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
};

/**
 * Auto-sort. With no themes, the whole selection sorts as it does today.
 * With themes, each band sorts on its own. Theme order and membership stay.
 */
export function sortWithinThemes<T extends ThemedWork>(
  groups: readonly { themeId: string | null; items: readonly T[] }[],
  key: SortKey,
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
 * PDF bands. Unthemed works stay first and contribute no title.
 * Empty themes are omitted. Order inside a band follows `order`.
 */
export function pdfSections(
  order: readonly string[],
  themeOf: ReadonlyMap<string, string | null>,
  themes: readonly { id: string; name: string }[],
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
  if (unthemed.length > 0) sections.push({ title: null, ids: unthemed });
  for (const theme of themes) {
    const ids = buckets.get(theme.id) ?? [];
    if (ids.length === 0) continue;
    const title = theme.name.trim().slice(0, 80);
    sections.push({ title: title || null, ids });
  }
  return sections;
}

export function pdfPageCount(sections: readonly PdfSection[]): number {
  return sections.reduce((sum, section) => sum + section.ids.length + (section.title ? 1 : 0), 0);
}

/** The title that opens a divider before this work, or null to stay on the same page run. */
export function sectionBreaks(sections: readonly PdfSection[]): Map<string, string | null> {
  const map = new Map<string, string | null>();
  for (const section of sections) {
    section.ids.forEach((id, index) => {
      map.set(id, index === 0 ? section.title : null);
    });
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

export function sameIds(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((id, index) => id === b[index]);
}
