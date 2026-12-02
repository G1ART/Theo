"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useActingAs } from "@/context/ActingAsContext";
import { useParams, usePathname } from "next/navigation";
import { stampBackFromHref } from "@/lib/artworkBack";
import { listReturnLinkProps } from "@/lib/list/scrollRestore";
import { AuthGate } from "@/components/AuthGate";
import { BoardPitchPackPanel } from "@/components/board/BoardPitchPackPanel";
import { ConfirmActionDialog } from "@/components/ds/ConfirmActionDialog";
import { TourTrigger, TourHelpButton } from "@/components/tour";
import { TOUR_IDS } from "@/lib/tours/tourRegistry";
import { BetaFeedbackPrompt } from "@/components/beta";
import { useT } from "@/lib/i18n/useT";
import {
  pickLocalizedArtworkTitle,
  pickLocalizedMedium,
  pickLocalizedTitle,
} from "@/lib/i18n/pickLocalized";
import { formatSizeForLocale } from "@/lib/size/format";
import { useSizeUnitPref } from "@/lib/size/preference";
import { formatDisplayName } from "@/lib/identity/format";
import { SELECTION_SCREEN_VARIANT } from "@/lib/selectionPdf/imageTargets";
import { getArtworkImageUrl } from "@/lib/supabase/artworks";
import { logBetaEventSync } from "@/lib/beta/logEvent";
import {
  getShortlist,
  listShortlistItems,
  listShortlistCollaborators,
  listShortlistThemes,
  createShortlistTheme,
  renameShortlistTheme,
  deleteShortlistTheme,
  saveShortlistArrangement,
  removeShortlistItem,
  updateShortlist,
  addCollaborator,
  removeCollaborator,
  searchProfilesForCollab,
  rotateShareToken,
  toggleRoomActive,
  type ShortlistRow,
  type ShortlistItemRow,
  type ShortlistCollaboratorRow,
  type ShortlistThemeRow,
} from "@/lib/supabase/shortlists";
import { RoomVisibilityPill } from "@/components/visibility/RoomVisibilityPill";
import { HangShortlistInSpaceCta } from "@/components/simulation/HangShortlistInSpaceCta";
import { SelectionPdfPanel } from "@/components/board/SelectionPdfPanel";
import { SelectionAddWorks } from "@/components/board/SelectionAddWorks";
import { SelectionArrangeList } from "@/components/board/SelectionArrangeList";
import { SelectionSortControl } from "@/components/board/SelectionSortControl";
import { selectionAppendAllowed } from "@/lib/shortlists/appendArtworks";
import {
  arrangeViewHref,
  dismissUnthemed,
  sameGroups,
  SELECTION_SORTS,
  selectionRowFacts,
  sortedSelectionGroups,
  sortKeyOf,
  stackSort,
  withoutSortKind,
  orderBandsLike,
  orderSelectionItems,
  placeArtworks,
  positionForNewTheme,
  promoteUnthemed,
  themePositionsFromGroups,
  visualGroups,
  workAreaCm2,
  type Group,
  type SelectionSort,
  type SortCriterion,
  type SortKind,
} from "@/lib/shortlists/arrange";
import { supabase } from "@/lib/supabase/client";

