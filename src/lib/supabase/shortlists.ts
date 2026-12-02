import { supabase } from "./client";
import { buildIlikeClauses, recordMatchesQuery } from "@/lib/search/matchText";
import { looseInitialQuery } from "@/lib/search/romanize";
import { recordUsageEvent } from "@/lib/metering";
import { USAGE_KEYS } from "@/lib/metering/usageKeys";
import {
  decideSelectionAppend,
  isSelectionWriteForbidden,
  isUniqueArtworkConflict,
  selectionAppendAllowed,
  type SelectionAppendAccess,
} from "@/lib/shortlists/appendArtworks";
import { arrangementThemePayload, type Group } from "@/lib/shortlists/arrange";

export type ShortlistRow = {
  id: string;
  owner_id: string;
  title: string;
  description: string | null;
  is_private: boolean;
  share_token: string;
  room_active?: boolean;
  expires_at?: string | null;
  created_at: string;
  updated_at: string;
  item_count?: number;
  /** Selection has used a theme, so the unthemed header can outlive the last theme. */
  unthemed_pinned?: boolean;
  /** Empty unthemed header stays off until works sit outside every theme. */
  unthemed_hidden?: boolean;
};

export type ShortlistItemRow = {
  id: string;
  shortlist_id: string;
  artwork_id: string | null;
  exhibition_id: string | null;
  note: string | null;
  position: number;
  /** Null until the selection uses themes. Missing on rows loaded before that column exists. */
  theme_id?: string | null;
  created_at: string;
  artwork?: {
    id: string;
    title: string | null;
    /** QA 2026-08-17 bilingual — feed `pickLocalizedArtworkTitle`. */
    title_ko?: string | null;
    title_en?: string | null;
    artist_id: string;
    image_path: string | null;
    year?: number | null;
    medium?: string | null;
    medium_ko?: string | null;
    medium_en?: string | null;
    size?: string | null;
    size_unit?: "cm" | "in" | null;
    width_cm?: number | null;
    height_cm?: number | null;
    depth_cm?: number | null;
    dims_confirmed_at?: string | null;
    artist?: {
      display_name?: string | null;
      display_name_ko?: string | null;
      display_name_en?: string | null;
      username?: string | null;
    } | null;
  } | null;
  exhibition?: {
    id: string;
    title: string | null;
    /** QA 2026-08-17 bilingual — feed `pickLocalizedTitle`. */
    title_ko?: string | null;
    title_en?: string | null;
  } | null;
};

export type ShortlistCollaboratorRow = {
  id: string;
  shortlist_id: string;
  profile_id: string;
  role: "viewer" | "editor";
  created_at: string;
  profile?: {
    username: string | null;
    display_name: string | null;
    /** QA 2026-08-17 bilingual — feed `formatDisplayName(profile, t, locale)`. */
    display_name_ko?: string | null;
    display_name_en?: string | null;
  } | null;
};

export type RoomItem = {
  item_id: string;
  artwork_id: string | null;
  exhibition_id: string | null;
  note: string | null;
  position: number;
  artwork_title: string | null;
  artwork_image_path: string | null;
  artwork_artist_name: string | null;
  exhibition_title: string | null;
};

export type RoomMeta = {
  id: string;
  title: string;
  description: string | null;
  owner_id: string;
  owner_username: string | null;
  owner_display_name: string | null;
};

// ── CRUD ──────────────────────────────────────────────────────

/**
 * `forProfileId` (acting-as): when an account-scope delegate operates on
 * behalf of a principal, set `owner_id` to the principal so the board
 * lives under their profile. RLS policy
 * `shortlists_insert_account_delegate` (added 2026-04-28) allows this
 * INSERT path; RLS will reject it for solo callers without permission.
 */
