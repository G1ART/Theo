export type SortKey = "selection" | "yearAsc" | "yearDesc" | "areaAsc" | "areaDesc" | "manual";

export type SortableWork = {
  id: string;
  year: number | null;
  areaCm2: number | null;
  selectionIndex: number;
};

export function sortWorks<T extends SortableWork>(works: readonly T[], key: SortKey): T[] {
  const copy = [...works];
  if (key === "selection" || key === "manual") {
    return copy.sort((a, b) => a.selectionIndex - b.selectionIndex);
  }
  const compare = (a: T, b: T) => {
    if (key === "yearAsc" || key === "yearDesc") {
      if (a.year == null && b.year == null) return a.selectionIndex - b.selectionIndex;
      if (a.year == null) return 1;
      if (b.year == null) return -1;
      if (a.year !== b.year) return key === "yearAsc" ? a.year - b.year : b.year - a.year;
      return a.selectionIndex - b.selectionIndex;
    }
    if (a.areaCm2 == null && b.areaCm2 == null) return a.selectionIndex - b.selectionIndex;
    if (a.areaCm2 == null) return 1;
    if (b.areaCm2 == null) return -1;
    if (a.areaCm2 !== b.areaCm2) return key === "areaAsc" ? a.areaCm2 - b.areaCm2 : b.areaCm2 - a.areaCm2;
    return a.selectionIndex - b.selectionIndex;
  };
  return copy.sort(compare);
}

/**
 * Requested ids must already be in this selection. Foreign ids are returned
 * separately so the caller can refuse the file. Duplicates collapse.
 * `null` requested means the whole selection, in selection order.
 */
export function resolveArtworkIds(
  selectionOrder: readonly string[],
  requested: readonly string[] | null,
): { ids: string[]; foreign: string[] } {
  const allowed: string[] = [];
  const seenAllowed = new Set<string>();
  for (const id of selectionOrder) {
    if (!id || seenAllowed.has(id)) continue;
    seenAllowed.add(id);
    allowed.push(id);
  }
  if (requested == null) return { ids: allowed, foreign: [] };
  const ids: string[] = [];
  const seen = new Set<string>();
  const foreign: string[] = [];
  for (const id of requested) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    if (!seenAllowed.has(id)) foreign.push(id);
    else ids.push(id);
  }
  return { ids, foreign };
}

export function revisionPayload(
  works: readonly {
    id: string;
    title: string;
    yearLabel: string;
    medium: string;
    dimensions: string;
    imagePath: string;
    shareable: string;
    publicAmount: number | null;
    available: boolean;
  }[],
): string {
  return works
    .map((work) =>
      [
        work.id,
        work.title,
        work.yearLabel,
        work.medium,
        work.dimensions,
        work.imagePath,
        work.shareable,
        work.publicAmount ?? "",
        work.available ? "1" : "0",
      ].join("|"),
    )
    .join("\n");
}
