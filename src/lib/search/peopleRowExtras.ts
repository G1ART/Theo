import { ARTWORK_CARDS_VIEW } from "@/lib/artworks/viewerFields";
import { supabase } from "@/lib/supabase/client";

/**
 * Display fields for a people row. Ranking stays in `prepareSearch`.
 * This only reads public profile text and a couple of work thumbnails.
 */
export type PeopleRowExtra = {
  location: string | null;
  medium: string | null;
  bio: string | null;
  bio_ko: string | null;
  bio_en: string | null;
  worksCount: number | null;
  thumbs: { id: string; path: string }[];
};

function textOrNull(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text || null;
}

function firstMedium(value: unknown): string | null {
  if (!Array.isArray(value)) return null;
  for (const item of value) {
    if (typeof item === "string" && item.trim()) return item.trim();
  }
  return null;
}

function placeOf(row: { city?: unknown; location?: unknown }): string | null {
  return textOrNull(row.city) ?? textOrNull(row.location);
}

type ImageBits = { storage_path?: string | null; sort_order?: number | null };

function imageRows(value: unknown): ImageBits[] {
  if (Array.isArray(value)) return value as ImageBits[];
  if (value && typeof value === "object") return [value as ImageBits];
  return [];
}

function firstImagePath(value: unknown): string | null {
  const rows = [...imageRows(value)].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  for (const image of rows) {
    const path = textOrNull(image.storage_path);
    if (!path || /\.pdf$/i.test(path)) continue;
    return path;
  }
  return null;
}

function profileBits(row: Record<string, unknown>): Pick<PeopleRowExtra, "location" | "medium" | "bio" | "bio_ko" | "bio_en"> {
  return {
    location: placeOf(row),
    medium: firstMedium(row.mediums),
    bio: textOrNull(row.bio),
    bio_ko: textOrNull(row.bio_ko),
    bio_en: textOrNull(row.bio_en),
  };
}

async function loadProfileBits(
  ids: string[],
): Promise<Map<string, Pick<PeopleRowExtra, "location" | "medium" | "bio" | "bio_ko" | "bio_en">>> {
  const out = new Map<string, Pick<PeopleRowExtra, "location" | "medium" | "bio" | "bio_ko" | "bio_en">>();
  const full = await supabase.from("profiles").select("id, location, city, mediums, bio, bio_ko, bio_en").in("id", ids);
  const rows = full.error
    ? (await supabase.from("profiles").select("id, location, bio, bio_ko, bio_en").in("id", ids)).data
    : full.data;
  if (!rows) return out;
  for (const row of rows as Array<Record<string, unknown>>) {
    const id = textOrNull(row.id);
    if (!id) continue;
    out.set(id, profileBits(row));
  }
  return out;
}

async function loadWorkBits(
  id: string,
): Promise<{ worksCount: number | null; thumbs: { id: string; path: string }[] }> {
  const [countRes, thumbRes] = await Promise.all([
    supabase
      .from(ARTWORK_CARDS_VIEW)
      .select("id", { count: "exact", head: true })
      .eq("artist_id", id)
      .eq("visibility", "public"),
    supabase
      .from(ARTWORK_CARDS_VIEW)
      .select("id, artwork_images(storage_path, sort_order)")
      .eq("artist_id", id)
      .eq("visibility", "public")
      .order("created_at", { ascending: false })
      .limit(6),
  ]);
  const thumbs: { id: string; path: string }[] = [];
  if (!thumbRes.error && thumbRes.data) {
    for (const row of thumbRes.data as Array<Record<string, unknown>>) {
      const workId = textOrNull(row.id);
      const path = firstImagePath(row.artwork_images);
      if (!workId || !path) continue;
      thumbs.push({ id: workId, path });
      if (thumbs.length >= 2) break;
    }
  }
  const worksCount = countRes.error || typeof countRes.count !== "number" ? null : countRes.count;
  return { worksCount, thumbs };
}

export async function loadPeopleRowExtras(ids: string[]): Promise<Map<string, PeopleRowExtra>> {
  const unique = [...new Set(ids.filter(Boolean))];
  const out = new Map<string, PeopleRowExtra>();
  if (unique.length === 0) return out;
  const [profiles, works] = await Promise.all([
    loadProfileBits(unique),
    Promise.all(unique.map(async (id) => [id, await loadWorkBits(id)] as const)),
  ]);
  for (const id of unique) {
    const profile = profiles.get(id);
    const work = works.find((entry) => entry[0] === id)?.[1];
    out.set(id, {
      location: profile?.location ?? null,
      medium: profile?.medium ?? null,
      bio: profile?.bio ?? null,
      bio_ko: profile?.bio_ko ?? null,
      bio_en: profile?.bio_en ?? null,
      worksCount: work?.worksCount ?? null,
      thumbs: work?.thumbs ?? [],
    });
  }
  return out;
}
