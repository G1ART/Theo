"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useActingAs } from "@/context/ActingAsContext";
import { logBetaEventSync } from "@/lib/beta/logEvent";
import { formatDisplayName } from "@/lib/identity/format";
import { pickLocalizedArtworkTitle } from "@/lib/i18n/pickLocalized";
import { useT } from "@/lib/i18n/useT";
import { PUBLIC_PROFILE_ARTWORK_LIMIT } from "@/lib/artworks/publicProfileQuery";
import { selectionAppendAllowed } from "@/lib/shortlists/appendArtworks";
import { searchPeople, type PublicProfile } from "@/lib/supabase/artists";
import {
  applyProfileOrdering,
  getArtworkImageUrl,
  getProfileArtworkOrders,
  listPublicArtworksByArtistId,
  listPublicArtworksListedByProfileId,
  type ArtworkWithLikes,
} from "@/lib/supabase/artworks";
import { supabase } from "@/lib/supabase/client";
import { addArtworksToShortlist } from "@/lib/supabase/shortlists";

type Notice =
  | { kind: "added"; count: number }
  | { kind: "failed"; count: number }
  | { kind: "forbidden" }
  | { kind: "already" }
  | { kind: "empty" };

function coverPath(artwork: ArtworkWithLikes): string | null {
  const images = [...(artwork.artwork_images ?? [])].sort(
    (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0),
  );
  return images[0]?.storage_path ?? null;
}