export async function createShortlist(
  title: string,
  description?: string,
  options?: { forProfileId?: string | null }
): Promise<{ data: ShortlistRow | null; error: unknown }> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.user?.id) return { data: null, error: new Error("Not authenticated") };
  const ownerId = options?.forProfileId ?? session.user.id;
  const { data, error } = await supabase
    .from("shortlists")
    .insert({ owner_id: ownerId, title, description: description ?? null })
    .select("*")
    .single();
  if (error) return { data: null, error };
  await recordUsageEvent({
    userId: session.user.id,
    key: USAGE_KEYS.BOARD_CREATED,
    featureKey: "board.pro_create",
    metadata: { shortlist_id: (data as { id?: string } | null)?.id ?? null },
  });
  return { data: data as ShortlistRow, error: null };
}

export async function listMyShortlists(
  options?: { forProfileId?: string | null }
): Promise<{
  data: ShortlistRow[];
  error: unknown;
}> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.user?.id) return { data: [], error: null };
  const ownerId = options?.forProfileId ?? session.user.id;
  const { data, error } = await supabase
    .from("shortlists")
    .select("*, shortlist_items(count)")
    .eq("owner_id", ownerId)
    .order("updated_at", { ascending: false });
  if (error) return { data: [], error };
  const rows = (data ?? []).map((r: Record<string, unknown>) => {
    const items = r.shortlist_items;
    const count = Array.isArray(items) && items[0] && typeof items[0] === "object"
      ? (items[0] as { count: number }).count
      : 0;
    return { ...r, item_count: count } as ShortlistRow;
  });
  return { data: rows, error: null };
}

export async function getShortlist(
  id: string
): Promise<{ data: ShortlistRow | null; error: unknown }> {
  const { data, error } = await supabase
    .from("shortlists")
    .select("*")
    .eq("id", id)
    .single();
  if (error) return { data: null, error };
  return { data: data as ShortlistRow, error: null };
}

export async function updateShortlist(
  id: string,
  fields: { title?: string; description?: string | null; is_private?: boolean }
): Promise<{ error: unknown }> {
  const { error } = await supabase
    .from("shortlists")
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq("id", id);
  return { error };
}

export async function deleteShortlist(id: string): Promise<{ error: unknown }> {
  const { error } = await supabase.from("shortlists").delete().eq("id", id);
  return { error };
}

// ── Items ─────────────────────────────────────────────────────

function artworkCm(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function artworkYear(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "string" && /^\d{3,4}$/.test(value.trim())) return Number(value.trim());
  return null;
}

function artworkArtist(value: unknown): NonNullable<ShortlistItemRow["artwork"]>["artist"] {
  const row = Array.isArray(value) ? value[0] : value;
  if (!row || typeof row !== "object") return null;
  const person = row as {
    display_name?: string | null;
    display_name_ko?: string | null;
    display_name_en?: string | null;
    username?: string | null;
  };
  return {
    display_name: person.display_name ?? null,
    display_name_ko: person.display_name_ko ?? null,
    display_name_en: person.display_name_en ?? null,
    username: person.username ?? null,
  };
}

