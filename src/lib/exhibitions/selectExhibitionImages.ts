/**
 * One selector for every exhibition surface.
 *
 * Poster and installation are labels on `exhibition_media`, not positions
 * in `projects.cover_image_paths`. A poster is `bucket_title = 'poster'`
 * (stored as `type = 'custom'` because the type check has no poster value).
 * An installation view (전시 전경) is `type = 'installation'`.
 *
 * The representative image is the poster. The exhibition-photo list is
 * installation views only. A poster is never placed back into that list.
 * When no poster image exists, the representative falls back to the first
 * installation image, then to the saved cover path.
 */

export type ExhibitionImageSource = {
  id?: string;
  exhibition_id?: string | null;
  type?: string | null;
  bucket_title?: string | null;
  storage_path?: string | null;
  sort_order?: number | null;
  media_kind?: string | null;
  original_storage_path?: string | null;
  created_at?: string | null;
};

export type ExhibitionImageSelection<T extends ExhibitionImageSource = ExhibitionImageSource> = {
  /** Poster images, or the single fallback image. Empty when nothing qualifies. */
  representativePaths: string[];
  representativePath: string | null;
  /** Installation views only. Posters, side events, and other buckets stay out. */
  installationPhotos: T[];
  /** Representative first, then the curator's other saved cover paths. */
  coverStack: string[];
};

const POSTER_BUCKETS = new Set(["poster", "포스터"]);
const INSTALLATION_BUCKETS = new Set(["installation", "전시전경", "전시 전경"]);

export function exhibitionImageRole(row: {
  type?: string | null;
  bucket_title?: string | null;
}): "poster" | "installation" | "other" {
  const bucket = (row.bucket_title ?? "").trim().toLowerCase();
  if (POSTER_BUCKETS.has(bucket)) return "poster";
  if (row.type === "installation" || INSTALLATION_BUCKETS.has(bucket)) return "installation";
  return "other";
}

function cleanPaths(paths: readonly string[] | null | undefined): string[] {
  if (!paths) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const path of paths) {
    if (typeof path !== "string") continue;
    const trimmed = path.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function byDisplayOrder(a: ExhibitionImageSource, b: ExhibitionImageSource): number {
  const ao = a.sort_order ?? Number.MAX_SAFE_INTEGER;
  const bo = b.sort_order ?? Number.MAX_SAFE_INTEGER;
  if (ao !== bo) return ao - bo;
  const created = (a.created_at ?? "").localeCompare(b.created_at ?? "");
  if (created !== 0) return created;
  return (a.id ?? "").localeCompare(b.id ?? "");
}

function isDisplayImage(row: ExhibitionImageSource): boolean {
  const path = typeof row.storage_path === "string" ? row.storage_path.trim() : "";
  if (!path) return false;
  if (row.media_kind === "pdf" || /\.pdf$/i.test(path)) return false;
  return true;
}

function imagePaths(rows: readonly ExhibitionImageSource[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const row of [...rows].sort(byDisplayOrder)) {
    if (!isDisplayImage(row)) continue;
    const path = row.storage_path!.trim();
    if (seen.has(path)) continue;
    seen.add(path);
    out.push(path);
  }
  return out;
}

export function selectExhibitionImages<T extends ExhibitionImageSource>(input: {
  media?: readonly T[] | null;
  coverPaths?: readonly string[] | null;
}): ExhibitionImageSelection<T> {
  const media = input.media ?? [];
  const posters = imagePaths(media.filter((row) => exhibitionImageRole(row) === "poster"));
  const installations = imagePaths(media.filter((row) => exhibitionImageRole(row) === "installation"));
  const covers = cleanPaths(input.coverPaths);

  let representativePaths: string[] = [];
  if (posters.length > 0) representativePaths = posters;
  else if (installations.length > 0) representativePaths = [installations[0]!];
  else if (covers.length > 0) representativePaths = [covers[0]!];

  const representativePath = representativePaths[0] ?? null;
  const installationPhotos = [...media]
    .filter((row) => exhibitionImageRole(row) === "installation")
    .filter((row) => typeof row.storage_path === "string" && row.storage_path.trim().length > 0)
    .sort(byDisplayOrder);

  const coverStack = representativePath
    ? [representativePath, ...covers.filter((path) => path !== representativePath)]
    : covers;

  return { representativePaths, representativePath, installationPhotos, coverStack };
}
