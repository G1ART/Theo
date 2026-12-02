export type SortKey =
  | "selection"
  | "yearAsc"
  | "yearDesc"
  | "areaAsc"
  | "areaDesc"
  | "titleAsc"
  | "titleDesc"
  | "manual";

/** Year, size, and title. A stack holds each kind once. */
export type SortKind = "year" | "area" | "title";
export type SortDirection = "asc" | "desc";

/** Earlier criteria win. A later one only breaks ties inside that group. */
export type SortCriterion = {
  kind: SortKind;
  direction: SortDirection;
};

export type SortableWork = {
  id: string;
  year: number | null;
  areaCm2: number | null;
  title?: string | null;
  selectionIndex: number;
};

const TITLE_COLLATOR = new Intl.Collator(["ko", "en"], { numeric: true, sensitivity: "base" });

const CRITERION_BY_KEY: Partial<Record<SortKey, SortCriterion>> = {
  yearAsc: { kind: "year", direction: "asc" },
  yearDesc: { kind: "year", direction: "desc" },
  areaAsc: { kind: "area", direction: "asc" },
  areaDesc: { kind: "area", direction: "desc" },
  titleAsc: { kind: "title", direction: "asc" },
  titleDesc: { kind: "title", direction: "desc" },
};

export function criterionOf(key: SortKey): SortCriterion | null {
  const found = CRITERION_BY_KEY[key];
  return found ? { kind: found.kind, direction: found.direction } : null;
}

export function sortKeyOf(criterion: SortCriterion): Exclude<SortKey, "selection" | "manual"> {
  if (criterion.kind === "year") return criterion.direction === "asc" ? "yearAsc" : "yearDesc";
  if (criterion.kind === "area") return criterion.direction === "asc" ? "areaAsc" : "areaDesc";
  return criterion.direction === "asc" ? "titleAsc" : "titleDesc";
}

/**
 * First choice stays first. Picking the same kind again only changes
 * its direction, so year is never stacked twice. Selection order and a
 * manual drag clear the stack.
 */
export function stackSort(current: readonly SortCriterion[], key: SortKey): SortCriterion[] {
  if (key === "selection" || key === "manual") return [];
  const next = criterionOf(key);
  if (!next) return current.map((item) => ({ ...item }));
  const index = current.findIndex((item) => item.kind === next.kind);
  if (index < 0) return [...current.map((item) => ({ ...item })), next];
  return current.map((item, at) => (at === index ? next : { ...item }));
}

export function withoutSortKind(current: readonly SortCriterion[], kind: SortKind): SortCriterion[] {
  return current.filter((item) => item.kind !== kind).map((item) => ({ ...item }));
}

export function criteriaOf(spec: SortKey | readonly SortCriterion[]): SortCriterion[] {
  if (typeof spec === "string") {
    const one = criterionOf(spec);
    return one ? [one] : [];
  }
  const out: SortCriterion[] = [];
  const seen = new Set<SortKind>();
  for (const item of spec) {
    if (seen.has(item.kind)) continue;
    if (item.kind !== "year" && item.kind !== "area" && item.kind !== "title") continue;
    if (item.direction !== "asc" && item.direction !== "desc") continue;
    seen.add(item.kind);
    out.push({ kind: item.kind, direction: item.direction });
  }
  return out;
}

/** Missing numbers stay after every real value, in either direction. */
function compareMissingLast(a: number | null, b: number | null, direction: SortDirection): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (a === b) return 0;
  return direction === "asc" ? a - b : b - a;
}

/** Blank titles stay at the end of this rule, in either direction. */
export function compareTitles(
  a: string | null | undefined,
  b: string | null | undefined,
  direction: SortDirection,
): number {
  const left = (a ?? "").trim();
  const right = (b ?? "").trim();
  if (!left && !right) return 0;
  if (!left) return 1;
  if (!right) return -1;
  const compared = TITLE_COLLATOR.compare(left, right);
  if (compared === 0) return 0;
  return direction === "asc" ? compared : -compared;
}

export function compareSortableWorks(
  a: SortableWork,
  b: SortableWork,
  criteria: readonly SortCriterion[],
): number {
  for (const criterion of criteria) {
    const diff =
      criterion.kind === "year"
        ? compareMissingLast(a.year, b.year, criterion.direction)
        : criterion.kind === "area"
          ? compareMissingLast(a.areaCm2, b.areaCm2, criterion.direction)
          : compareTitles(a.title, b.title, criterion.direction);
    if (diff !== 0) return diff;
  }
  return a.selectionIndex - b.selectionIndex;
}

export function sortWorks<T extends SortableWork>(
  works: readonly T[],
  spec: SortKey | readonly SortCriterion[],
): T[] {
  const criteria = criteriaOf(spec);
  const copy = [...works];
  if (criteria.length === 0) return copy.sort((a, b) => a.selectionIndex - b.selectionIndex);
  return copy.sort((a, b) => compareSortableWorks(a, b, criteria));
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