export async function listShortlistItems(
  shortlistId: string
): Promise<{ data: ShortlistItemRow[]; error: unknown }> {
  // NOTE: `artworks` has no `image_path` column. Thumbnails live in the
  // separate `artwork_images` table (storage_path, sort_order). We embed it
  // and expose the first image path as `artwork.image_path` for callers.
  const { data, error } = await supabase
    .from("shortlist_items")
    .select(
      "*, artworks!artwork_id(id, title, title_ko, title_en, artist_id, year, medium, medium_ko, medium_en, size, size_unit, width_cm, height_cm, depth_cm, dims_confirmed_at, profiles!artist_id(display_name, display_name_ko, display_name_en, username), artwork_images(storage_path, sort_order, view_type)), projects!exhibition_id(id, title, title_ko, title_en)"
    )
    .eq("shortlist_id", shortlistId)
    .order("position")
    .order("created_at");
  if (error) return { data: [], error };
  const rows = (data ?? []).map((r: Record<string, unknown>) => {
    const aw = r.artworks as
      | {
          id: string;
          title: string | null;
          title_ko?: string | null;
          title_en?: string | null;
          artist_id: string;
          year?: unknown;
          medium?: string | null;
          medium_ko?: string | null;
          medium_en?: string | null;
          size?: string | null;
          size_unit?: string | null;
          width_cm?: unknown;
          height_cm?: unknown;
          depth_cm?: unknown;
          dims_confirmed_at?: unknown;
          profiles?: unknown;
          artwork_images?: { storage_path: string | null; sort_order: number | null }[] | null;
        }
      | null;
    let artwork: ShortlistItemRow["artwork"] = null;
    if (aw && typeof aw === "object" && !Array.isArray(aw)) {
      const imgs = Array.isArray(aw.artwork_images) ? [...aw.artwork_images] : [];
      imgs.sort(
        (a, b) =>
          (a?.sort_order ?? 0) - (b?.sort_order ?? 0)
      );
      artwork = {
        id: aw.id,
        title: aw.title,
        title_ko: aw.title_ko ?? null,
        title_en: aw.title_en ?? null,
        artist_id: aw.artist_id,
        image_path: imgs[0]?.storage_path ?? null,
        year: artworkYear(aw.year),
        medium: aw.medium ?? null,
        medium_ko: aw.medium_ko ?? null,
        medium_en: aw.medium_en ?? null,
        size: aw.size ?? null,
        size_unit: aw.size_unit === "cm" || aw.size_unit === "in" ? aw.size_unit : null,
        width_cm: artworkCm(aw.width_cm),
        height_cm: artworkCm(aw.height_cm),
        depth_cm: artworkCm(aw.depth_cm),
        dims_confirmed_at: typeof aw.dims_confirmed_at === "string" && aw.dims_confirmed_at.trim()
          ? aw.dims_confirmed_at
          : null,
        artist: artworkArtist(aw.profiles),
      };
    }
    const pr = r.projects;
    const exhibition = pr && typeof pr === "object" && !Array.isArray(pr) ? pr as ShortlistItemRow["exhibition"] : null;
    return { ...r, artwork, exhibition } as ShortlistItemRow;
  });
  return { data: rows, error: null };
}

export type SelectionAppendResult = {
  added: number;
  addedIds: string[];
  skippedIds: string[];
  error: unknown;
  reason: "ok" | "empty" | "forbidden" | "already" | "failed";
};

type SelectionInsertRow = {
  shortlist_id: string;
  artwork_id: string;
  note: string | null;
  position: number;
};

async function insertSelectionRows(
  rows: SelectionInsertRow[],
): Promise<Pick<SelectionAppendResult, "addedIds" | "skippedIds" | "error" | "reason">> {
  const { error } = await supabase.from("shortlist_items").insert(rows);
  if (!error) {
    return {
      addedIds: rows.map((row) => row.artwork_id),
      skippedIds: [],
      error: null,
      reason: "ok",
    };
  }
  if (isSelectionWriteForbidden(error)) {
    return { addedIds: [], skippedIds: [], error, reason: "forbidden" };
  }
  if (!isUniqueArtworkConflict(error) || rows.length === 1) {
    if (isUniqueArtworkConflict(error)) {
      return {
        addedIds: [],
        skippedIds: rows.map((row) => row.artwork_id),
        error,
        reason: "already",
      };
    }
    return { addedIds: [], skippedIds: [], error, reason: "failed" };
  }

  const addedIds: string[] = [];
  const skippedIds: string[] = [];
  for (const row of rows) {
    const { error: oneError } = await supabase.from("shortlist_items").insert(row);
    if (!oneError) {
      addedIds.push(row.artwork_id);
      continue;
    }
    if (isUniqueArtworkConflict(oneError)) {
      skippedIds.push(row.artwork_id);
      continue;
    }
    if (isSelectionWriteForbidden(oneError)) {
      return {
        addedIds,
        skippedIds,
        error: oneError,
        reason: addedIds.length > 0 ? "failed" : "forbidden",
      };
    }
    return { addedIds, skippedIds, error: oneError, reason: "failed" };
  }
  if (addedIds.length === 0) {
    return { addedIds, skippedIds, error: null, reason: "already" };
  }
  return { addedIds, skippedIds, error: null, reason: "ok" };
}