function ShortlistDetailContent() {
  const { t, locale } = useT();
  const sizePref = useSizeUnitPref();
  const { actingAsProfileId } = useActingAs();
  const params = useParams();
  const pathname = usePathname();
  const id = typeof params.id === "string" ? params.id : "";
  const [shortlist, setShortlist] = useState<ShortlistRow | null>(null);
  const [items, setItems] = useState<ShortlistItemRow[]>([]);
  const [themes, setThemes] = useState<ShortlistThemeRow[]>([]);
  const [collaborators, setCollaborators] = useState<ShortlistCollaboratorRow[]>([]);
  const [actorId, setActorId] = useState<string | null>(null);
  const [arrangeError, setArrangeError] = useState(false);
  const [listSort, setListSort] = useState<SelectionSort>("selection");
  const [sortStack, setSortStack] = useState<SortCriterion[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [descDraft, setDescDraft] = useState("");
  const [collabSearch, setCollabSearch] = useState("");
  const [collabResults, setCollabResults] = useState<
    {
      id: string;
      username: string | null;
      display_name: string | null;
      display_name_ko?: string | null;
      display_name_en?: string | null;
    }[]
  >([]);
  const [collabRole, setCollabRole] = useState<"viewer" | "editor">("viewer");
  const [showCollabPanel, setShowCollabPanel] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [pendingRotate, setPendingRotate] = useState(false);
  const [pendingRemoveItemId, setPendingRemoveItemId] = useState<string | null>(null);
  const [pendingRemoveCollabId, setPendingRemoveCollabId] = useState<string | null>(null);

  const savedArtworkIds = useMemo(
    () => items.flatMap((item) => (item.artwork_id ? [item.artwork_id] : [])),
    [items],
  );

  const refresh = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    const [{ data: sl }, { data: it }, { data: co }, { data: themeRows }] = await Promise.all([
      getShortlist(id),
      listShortlistItems(id),
      listShortlistCollaborators(id),
      listShortlistThemes(id),
    ]);
    setShortlist(sl);
    setItems(it);
    setThemes(themeRows);
    setCollaborators(co);
    if (sl) { setTitleDraft(sl.title); setDescDraft(sl.description ?? ""); }
    setLoading(false);
  }, [id]);

  const reloadItems = useCallback(async () => {
    if (!id) return;
    const { data: it } = await listShortlistItems(id);
    setItems(it);
  }, [id]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => { void refresh(); });
    return () => cancelAnimationFrame(frame);
  }, [refresh]);

  useEffect(() => {
    let cancelled = false;
    void supabase.auth.getSession().then(({ data }) => {
      if (!cancelled) setActorId(data.session?.user?.id ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSaveTitle = useCallback(async () => {
    if (!id || !titleDraft.trim()) return;
    await updateShortlist(id, { title: titleDraft.trim(), description: descDraft.trim() || null });
    setEditingTitle(false);
    void refresh();
  }, [id, titleDraft, descDraft, refresh]);

  const handleConfirmRemoveItem = useCallback(async () => {
    if (!pendingRemoveItemId) return;
    const target = pendingRemoveItemId;
    setPendingRemoveItemId(null);
    await removeShortlistItem(target);
    setItems((prev) => prev.filter((i) => i.id !== target));
  }, [pendingRemoveItemId]);

  const copyShareLink = useCallback(() => {
    if (!shortlist) return;
    const url = `${window.location.origin}/room/${shortlist.share_token}`;
    navigator.clipboard.writeText(url);
    logBetaEventSync("room_copy_link", { shortlist_id: id });
    setLinkCopied(true);
    setTimeout(() => setLinkCopied(false), 2000);
  }, [shortlist, id]);

  const handleConfirmRotateToken = useCallback(async () => {
    if (!id) return;
    setPendingRotate(false);
    const { data: newToken } = await rotateShareToken(id);
    if (newToken) {
      setShortlist((prev) => prev ? { ...prev, share_token: newToken } : prev);
    }
  }, [id]);

  const handleToggleRoom = useCallback(async () => {
    if (!shortlist) return;
    const newVal = !(shortlist.room_active ?? true);
    await toggleRoomActive(id, newVal);
    setShortlist((prev) => prev ? { ...prev, room_active: newVal } : prev);
  }, [shortlist, id]);

  const handleCollabSearch = useCallback(async (q: string) => {
    setCollabSearch(q);
    if (q.trim().length < 2) { setCollabResults([]); return; }
    const { data } = await searchProfilesForCollab(q);
    const existingIds = new Set(collaborators.map((c) => c.profile_id));
    setCollabResults(data.filter((p) => !existingIds.has(p.id)));
  }, [collaborators]);

  const handleAddCollaborator = useCallback(async (profileId: string) => {
    const { error } = await addCollaborator(id, profileId, collabRole);
    if (!error) {
      logBetaEventSync("shortlist_collaborator_added", { shortlist_id: id, profile_id: profileId, role: collabRole });
      setCollabSearch("");
      setCollabResults([]);
      void refresh();
    }
  }, [id, collabRole, refresh]);

  const handleConfirmRemoveCollaborator = useCallback(async () => {
    if (!pendingRemoveCollabId) return;
    const target = pendingRemoveCollabId;
    setPendingRemoveCollabId(null);
    await removeCollaborator(target);
    setCollaborators((prev) => prev.filter((c) => c.id !== target));
  }, [pendingRemoveCollabId]);

  const editorIds = useMemo(
    () => collaborators.filter((collaborator) => collaborator.role === "editor").map((collaborator) => collaborator.profile_id),
    [collaborators],
  );
  const canArrange = Boolean(shortlist) && selectionAppendAllowed({
    actorId,
    ownerId: shortlist?.owner_id ?? "",
    editorIds,
    actingAsOwner: Boolean(actingAsProfileId && shortlist && actingAsProfileId === shortlist.owner_id),
  });

  const persistArrangement = useCallback(async (groups: Group[], themeIds: string[]) => {
    setItems((prev) => applyItemGroups(prev, groups));
    setThemes((prev) => {
      const byId = new Map(prev.map((theme) => [theme.id, theme]));
      const positions = themePositionsFromGroups(groups, themeIds);
      const next = positions.flatMap(({ id: themeId, position }) => {
        const theme = byId.get(themeId);
        return theme ? [{ ...theme, position }] : [];
      });
      const seen = new Set(next.map((theme) => theme.id));
      for (const theme of prev) {
        if (!seen.has(theme.id)) next.push(theme);
      }
      return next;
    });
    if (!id) return;
    const { error } = await saveShortlistArrangement(id, groups, themeIds);
    setArrangeError(Boolean(error));
  }, [id]);

  const applyListSort = useCallback((key: SelectionSort, replacing?: readonly SortCriterion[]) => {
    const nextStack = replacing ?? (key === "selection" ? [] : stackSort(sortStack, key));
    setSortStack(nextStack.map((item) => ({ ...item })));
    if (nextStack.length === 0) {
      setListSort("selection");
      return;
    }
    setListSort(key);
    const groups = screenGroups(items, themes);
    const artworkIds = new Set(items.flatMap((item) => (item.artwork_id ? [item.id] : [])));
    const facts = new Map<string, { year: number | null; areaCm2: number | null; title: string | null }>();
    for (const item of items) {
      if (!item.artwork_id) continue;
      facts.set(item.id, {
        year: item.artwork?.year ?? null,
        areaCm2: item.artwork
          ? workAreaCm2({
              size: item.artwork.size,
              sizeUnit: item.artwork.size_unit,
              widthCm: item.artwork.width_cm,
              heightCm: item.artwork.height_cm,
              depthCm: item.artwork.depth_cm,
              dimsConfirmedAt: item.artwork.dims_confirmed_at,
            })
          : null,
        title: item.artwork
          ? pickLocalizedArtworkTitle(item.artwork, locale) || item.artwork.title || ""
          : "",
      });
    }
    const next = sortedSelectionGroups(groups, facts, artworkIds, nextStack);
    if (sameGroups(groups, next)) return;
    const themeIds = next.flatMap((group) => (group.themeId ? [group.themeId] : []));
    void persistArrangement(next, themeIds);
  }, [items, locale, persistArrangement, sortStack, themes]);

  const removeListSort = useCallback((kind: SortKind) => {
    const nextStack = withoutSortKind(sortStack, kind);
    if (nextStack.length === 0) {
      setListSort("selection");
      setSortStack([]);
      return;
    }
    applyListSort(sortKeyOf(nextStack[nextStack.length - 1]), nextStack);
  }, [applyListSort, sortStack]);

  const addTheme = useCallback(async () => {
    if (!id || !canArrange) return;
    const themeId = crypto.randomUUID();
    const name = t("boards.theme.newName");
    const position = positionForNewTheme(themes.map((theme) => theme.position));
    const optimistic: ShortlistThemeRow = {
      id: themeId,
      shortlist_id: id,
      name,
      position,
      created_at: new Date().toISOString(),
    };
    setThemes((prev) => (prev.some((theme) => theme.id === themeId) ? prev : [...prev, optimistic]));
    const { error } = await createShortlistTheme(id, { id: themeId, name, position });
    if (error) {
      setThemes((prev) => prev.filter((theme) => theme.id !== themeId));
      setArrangeError(true);
      return;
    }
    if (!shortlist?.unthemed_pinned) {
      setShortlist((prev) => (prev ? { ...prev, unthemed_pinned: true } : prev));
      const groups = screenGroups(items, [...themes, optimistic]);
      const themeIds = [...themes.map((theme) => theme.id), themeId];
      const pinned = await saveShortlistArrangement(id, groups, themeIds, { pinUnthemed: true });
      if (pinned.error) setArrangeError(true);
    }
  }, [canArrange, id, items, shortlist?.unthemed_pinned, t, themes]);

  const renameTheme = useCallback(async (themeId: string, name: string) => {
    const trimmed = name.trim().slice(0, 80);
    if (!trimmed) return;
    setThemes((prev) => prev.map((theme) => (theme.id === themeId ? { ...theme, name: trimmed } : theme)));
    const { error } = await renameShortlistTheme(themeId, trimmed);
    if (error) setArrangeError(true);
  }, []);

  const deleteTheme = useCallback(async (themeId: string) => {
    const wasLast = themes.length === 1 && themes[0]?.id === themeId;
    const orderedIds = wasLast ? screenGroups(items, themes).flatMap((group) => group.ids) : null;
    const previous = themes;
    setThemes((prev) => prev.filter((theme) => theme.id !== themeId));
    if (wasLast) setShortlist((prev) => (prev ? { ...prev, unthemed_pinned: true } : prev));
    const { error } = await deleteShortlistTheme(themeId);
    if (error) {
      setThemes(previous);
      setArrangeError(true);
      return;
    }
    if (!wasLast || !orderedIds || !id) return;
    const flat: Group[] = [{ themeId: null, ids: orderedIds }];
    setItems((prev) => applyItemGroups(prev, flat));
    const pinned = await saveShortlistArrangement(id, flat, [], { pinUnthemed: true });
    if (pinned.error) setArrangeError(true);
  }, [id, items, themes]);

  const renameUnthemed = useCallback(async (name: string) => {
    if (!id || !canArrange) return;
    const themeId = crypto.randomUUID();
    const current = screenGroups(items, themes);
    const promoted = promoteUnthemed(current, themes.map((theme) => theme.name), name, themeId);
    if (!promoted.ok) return;
    const positions = themePositionsFromGroups(promoted.groups, [...themes.map((theme) => theme.id), themeId]);
    const position = positions.find((row) => row.id === themeId)?.position ?? positionForNewTheme(themes.map((theme) => theme.position));
    const previousItems = items;
    const previousThemes = themes;
    const previousHidden = Boolean(shortlist?.unthemed_hidden);
    const previousPinned = Boolean(shortlist?.unthemed_pinned);
    const optimistic: ShortlistThemeRow = {
      id: themeId,
      shortlist_id: id,
      name: promoted.name,
      position,
      created_at: new Date().toISOString(),
    };
    setThemes(positions.flatMap(({ id: themeRowId, position: themePosition }) => {
      if (themeRowId === themeId) return [{ ...optimistic, position: themePosition }];
      const theme = previousThemes.find((row) => row.id === themeRowId);
      return theme ? [{ ...theme, position: themePosition }] : [];
    }));
    setItems(applyItemGroups(previousItems, promoted.groups));
    setShortlist((prev) => (prev ? { ...prev, unthemed_hidden: true, unthemed_pinned: true } : prev));
    const created = await createShortlistTheme(id, { id: themeId, name: promoted.name, position });
    if (created.error) {
      setThemes(previousThemes);
      setItems(previousItems);
      setShortlist((prev) => (prev ? { ...prev, unthemed_hidden: previousHidden, unthemed_pinned: previousPinned } : prev));
      setArrangeError(true);
      return;
    }
    const themeIds = promoted.groups.flatMap((group) => (group.themeId ? [group.themeId] : []));
    const saved = await saveShortlistArrangement(id, promoted.groups, themeIds, { hideUnthemed: true, pinUnthemed: true });
    if (saved.error) {
      await deleteShortlistTheme(themeId);
      setThemes(previousThemes);
      setItems(previousItems);
      setShortlist((prev) => (prev ? { ...prev, unthemed_hidden: previousHidden, unthemed_pinned: previousPinned } : prev));
      setArrangeError(true);
      return;
    }
    setArrangeError(false);
  }, [canArrange, id, items, shortlist?.unthemed_hidden, shortlist?.unthemed_pinned, themes]);

  const dismissUnthemedHeader = useCallback(async () => {
    if (!id || !canArrange) return;
    const current = screenGroups(items, themes);
    const verdict = dismissUnthemed(current);
    if (!verdict.ok) return;
    const previousHidden = Boolean(shortlist?.unthemed_hidden);
    const previousPinned = Boolean(shortlist?.unthemed_pinned);
    setShortlist((prev) => (prev ? { ...prev, unthemed_hidden: true, unthemed_pinned: verdict.pinned } : prev));
    const themeIds = verdict.groups.flatMap((group) => (group.themeId ? [group.themeId] : []));
    const saved = await saveShortlistArrangement(id, verdict.groups, themeIds, {
      hideUnthemed: true,
      pinUnthemed: verdict.pinned,
    });
    if (saved.error) {
      setShortlist((prev) => (prev ? { ...prev, unthemed_hidden: previousHidden, unthemed_pinned: previousPinned } : prev));
      setArrangeError(true);
      return;
    }
    setArrangeError(false);
  }, [canArrange, id, items, shortlist?.unthemed_hidden, shortlist?.unthemed_pinned, themes]);

  const persistArtworks = useCallback((artworkGroups: Group[], themeIds: string[]) => {
    const artworkItemIds = new Set(items.flatMap((item) => (item.artwork_id ? [item.id] : [])));
    const itemIdByArtwork = new Map(
      items.flatMap((item) => (item.artwork_id ? [[item.artwork_id, item.id] as const] : [])),
    );
    const mapped = artworkGroups.map((group) => ({
      themeId: group.themeId,
      ids: group.ids.flatMap((artworkId) => {
        const itemId = itemIdByArtwork.get(artworkId);
        return itemId ? [itemId] : [];
      }),
    }));
    const current = visualGroups(
      items.map((item) => ({ id: item.id, themeId: item.theme_id ?? null })),
      themes.map((theme) => ({ id: theme.id, position: theme.position })),
    );
    const placed = placeArtworks(current, mapped, artworkItemIds);
    void persistArrangement(orderBandsLike(placed, mapped), themeIds);
  }, [items, persistArrangement, themes]);

  const orderedItems = useMemo(
    () => orderSelectionItems(
      items.map((item) => ({
        ...item,
        themeId: item.theme_id ?? null,
        createdAt: item.created_at,
      })),
      themes,
    ),
    [items, themes],
  );

  if (loading) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-8">
        <p className="text-zinc-500">{t("common.loading")}</p>
      </main>
    );
  }

  if (!shortlist) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-8">
        <p className="text-red-600">{t("boards.empty")}</p>
      </main>
    );
  }

  const roomActive = shortlist.room_active ?? true;
  const itemsLabel =
    items.length === 1
      ? t("boards.itemCountOne")
      : t("boards.itemCount").replace("{n}", String(items.length));

  return (
    <main className="mx-auto max-w-2xl px-4 py-8">
      <TourTrigger tourId={TOUR_IDS.boardDetail} />
      <div className="mb-6 flex items-center justify-between gap-2">
        <Link href="/my/shortlists" {...listReturnLinkProps("/my/shortlists")} className="inline-block text-sm text-zinc-600 hover:text-zinc-900">
          ← {t("boards.title")}
        </Link>
        <TourHelpButton tourId={TOUR_IDS.boardDetail} />
      </div>

      {/* Title / Description */}
      {editingTitle ? (
        <div className="mb-6 space-y-2">
          <input type="text" value={titleDraft} onChange={(e) => setTitleDraft(e.target.value)} className="w-full rounded border border-zinc-300 px-3 py-2 text-lg font-semibold" />
          <textarea value={descDraft} onChange={(e) => setDescDraft(e.target.value)} placeholder={t("boards.createTitlePlaceholder")} rows={2} className="w-full rounded border border-zinc-300 px-3 py-2 text-sm" />
          <div className="flex gap-2">
            <button type="button" onClick={() => void handleSaveTitle()} className="rounded bg-zinc-900 px-3 py-1.5 text-sm text-white hover:bg-zinc-800">{t("common.save")}</button>
            <button type="button" onClick={() => setEditingTitle(false)} className="rounded border border-zinc-300 px-3 py-1.5 text-sm text-zinc-600 hover:bg-zinc-50">{t("common.cancel")}</button>
          </div>
        </div>
      ) : (
        <div data-tour="board-detail-header" className="mb-4">
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-semibold text-zinc-900">{shortlist.title}</h1>
            <button type="button" onClick={() => setEditingTitle(true)} className="text-xs text-zinc-500 hover:text-zinc-800">{t("common.edit")}</button>
          </div>
          {shortlist.description && <p className="mt-1 text-sm text-zinc-600">{shortlist.description}</p>}
          <p className="mt-1 text-xs text-zinc-400">
            {itemsLabel}
            {collaborators.length > 0 ? ` · ${collaborators.length}` : ""}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <RoomVisibilityPill
              ownerProfileId={shortlist.owner_id}
              roomId={shortlist.id}
            />
            {/* Sprint 6 Phase D — calm cross-link into the Relationship
                Desk so the operator can pivot from "this room" to
                "the people connected to this room" without leaving
                the studio. */}
            <Link
              href="/my/network?tab=relationships"
              className="text-xs text-zinc-500 underline-offset-2 hover:text-zinc-700 hover:underline"
            >
              {t("nav.relationships")}
            </Link>
          </div>
        </div>
      )}

      {/*
        2026-08-17 (14) Chunk C — "이 보드를 공간에 걸어보기" CTA.
        Sits directly under the header, above the "Promote to
        exhibition" affordance, so curators and collectors see the
        space seed action right where they pivot from board → next
        step. Filters to artwork-bearing shortlists; the CTA hides
        entirely on empty boards.
      */}
      {items.some((i) => Boolean(i.artwork_id)) && (
        <HangShortlistInSpaceCta
          shortlistId={id}
          shortlistTitle={shortlist.title}
          hasFlatArtworks={items.some((i) => Boolean(i.artwork_id))}
        />
      )}

      {/* Promote to exhibition post */}
      {(() => {
        const artworkCount = items.filter((i) => i.artwork_id).length;
        const canPromote = artworkCount > 0;
        return (
          <div className="mb-6 rounded-xl border border-zinc-200 bg-gradient-to-b from-white to-zinc-50/60 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-zinc-900">{t("boards.promote.cta")}</p>
                <p className="mt-0.5 text-xs text-zinc-500">
                  {canPromote ? t("boards.promote.hint") : t("boards.promote.disabledHint")}
                </p>
              </div>
              <Link
                href={canPromote ? `/my/exhibitions/new?fromBoard=${id}` : "#"}
                aria-disabled={!canPromote}
                tabIndex={canPromote ? 0 : -1}
                onClick={(e) => {
                  if (!canPromote) {
                    e.preventDefault();
                    return;
                  }
                  logBetaEventSync("board_promote_started", {
                    shortlist_id: id,
                    artwork_count: artworkCount,
                  });
                }}
                className={`shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                  canPromote
                    ? "bg-zinc-900 text-white hover:bg-zinc-800"
                    : "cursor-not-allowed bg-zinc-100 text-zinc-400"
                }`}
              >
                {t("exhibition.create")}
              </Link>
            </div>
          </div>
        );
      })()}

      {/* Share */}
      <SelectionPdfPanel
        shortlistId={id}
        canEdit={canArrange}
        themes={themes.map((theme) => ({ id: theme.id, name: theme.name, position: theme.position }))}
        unthemedHidden={Boolean(shortlist.unthemed_hidden)}
        unthemedPinned={Boolean(shortlist.unthemed_pinned) || themes.length > 0}
        onPersist={(groups, themeIds) => {
          setListSort("selection");
          setSortStack([]);
          persistArtworks(groups, themeIds);
        }}
        items={items.map((item) => ({
          itemId: item.id,
          artworkId: item.artwork_id,
          title: item.artwork
            ? pickLocalizedArtworkTitle(item.artwork, locale) || item.artwork.title
            : null,
          imagePath: item.artwork?.image_path ?? null,
          themeId: item.theme_id ?? null,
          position: item.position,
          createdAt: item.created_at,
        }))}
      />

      <div data-tour="board-detail-share" className="mb-6 flex flex-wrap items-center gap-2">
        <button type="button" onClick={copyShareLink} className="rounded border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700 hover:bg-zinc-50">
          {linkCopied ? t("boards.share.copied") : t("boards.share.copy")}
        </button>
        <button type="button" onClick={() => void handleToggleRoom()} className={`rounded border px-3 py-1.5 text-sm ${roomActive ? "border-zinc-300 text-zinc-700" : "border-zinc-200 text-zinc-400"}`}>
          {roomActive ? t("boards.share.linkActive") : t("boards.share.linkDisabled")}
        </button>
        <button type="button" onClick={() => setPendingRotate(true)} className="text-xs text-zinc-400 hover:text-zinc-600">
          {t("boards.share.resetLink")}
        </button>
      </div>

      <div data-tour="board-detail-pitch-pack">
        <BoardPitchPackPanel boardId={id} itemCount={items.length} />
      </div>

      {/* People */}
      <div className="mb-6">
        <button type="button" onClick={() => setShowCollabPanel(!showCollabPanel)} className="mb-2 text-sm text-zinc-500 hover:text-zinc-700">
          {t("boards.collab.title")}
          {collaborators.length > 0 ? ` · ${collaborators.length}` : ""}
          {" "}
          {showCollabPanel ? "▲" : "▼"}
        </button>
        {showCollabPanel && (
          <div className="rounded-lg border border-zinc-200 bg-white p-4">
            <div className="mb-3 flex gap-2">
              <input type="text" value={collabSearch} onChange={(e) => void handleCollabSearch(e.target.value)} placeholder={t("boards.collab.searchPlaceholder")} className="flex-1 rounded border border-zinc-300 px-3 py-1.5 text-sm" />
              <select value={collabRole} onChange={(e) => setCollabRole(e.target.value as "viewer" | "editor")} className="rounded border border-zinc-300 px-2 py-1.5 text-sm">
                <option value="viewer">{t("boards.collab.role.viewer")}</option>
                <option value="editor">{t("boards.collab.role.editor")}</option>
              </select>
            </div>
            {collabResults.length > 0 && (
              <ul className="mb-3 space-y-1">
                {collabResults.map((p) => (
                  <li key={p.id} className="flex items-center justify-between rounded bg-zinc-50 px-3 py-1.5 text-sm">
                    <span>
                      {formatDisplayName(p, t, locale) ||
                        p.username ||
                        p.id.slice(0, 8)}
                    </span>
                    <button type="button" onClick={() => void handleAddCollaborator(p.id)} className="text-xs font-medium text-zinc-700 hover:text-zinc-900">{t("boards.collab.add")}</button>
                  </li>
                ))}
              </ul>
            )}
            {collaborators.length === 0 ? (
              <p className="text-sm text-zinc-500">{t("boards.collab.empty")}</p>
            ) : (
              <ul className="space-y-1">
                {collaborators.map((c) => (
                  <li key={c.id} className="flex items-center justify-between rounded px-3 py-1.5 text-sm hover:bg-zinc-50">
                    <span>
                      {(c.profile
                        ? formatDisplayName(c.profile, t, locale)
                        : null) ||
                        c.profile?.username ||
                        c.profile_id.slice(0, 8)}
                      <span className="ml-2 rounded bg-zinc-100 px-1.5 py-0.5 text-xs text-zinc-500">
                        {c.role === "editor" ? t("boards.collab.role.editor") : t("boards.collab.role.viewer")}
                      </span>
                    </span>
                    <button type="button" onClick={() => setPendingRemoveCollabId(c.id)} className="text-xs text-red-500 hover:text-red-700">{t("boards.collab.remove")}</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      <SelectionAddWorks
        shortlistId={id}
        ownerId={shortlist.owner_id}
        editorIds={editorIds}
        savedArtworkIds={savedArtworkIds}
        onAdded={() => {
          void reloadItems();
        }}
        addThemeLabel={t("boards.theme.add")}
        onAddTheme={canArrange && items.length > 0 ? () => { void addTheme(); } : undefined}
        extra={canArrange && items.length > 0 ? (
          <SelectionSortControl
            caption={t("boards.arrange.sort")}
            criteria={sortStack.map((criterion) => ({
              kind: criterion.kind,
              label: t(`boards.arrange.sort.${sortKeyOf(criterion)}`),
            }))}
            emptyLabel={t(`boards.arrange.sort.${listSort}`)}
            addLabel={t("boards.arrange.sort.add")}
            removeLabel={t("boards.arrange.sort.remove")}
            options={SELECTION_SORTS.map((key) => ({
              value: key,
              label: t(`boards.arrange.sort.${key}`),
            }))}
            onChoose={(value) => {
              if ((SELECTION_SORTS as readonly string[]).includes(value)) applyListSort(value as SelectionSort);
            }}
            onRemove={(kind) => {
              if (kind === "year" || kind === "area" || kind === "title") removeListSort(kind);
            }}
            className="inline-flex flex-wrap items-center gap-1.5 text-sm text-zinc-600"
            selectClassName="rounded border border-zinc-300 bg-white px-2 py-1.5 text-sm text-zinc-700"
          />
        ) : null}
      />

      {items.length === 0 ? (
        <div data-tour="board-detail-items" className="rounded-xl border border-dashed border-zinc-200 bg-zinc-50/70 p-6 text-center">
          <p className="text-sm text-zinc-600">{t("boards.empty")}</p>
          <p className="mt-1 text-xs text-zinc-500">{t("boards.emptyHint")}</p>
        </div>
      ) : (
        <div data-tour="board-detail-items">
          {arrangeError ? <p className="mb-2 text-xs text-red-600">{t("boards.theme.saveFailed")}</p> : null}
          <SelectionArrangeList
            rows={orderedItems.map((item) => ({
              id: item.id,
              title: itemTitle(item, locale, t),
              imageUrl: item.artwork?.image_path
                ? getArtworkImageUrl(item.artwork.image_path, SELECTION_SCREEN_VARIANT)
                : null,
              themeId: item.theme_id ?? null,
            }))}
            themes={[...themes]
              .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id))
              .map((theme) => ({ id: theme.id, name: theme.name, position: theme.position }))}
            canEdit={canArrange}
            countLabel={(count) => t("boards.theme.count").replace("{n}", String(count))}
            noneLabel={t("boards.theme.none")}
            unthemedHidden={Boolean(shortlist.unthemed_hidden)}
            unthemedPinned={Boolean(shortlist.unthemed_pinned) || themes.length > 0}
            freshThemeName={t("boards.theme.newName")}
            duplicateLabel={t("boards.theme.duplicate")}
            unthemedBlockedLabel={t("boards.theme.unthemedDeleteBlocked")}
            deleteLabel={t("boards.theme.delete")}
            collapseLabel={t("boards.theme.collapse")}
            expandLabel={t("boards.theme.expand")}
            upLabel={t("boards.pdf.up")}
            downLabel={t("boards.pdf.down")}
            onArrange={(groups, themeIds) => {
              setListSort("selection");
              setSortStack([]);
              void persistArrangement(groups, themeIds);
            }}
            onRenameTheme={canArrange ? (themeId, name) => { void renameTheme(themeId, name); } : undefined}
            onDeleteTheme={canArrange ? (themeId) => { void deleteTheme(themeId); } : undefined}
            onRenameUnthemed={canArrange ? (name) => { void renameUnthemed(name); } : undefined}
            onDismissUnthemed={canArrange ? () => { void dismissUnthemedHeader(); } : undefined}
            renderTitle={(row) => {
              const item = items.find((entry) => entry.id === row.id);
              const href = item
                ? arrangeViewHref("view", {
                    artworkId: item.artwork_id && item.artwork ? item.artwork_id : null,
                    exhibitionId: item.exhibition_id && item.exhibition ? item.exhibition_id : null,
                  })
                : null;
              const muted = Boolean(item && !item.artwork && !item.exhibition);
              const facts = item ? artworkFacts(item, locale, t, sizePref) : "";
              return (
                <div className="min-w-0">
                  <div className="flex min-w-0 items-center gap-2">
                    <p className={`min-w-0 truncate text-sm ${muted ? "text-zinc-500" : "text-zinc-900"}`}>{row.title}</p>
                    {href ? (
                      <Link
                        href={href}
                        draggable={false}
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={(event) => {
                          event.stopPropagation();
                          stampBackFromHref(href);
                        }}
                        className="shrink-0 text-xs text-zinc-400 hover:text-zinc-700"
                      >
                        {t("boards.arrange.view")}
                      </Link>
                    ) : null}
                  </div>
                  {facts ? <p className="truncate text-xs text-zinc-500">{facts}</p> : null}
                </div>
              );
            }}
            renderBody={(row) => {
              const item = items.find((entry) => entry.id === row.id);
              if (!item?.note) return null;
              return <p className="text-xs text-zinc-500">{item.note}</p>;
            }}
            renderTrailing={(row) => (
              <button
                type="button"
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  setPendingRemoveItemId(row.id);
                }}
                className="self-start text-xs text-zinc-400 hover:text-red-600"
              >
                ×
              </button>
            )}
          />
        </div>
      )}
      <ConfirmActionDialog
        open={pendingRotate}
        title={t("shortlist.rotate.title")}
        description={t("shortlist.rotate.desc")}
        confirmLabel={t("shortlist.rotate.confirm")}
        cancelLabel={t("common.cancel")}
        tone="destructive"
        onConfirm={() => void handleConfirmRotateToken()}
        onCancel={() => setPendingRotate(false)}
      />
      <ConfirmActionDialog
        open={pendingRemoveItemId !== null}
        title={t("shortlist.removeItem.title")}
        description={t("shortlist.removeItem.desc")}
        confirmLabel={t("shortlist.removeItem.confirm")}
        cancelLabel={t("common.cancel")}
        tone="destructive"
        onConfirm={() => void handleConfirmRemoveItem()}
        onCancel={() => setPendingRemoveItemId(null)}
      />
      <ConfirmActionDialog
        open={pendingRemoveCollabId !== null}
        title={t("shortlist.removeCollab.title")}
        description={t("shortlist.removeCollab.desc")}
        confirmLabel={t("shortlist.removeCollab.confirm")}
        cancelLabel={t("common.cancel")}
        tone="destructive"
        onConfirm={() => void handleConfirmRemoveCollaborator()}
        onCancel={() => setPendingRemoveCollabId(null)}
      />
      <BetaFeedbackPrompt
        pageKey="board_detail"
        contextType="shortlist"
        contextId={id}
      />
    </main>
  );
}

function artworkFacts(
  item: ShortlistItemRow,
  locale: "en" | "ko",
  translate: (key: string) => string,
  sizePref: ReturnType<typeof useSizeUnitPref>,
): string {
  const artwork = item.artwork;
  if (!artwork) return "";
  const size = formatSizeForLocale(artwork.size, locale, artwork.size_unit ?? null, sizePref);
  return selectionRowFacts({
    artist: namedArtist(artwork.artist, translate, locale),
    year: artwork.year != null ? String(artwork.year) : "",
    medium: pickLocalizedMedium(artwork, locale),
    size,
  });
}

function namedArtist(
  artist: NonNullable<ShortlistItemRow["artwork"]>["artist"],
  translate: (key: string) => string,
  locale: "en" | "ko",
): string {
  if (!artist) return "";
  const hasName = [artist.display_name, artist.display_name_ko, artist.display_name_en, artist.username]
    .some((value) => (value ?? "").trim().length > 0);
  if (!hasName) return "";
  const name = formatDisplayName(artist, translate, locale).trim();
  const placeholder = translate("identity.incompletePlaceholder");
  if (!name || name === placeholder || name === "설정 중인 프로필" || name === "알 수 없는 사용자") return "";
  return name;
}

function itemTitle(
  item: ShortlistItemRow,
  locale: "en" | "ko",
  translate: (key: string) => string,
): string {
  if (item.artwork) {
    return pickLocalizedArtworkTitle(item.artwork, locale) || item.artwork.title || "Untitled";
  }
  if (item.exhibition) {
    return pickLocalizedTitle(item.exhibition, locale) || item.exhibition.title || "Exhibition";
  }
  if (item.artwork_id) return translate("boards.unavailableWork");
  return "—";
}

function screenGroups(items: readonly ShortlistItemRow[], themes: readonly ShortlistThemeRow[]): Group[] {
  const ordered = orderSelectionItems(
    items.map((item) => ({
      ...item,
      themeId: item.theme_id ?? null,
      createdAt: item.created_at,
    })),
    themes,
  );
  return visualGroups(
    ordered.map((item) => ({ id: item.id, themeId: item.themeId ?? null })),
    [...themes]
      .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id))
      .map((theme) => ({ id: theme.id, position: theme.position })),
  );
}

function applyItemGroups(items: ShortlistItemRow[], groups: readonly Group[]): ShortlistItemRow[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const next: ShortlistItemRow[] = [];
  let position = 0;
  const seen = new Set<string>();
  for (const group of groups) {
    for (const itemId of group.ids) {
      const item = byId.get(itemId);
      if (!item || seen.has(itemId)) continue;
      seen.add(itemId);
      next.push({ ...item, position: position++, theme_id: group.themeId });
    }
  }
  for (const item of items) {
    if (seen.has(item.id)) continue;
    next.push({ ...item, position: position++ });
  }
  return next;
}

export default function ShortlistDetailPage() {
  return (
    <AuthGate>
      <ShortlistDetailContent />
    </AuthGate>
  );
}
