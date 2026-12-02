/**
 * Plan a bulk append onto a selection.
 *
 * Existing rows keep their positions. New works are placed after the
 * current maximum, in the order the caller lists them (the on-screen
 * grid). Already-saved works are left out so a second confirm does not
 * insert them again. The database unique index is the backstop.
 */

export type SelectionItemRef = {
  artworkId: string | null;
  position: number;
};

export type SelectionAppendAccess = {
  actorId: string | null;
  ownerId: string;
  editorIds: readonly string[];
  /** Delegate is operating as the selection owner. */
  actingAsOwner: boolean;
};

export type SelectionAppendRow = {
  artworkId: string;
  position: number;
};

export type SelectionAppendDecision =
  | { ok: false; reason: "empty" | "forbidden"; skippedIds: string[] }
  | { ok: false; reason: "already"; skippedIds: string[] }
  | { ok: true; reason: "ok"; rows: SelectionAppendRow[]; skippedIds: string[] };

export function selectionAppendAllowed(access: SelectionAppendAccess): boolean {
  if (!access.actorId) return false;
  if (access.actingAsOwner) return true;
  if (access.actorId === access.ownerId) return true;
  return access.editorIds.includes(access.actorId);
}

function dedupeIds(ids: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    const trimmed = id.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

export function decideSelectionAppend(input: {
  access: SelectionAppendAccess | null;
  existing: readonly SelectionItemRef[];
  requestedIds: readonly string[];
}): SelectionAppendDecision {
  if (input.access && !selectionAppendAllowed(input.access)) {
    return { ok: false, reason: "forbidden", skippedIds: [] };
  }

  const requested = dedupeIds(input.requestedIds);
  if (requested.length === 0) {
    return { ok: false, reason: "empty", skippedIds: [] };
  }

  const existingIds = new Set(
    input.existing.flatMap((row) => (row.artworkId ? [row.artworkId] : [])),
  );
  const skippedIds = requested.filter((id) => existingIds.has(id));
  const fresh = requested.filter((id) => !existingIds.has(id));
  if (fresh.length === 0) {
    return { ok: false, reason: "already", skippedIds };
  }

  let max = -1;
  for (const row of input.existing) {
    if (Number.isFinite(row.position) && row.position > max) max = row.position;
  }

  return {
    ok: true,
    reason: "ok",
    skippedIds,
    rows: fresh.map((artworkId, index) => ({
      artworkId,
      position: max + 1 + index,
    })),
  };
}

export function isUniqueArtworkConflict(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const row = error as { code?: unknown; message?: unknown; details?: unknown };
  if (row.code === "23505") return true;
  const text = `${String(row.message ?? "")} ${String(row.details ?? "")}`;
  return text.includes("uq_shortlist_artwork");
}

export function isSelectionWriteForbidden(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const row = error as { code?: unknown; message?: unknown };
  if (row.code === "42501" || row.code === "PGRST301") return true;
  const text = String(row.message ?? "").toLowerCase();
  return text.includes("row-level security") || text.includes("permission denied");
}