async function noteSelectionAppend(shortlistId: string, addedIds: string[]): Promise<void> {
  if (addedIds.length === 0) return;
  await supabase
    .from("shortlists")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", shortlistId);
  await Promise.all(
    addedIds.map((artworkId) =>
      recordUsageEvent({
        key: USAGE_KEYS.BOARD_SAVED_ARTWORK,
        featureKey: "board.pro_create",
        metadata: { shortlist_id: shortlistId, artwork_id: artworkId },
      }),
    ),
  );
}

/**
 * Append works to the end of a selection, in the given order.
 * `access` is the client gate (owner, editor, or the owner being acted as).
 * RLS still rejects everyone else, and `uq_shortlist_artwork` rejects a
 * second copy of the same work.
 */
export async function addArtworksToShortlist(
  shortlistId: string,
  artworkIds: string[],
  options?: {
    note?: string | null;
    access?: Omit<SelectionAppendAccess, "actorId">;
  },
): Promise<SelectionAppendResult> {
  let access: SelectionAppendAccess | null = null;
  if (options?.access) {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    access = { ...options.access, actorId: session?.user?.id ?? null };
    if (!selectionAppendAllowed(access)) {
      return { added: 0, addedIds: [], skippedIds: [], error: null, reason: "forbidden" };
    }
  }

  const { data: existingRows, error: readError } = await supabase
    .from("shortlist_items")
    .select("artwork_id, position")
    .eq("shortlist_id", shortlistId);
  if (readError) {
    return {
      added: 0,
      addedIds: [],
      skippedIds: [],
      error: readError,
      reason: isSelectionWriteForbidden(readError) ? "forbidden" : "failed",
    };
  }

  const decision = decideSelectionAppend({
    access,
    existing: (existingRows ?? []).map((row) => {
      const record = row as { artwork_id?: string | null; position?: number | string | null };
      return {
        artworkId: record.artwork_id ?? null,
        position: Number(record.position),
      };
    }),
    requestedIds: artworkIds,
  });
  if (!decision.ok) {
    return {
      added: 0,
      addedIds: [],
      skippedIds: decision.skippedIds,
      error: null,
      reason: decision.reason,
    };
  }

  const inserted = await insertSelectionRows(
    decision.rows.map((row) => ({
      shortlist_id: shortlistId,
      artwork_id: row.artworkId,
      note: options?.note ?? null,
      position: row.position,
    })),
  );
  const skippedIds = [...decision.skippedIds, ...inserted.skippedIds];
  if (inserted.addedIds.length > 0) {
    await noteSelectionAppend(shortlistId, inserted.addedIds);
  }
  return {
    added: inserted.addedIds.length,
    addedIds: inserted.addedIds,
    skippedIds,
    error: inserted.error,
    reason: inserted.reason,
  };
}

export async function addArtworkToShortlist(
  shortlistId: string,
  artworkId: string,
  note?: string
): Promise<{ error: unknown }> {
  const result = await addArtworksToShortlist(shortlistId, [artworkId], {
    note: note ?? null,
  });
  if (result.reason === "ok") return { error: null };
  if (result.reason === "already") {
    return { error: { code: "23505", message: "uq_shortlist_artwork" } };
  }
  return { error: result.error ?? new Error(result.reason) };
}

export async function addExhibitionToShortlist(
  shortlistId: string,
  exhibitionId: string,
  note?: string
): Promise<{ error: unknown }> {
  const { error } = await supabase.from("shortlist_items").insert({
    shortlist_id: shortlistId,
    exhibition_id: exhibitionId,
    note: note ?? null,
  });
  if (!error) {
    // Keep parent timestamp fresh so sort-by-recent surfaces match intent.
    await supabase
      .from("shortlists")
      .update({ updated_at: new Date().toISOString() })
      .eq("id", shortlistId);
    await recordUsageEvent({
      key: USAGE_KEYS.BOARD_SAVED_EXHIBITION,
      featureKey: "board.pro_create",
      metadata: { shortlist_id: shortlistId, exhibition_id: exhibitionId },
    });
  }
  return { error };
}

