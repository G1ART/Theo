export type PeopleMetaInput = {
  location: string | null;
  medium: string | null;
  worksCount: number | null;
  worksLabel: string;
};

/** One line: place and medium, then the work count. Empty parts drop out. */
export function formatPeopleMeta(input: PeopleMetaInput): string {
  const place = [input.location, input.medium]
    .map((part) => (part ?? "").trim())
    .filter(Boolean)
    .join(" ");
  const count = input.worksCount != null && input.worksCount > 0 ? input.worksLabel.trim() : "";
  if (place && count) return `${place}, ${count}`;
  return place || count;
}

/** `2026-04-25` and `2026-04-25T…` become `2026.04.25`. */
export function formatSearchShowDates(
  start: string | null | undefined,
  end: string | null | undefined,
): string {
  const dot = (value: string | null | undefined) => {
    if (!value) return "";
    const day = value.trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return "";
    return day.replace(/-/g, ".");
  };
  const a = dot(start);
  const b = dot(end);
  if (a && b) return `${a} – ${b}`;
  return a || b;
}