export function SelectionAddWorks({
  shortlistId,
  ownerId,
  editorIds,
  savedArtworkIds,
  onAdded,
  onAddTheme,
  addThemeLabel,
  extra,
}: {
  shortlistId: string;
  ownerId: string;
  editorIds: readonly string[];
  savedArtworkIds: readonly string[];
  onAdded: () => void;
  onAddTheme?: () => void;
  addThemeLabel?: string;
  /** Sits on the same row as add-works and add-theme. */
  extra?: ReactNode;
}) {
  const { t, locale } = useT();
  const { actingAsProfileId } = useActingAs();
  const actingAsOwner = Boolean(actingAsProfileId && actingAsProfileId === ownerId);
  const [actorId, setActorId] = useState<string | null>(null);
  const [actorReady, setActorReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [pickedQuery, setPickedQuery] = useState("");
  const [searchFailed, setSearchFailed] = useState(false);
  const [resultsQuery, setResultsQuery] = useState("");
  const [results, setResults] = useState<PublicProfile[]>([]);
  const [artist, setArtist] = useState<PublicProfile | null>(null);
  const [works, setWorks] = useState<ArtworkWithLikes[]>([]);
  const [worksState, setWorksState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [justAdded, setJustAdded] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const worksRequest = useRef(0);

  useEffect(() => {
    let cancelled = false;
    void supabase.auth.getSession().then(({ data }) => {
      if (cancelled) return;
      setActorId(data.session?.user?.id ?? null);
      setActorReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      worksRequest.current += 1;
    };
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (!open || !q) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void searchPeople({ q, roles: ["artist"], limit: 10 }).then(({ data, error }) => {
        if (cancelled) return;
        setResultsQuery(q);
        if (error && (data ?? []).length === 0) {
          setSearchFailed(true);
          setResults([]);
          return;
        }
        setSearchFailed(false);
        setResults(data ?? []);
      });
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query]);

  const loadWorks = useCallback(async (artistId: string) => {
    const token = ++worksRequest.current;
    setWorksState("loading");
    setWorks([]);
    try {
      const [asArtist, asLister] = await Promise.all([
        listPublicArtworksByArtistId(artistId, { limit: PUBLIC_PROFILE_ARTWORK_LIMIT }),
        listPublicArtworksListedByProfileId(artistId, { limit: PUBLIC_PROFILE_ARTWORK_LIMIT }),
      ]);
      if (token !== worksRequest.current) return;
      const artistRows = asArtist.data ?? [];
      const listedRows = asLister.data ?? [];
      if (asArtist.error && artistRows.length === 0 && asLister.error && listedRows.length === 0) {
        setWorksState("error");
        return;
      }
      const seen = new Set<string>();
      const merged: ArtworkWithLikes[] = [];
      for (const artwork of [...artistRows, ...listedRows]) {
        if (seen.has(artwork.id)) continue;
        seen.add(artwork.id);
        merged.push(artwork);
      }
      const { data: order } = await getProfileArtworkOrders(
        artistId,
        merged.map((artwork) => artwork.id),
      );
      if (token !== worksRequest.current) return;
      setWorks(applyProfileOrdering(merged, order ?? new Map()));
      setWorksState("ready");
    } catch {
      if (token !== worksRequest.current) return;
      setWorksState("error");
    }
  }, []);

  const savedSet = useMemo(() => {
    const set = new Set(savedArtworkIds);
    for (const id of justAdded) set.add(id);
    return set;
  }, [savedArtworkIds, justAdded]);

  const selectedIds = works.flatMap((work) =>
    checked.has(work.id) && !savedSet.has(work.id) ? [work.id] : [],
  );

  const allowed =
    actorReady &&
    selectionAppendAllowed({
      actorId,
      ownerId,
      editorIds,
      actingAsOwner,
    });

  const pickArtist = (person: PublicProfile) => {
    setArtist(person);
    setPickedQuery(query.trim());
    setChecked(new Set());
    setNotice(null);
    void loadWorks(person.id);
  };

  const confirm = async () => {
    if (adding) return;
    if (selectedIds.length === 0) {
      const allSaved = works.length > 0 && works.every((work) => savedSet.has(work.id));
      setNotice(allSaved || checked.size > 0 ? { kind: "already" } : { kind: "empty" });
      return;
    }
    setAdding(true);
    setNotice(null);
    const result = await addArtworksToShortlist(shortlistId, selectedIds, {
      access: { ownerId, editorIds, actingAsOwner },
    });
    setAdding(false);
    if (result.addedIds.length > 0) {
      setJustAdded((prev) => [...prev, ...result.addedIds]);
      setChecked((prev) => {
        const next = new Set(prev);
        for (const id of result.addedIds) next.delete(id);
        return next;
      });
      logBetaEventSync("shortlist_item_added", {
        shortlist_id: shortlistId,
        artwork_count: result.added,
      });
      onAdded();
    }
    if (result.reason === "ok") {
      setChecked(new Set());
      setNotice({ kind: "added", count: result.added });
      return;
    }
    if (result.reason === "already") {
      setChecked(new Set());
      setNotice({ kind: "already" });
      return;
    }
    if (result.reason === "empty") {
      setNotice({ kind: "empty" });
      return;
    }
    if (result.reason === "forbidden") {
      setNotice({ kind: "forbidden" });
      return;
    }
    setNotice({ kind: "failed", count: result.added });
  };

  if (!allowed) return null;

  const queryTrimmed = query.trim();
  const searchMatches = resultsQuery === queryTrimmed && queryTrimmed.length > 0;
  const awaitingSearch =
    open && queryTrimmed.length > 0 && queryTrimmed !== pickedQuery && !searchMatches;
  const showSearching = awaitingSearch;
  const showResults =
    searchMatches && !searchFailed && results.length > 0 && queryTrimmed !== pickedQuery;
  const showNoResults =
    searchMatches && !searchFailed && results.length === 0 && queryTrimmed !== pickedQuery;
  const showSearchFailed = searchMatches && searchFailed && queryTrimmed !== pickedQuery;
  const artistName = artist ? formatDisplayName(artist, t, locale) || artist.username || "" : "";

  return (
    <section className="mb-6">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className="rounded border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700 hover:bg-zinc-50"
        >
          {t("boards.addWorks.open")}
        </button>
        {onAddTheme && addThemeLabel ? (
          <button
            type="button"
            onClick={onAddTheme}
            className="rounded border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700 hover:bg-zinc-50"
          >
            {addThemeLabel}
          </button>
        ) : null}
        {extra}
      </div>
      {open ? (
        <div className="mt-3 rounded-xl border border-zinc-200 bg-white p-4">
          <div className="flex items-start justify-between gap-3">
            <label className="min-w-0 flex-1">
              <span className="text-sm font-medium text-zinc-900">{t("boards.addWorks.searchLabel")}</span>
              <input
                type="text"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("boards.addWorks.searchPlaceholder")}
                className="mt-2 w-full rounded border border-zinc-300 px-3 py-1.5 text-sm"
              />
            </label>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-xs text-zinc-500 hover:text-zinc-800"
            >
              {t("common.close")}
            </button>
          </div>
          {showSearching ? (
            <p className="mt-2 text-xs text-zinc-500">{t("boards.addWorks.searching")}</p>
          ) : null}
          {showSearchFailed ? (
            <p className="mt-2 rounded-md bg-red-50 px-3 py-1.5 text-xs text-red-700">
              {t("boards.addWorks.searchFailed")}
            </p>
          ) : null}
          {showNoResults ? (
            <p className="mt-2 text-sm text-zinc-500">{t("boards.addWorks.noResults")}</p>
          ) : null}
          {showResults ? (
            <ul className="mt-2 space-y-1">
              {results.map((person) => (
                <li key={person.id}>
                  <button
                    type="button"
                    onClick={() => pickArtist(person)}
                    className="flex w-full items-center justify-between rounded bg-zinc-50 px-3 py-1.5 text-left text-sm text-zinc-800 hover:bg-zinc-100"
                  >
                    {formatDisplayName(person, t, locale) || person.username || person.id.slice(0, 8)}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          {artist ? (
            <div className="mt-4">
              <p className="text-sm font-medium text-zinc-900">{artistName}</p>
              {worksState === "loading" ? (
                <p className="mt-2 text-sm text-zinc-500">{t("boards.addWorks.loadingWorks")}</p>
              ) : null}
              {worksState === "error" ? (
                <div className="mt-2">
                  <p className="text-sm text-red-700">{t("boards.addWorks.worksFailed")}</p>
                  <button
                    type="button"
                    onClick={() => void loadWorks(artist.id)}
                    className="mt-2 text-sm text-zinc-700 hover:text-zinc-900"
                  >
                    {t("common.retry")}
                  </button>
                </div>
              ) : null}
              {worksState === "ready" && works.length === 0 ? (
                <p className="mt-2 text-sm text-zinc-500">{t("boards.addWorks.noWorks")}</p>
              ) : null}
              {works.length > 0 ? (
                <>
                  <ul className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-3">
                    {works.map((work) => {
                      const saved = savedSet.has(work.id);
                      const title =
                        pickLocalizedArtworkTitle(work, locale) || work.title || "Untitled";
                      const path = coverPath(work);
                      const image = path ? getArtworkImageUrl(path, "thumb") : null;
                      const body = (
                        <>
                          <div className="relative aspect-square overflow-hidden rounded bg-zinc-100">
                            {image ? (
                              <img src={image} alt={title} className="h-full w-full object-cover" />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center px-3 text-center text-xs text-zinc-400">
                                {title}
                              </div>
                            )}
                            {saved ? (
                              <span className="absolute left-1.5 top-1.5 rounded bg-white/90 px-1.5 py-0.5 text-xs text-zinc-600">
                                {t("boards.addWorks.saved")}
                              </span>
                            ) : (
                              <input
                                type="checkbox"
                                className="absolute left-1.5 top-1.5"
                                checked={checked.has(work.id)}
                                aria-label={title}
                                onChange={(event) => {
                                  setChecked((prev) => {
                                    const next = new Set(prev);
                                    if (event.target.checked) next.add(work.id);
                                    else next.delete(work.id);
                                    return next;
                                  });
                                }}
                              />
                            )}
                          </div>
                          <p className="mt-1 truncate text-sm font-medium text-zinc-800">{title}</p>
                        </>
                      );
                      if (saved) {
                        return (
                          <li key={work.id} className="rounded-lg border border-zinc-200 bg-white p-2">
                            {body}
                          </li>
                        );
                      }
                      return (
                        <li key={work.id}>
                          <label
                            className={`relative block cursor-pointer rounded-lg border bg-white p-2 ${
                              checked.has(work.id) ? "border-zinc-900" : "border-zinc-200"
                            }`}
                          >
                            {body}
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => void confirm()}
                      disabled={adding}
                      className="w-full rounded-lg bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                    >
                      {adding
                        ? t("boards.addWorks.adding")
                        : t("boards.addWorks.addCount").replace("{n}", String(selectedIds.length))}
                    </button>
                  </div>
                </>
              ) : null}
              {notice?.kind === "added" || (notice?.kind === "failed" && notice.count > 0) ? (
                <p role="status" className="mt-3 text-sm text-zinc-700">
                  {t("boards.addWorks.added").replace("{n}", String(notice.count))}
                </p>
              ) : null}
              {notice?.kind === "failed" ? (
                <p className="mt-2 rounded-md bg-red-50 px-3 py-1.5 text-xs text-red-700">
                  {t("boards.addWorks.failed")}
                </p>
              ) : null}
              {notice?.kind === "forbidden" ? (
                <p className="mt-3 rounded-md bg-red-50 px-3 py-1.5 text-xs text-red-700">
                  {t("boards.addWorks.forbidden")}
                </p>
              ) : null}
              {notice?.kind === "already" ? (
                <p role="status" className="mt-3 text-sm text-zinc-600">
                  {t("boards.addWorks.already")}
                </p>
              ) : null}
              {notice?.kind === "empty" ? (
                <p className="mt-3 text-sm text-zinc-600">{t("boards.addWorks.noneSelected")}</p>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