export async function removeShortlistItem(itemId: string): Promise<{ error: unknown }> {
  const { error } = await supabase.from("shortlist_items").delete().eq("id", itemId);
  return { error };
}

export async function updateShortlistItemNote(
  itemId: string,
  note: string | null
): Promise<{ error: unknown }> {
  const { error } = await supabase.from("shortlist_items").update({ note }).eq("id", itemId);
  return { error };
}

// ── Collaborators ─────────────────────────────────────────────

export async function listShortlistCollaborators(
  shortlistId: string
): Promise<{ data: ShortlistCollaboratorRow[]; error: unknown }> {
  const { data, error } = await supabase
    .from("shortlist_collaborators")
    .select(
      "*, profiles!profile_id(username, display_name, display_name_ko, display_name_en)"
    )
    .eq("shortlist_id", shortlistId)
    .order("created_at");
  if (error) return { data: [], error };
  const rows = (data ?? []).map((r: Record<string, unknown>) => {
    const pr = r.profiles;
    const profile = pr && typeof pr === "object" && !Array.isArray(pr)
      ? pr as {
          username: string | null;
          display_name: string | null;
          display_name_ko?: string | null;
          display_name_en?: string | null;
        }
      : null;
    return { ...r, profile } as ShortlistCollaboratorRow;
  });
  return { data: rows, error: null };
}

export async function addCollaborator(
  shortlistId: string,
  profileId: string,
  role: "viewer" | "editor" = "viewer"
): Promise<{ error: unknown }> {
  const { error } = await supabase.from("shortlist_collaborators").insert({
    shortlist_id: shortlistId,
    profile_id: profileId,
    role,
  });
  return { error };
}

export async function removeCollaborator(collaboratorId: string): Promise<{ error: unknown }> {
  const { error } = await supabase.from("shortlist_collaborators").delete().eq("id", collaboratorId);
  return { error };
}

// ── Public room (via RPC / share_token) ───────────────────────

export async function getRoomByToken(
  token: string
): Promise<{ data: RoomMeta | null; error: unknown }> {
  const { data, error } = await supabase.rpc("get_shortlist_by_token", { p_token: token });
  if (error) return { data: null, error };
  const rows = data as RoomMeta[];
  return { data: rows?.[0] ?? null, error: null };
}

export async function getRoomItemsByToken(
  token: string
): Promise<{ data: RoomItem[]; error: unknown }> {
  const { data, error } = await supabase.rpc("get_shortlist_items_by_token", { p_token: token });
  if (error) return { data: [], error };
  return { data: (data ?? []) as RoomItem[], error: null };
}

export async function logRoomAction(
  shortlistId: string,
  action: "viewed" | "opened" | "inquiry_clicked"
): Promise<void> {
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    await supabase.from("shortlist_views").insert({
      shortlist_id: shortlistId,
      viewer_id: session?.user?.id ?? null,
      action,
    });
  } catch {
    /* best-effort */
  }
}

// ── Share controls ────────────────────────────────────────────

export async function rotateShareToken(
  shortlistId: string
): Promise<{ data: string | null; error: unknown }> {
  const { data, error } = await supabase.rpc("rotate_shortlist_token", {
    p_shortlist_id: shortlistId,
  });
  if (error) return { data: null, error };
  return { data: data as string, error: null };
}

export async function toggleRoomActive(
  shortlistId: string,
  active: boolean
): Promise<{ error: unknown }> {
  const { error } = await supabase
    .from("shortlists")
    .update({ room_active: active, updated_at: new Date().toISOString() })
    .eq("id", shortlistId);
  return { error };
}

export async function setRoomExpiry(
  shortlistId: string,
  expiresAt: string | null
): Promise<{ error: unknown }> {
  const { error } = await supabase
    .from("shortlists")
    .update({ expires_at: expiresAt, updated_at: new Date().toISOString() })
    .eq("id", shortlistId);
  return { error };
}

// ── Profile search for collaborator add ───────────────────────

export async function searchProfilesForCollab(
  query: string
): Promise<{
  data: {
    id: string;
    username: string | null;
    display_name: string | null;
    display_name_ko: string | null;
    display_name_en: string | null;
  }[];
  error: unknown;
}> {
  const q = query.trim();
  if (!q) return { data: [], error: null };
  const clauses = buildIlikeClauses(q, [
    "username",
    "display_name",
    "display_name_ko",
    "display_name_en",
  ]);
  if (!clauses) return { data: [], error: null };
  const loose = looseInitialQuery(q);
  let request = supabase
    .from("profiles")
    .select("id, username, display_name, display_name_ko, display_name_en");
  for (const clause of clauses) request = request.or(clause);
  const { data, error } = await request.limit(loose ? 40 : 10);
  if (error) return { data: [], error };
  const rows = ((data ?? []) as {
    id: string;
    username: string | null;
    display_name: string | null;
    display_name_ko: string | null;
    display_name_en: string | null;
  }[]).filter((row) =>
    loose
      ? recordMatchesQuery(q, [
          row.username,
          row.display_name,
          row.display_name_ko,
          row.display_name_en,
        ])
      : true,
  );
  return {
    data: rows.slice(0, 10) as {
      id: string;
      username: string | null;
      display_name: string | null;
      display_name_ko: string | null;
      display_name_en: string | null;
    }[],
    error: null,
  };
}

// ── Check if artwork is in any of user's shortlists ──────────

export async function getShortlistIdsForArtwork(
  artworkId: string,
  options?: { forProfileId?: string | null }
): Promise<{ data: string[]; error: unknown }> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.user?.id) return { data: [], error: null };
  const ownerId = options?.forProfileId ?? session.user.id;
  const { data, error } = await supabase
    .from("shortlist_items")
    .select("shortlist_id, shortlists!shortlist_id(owner_id)")
    .eq("artwork_id", artworkId);
  if (error) return { data: [], error };
  const ids = (data ?? [])
    .filter((r: Record<string, unknown>) => {
      const sl = r.shortlists;
      return sl && typeof sl === "object" && (sl as { owner_id: string }).owner_id === ownerId;
    })
    .map((r: Record<string, unknown>) => r.shortlist_id as string);
  return { data: ids, error: null };
}

export async function removeArtworkFromShortlist(
  shortlistId: string,
  artworkId: string
): Promise<{ error: unknown }> {
  const { error } = await supabase
    .from("shortlist_items")
    .delete()
    .eq("shortlist_id", shortlistId)
    .eq("artwork_id", artworkId);
  return { error };
}

/**
 * Exhibition counterpart of `getShortlistIdsForArtwork`. Needed so the
 * Save modal can show accurate "already in this board" state for
 * exhibitions too (previously only artworks were de-duped).
 */
export async function getShortlistIdsForExhibition(
  exhibitionId: string,
  options?: { forProfileId?: string | null }
): Promise<{ data: string[]; error: unknown }> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.user?.id) return { data: [], error: null };
  const ownerId = options?.forProfileId ?? session.user.id;
  const { data, error } = await supabase
    .from("shortlist_items")
    .select("shortlist_id, shortlists!shortlist_id(owner_id)")
    .eq("exhibition_id", exhibitionId);
  if (error) return { data: [], error };
  const ids = (data ?? [])
    .filter((r: Record<string, unknown>) => {
      const sl = r.shortlists;
      return sl && typeof sl === "object" && (sl as { owner_id: string }).owner_id === ownerId;
    })
    .map((r: Record<string, unknown>) => r.shortlist_id as string);
  return { data: ids, error: null };
}

export async function removeExhibitionFromShortlist(
  shortlistId: string,
  exhibitionId: string
): Promise<{ error: unknown }> {
  const { error } = await supabase
    .from("shortlist_items")
    .delete()
    .eq("shortlist_id", shortlistId)
    .eq("exhibition_id", exhibitionId);
  return { error };
}

// ── Themes and saved order ────────────────────────────────────

export type ShortlistThemeRow = {
  id: string;
  shortlist_id: string;
  name: string;
  position: number;
  created_at: string;
};

export async function listShortlistThemes(
  shortlistId: string,
): Promise<{ data: ShortlistThemeRow[]; error: unknown }> {
  const { data, error } = await supabase
    .from("shortlist_themes")
    .select("id, shortlist_id, name, position, created_at")
    .eq("shortlist_id", shortlistId)
    .order("position", { ascending: true });
  if (error) return { data: [], error };
  return { data: (data ?? []) as ShortlistThemeRow[], error: null };
}

export async function createShortlistTheme(
  shortlistId: string,
  theme: { id: string; name: string; position: number },
): Promise<{ error: unknown }> {
  const { error } = await supabase.from("shortlist_themes").insert({
    id: theme.id,
    shortlist_id: shortlistId,
    name: theme.name,
    position: theme.position,
  });
  return { error };
}

export async function renameShortlistTheme(id: string, name: string): Promise<{ error: unknown }> {
  const { error } = await supabase.from("shortlist_themes").update({ name }).eq("id", id);
  return { error };
}

export async function deleteShortlistTheme(id: string): Promise<{ error: unknown }> {
  const { error } = await supabase.from("shortlist_themes").delete().eq("id", id);
  return { error };
}

function missingArrangementRpc(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as { code?: string; message?: string };
  const message = record.message ?? "";
  return record.code === "PGRST202" || record.code === "42883" || message.includes("save_shortlist_arrangement");
}

/**
 * Writes the flat order and, when the theme migration is applied, each
 * row's theme. Before that migration, positions still update one band at
 * a time so a drag is kept.
 */
export async function saveShortlistArrangement(
  shortlistId: string,
  groups: readonly Group[],
  themeIds: readonly string[],
  options?: { hideUnthemed?: boolean; pinUnthemed?: boolean },
): Promise<{ error: unknown }> {
  const items: { id: string; position: number; theme_id: string | null }[] = [];
  let position = 0;
  for (const group of groups) {
    for (const id of group.ids) {
      items.push({ id, position, theme_id: group.themeId });
      position += 1;
    }
  }
  const themePositions = arrangementThemePayload(groups, themeIds, options);
  const { error } = await supabase.rpc("save_shortlist_arrangement", {
    p_shortlist_id: shortlistId,
    p_items: items,
    p_theme_positions: themePositions,
  });
  if (!error) return { error: null };
  if (!missingArrangementRpc(error)) return { error };
  for (let index = 0; index < items.length; index += 40) {
    const slice = items.slice(index, index + 40);
    const results = await Promise.all(
      slice.map((row) =>
        supabase.from("shortlist_items").update({ position: row.position }).eq("id", row.id),
      ),
    );
    const failed = results.find((result) => result.error);
    if (failed?.error) return { error: failed.error };
  }
  return { error: null };
}

// ── Artist-side aggregate signal ──────────────────────────────
/**
 * Returns aggregate-only counts: how many distinct boards contain the
 * authenticated user's works, and how many distinct other users have
 * saved them. No per-board detail is exposed — this protects curator
 * scouting privacy. Per-save events are delivered via `board_save`
 * notifications with actor + artwork only.
 */
export type BoardSaveSignal = { boards_count: number; savers_count: number };

export async function getBoardSaveSignals(): Promise<{ data: BoardSaveSignal; error: unknown }> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.user?.id) return { data: { boards_count: 0, savers_count: 0 }, error: null };
  const { data, error } = await supabase.rpc("get_board_save_signals");
  if (error) return { data: { boards_count: 0, savers_count: 0 }, error };
  const obj = (data ?? {}) as Partial<BoardSaveSignal>;
  return {
    data: {
      boards_count: Number(obj.boards_count ?? 0),
      savers_count: Number(obj.savers_count ?? 0),
    },
    error: null,
  };
}
