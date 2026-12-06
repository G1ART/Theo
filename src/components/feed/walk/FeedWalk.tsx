"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { EmptyState, FeedGridSkeleton } from "@/components/ds";
import { readPersistedAuth } from "@/lib/feed/walk/boot";
import { keepVisibleModules } from "@/lib/feed/walk/content";
import {
  appendWalkModules,
  nextWalkBatchAction,
  walkModuleImageWarm,
  walkSentinelRootMargin,
  WALK_PAGE_RETRY_MS,
} from "@/lib/feed/walk/paging";
import { splitFirstScreen } from "@/lib/feed/walk/screen";
import type { FeedModule, WalkLane, WalkPage } from "@/lib/feed/walk/types";
import { readFeedSnapshot, saveFeedSnapshot } from "@/lib/feed/scrollSnapshot";
import {
  canWriteFeedSnapshot,
  feedResetRefetches,
  handleFeedSnapshotClick,
  readFeedSnapshotForMount,
  shouldPreserveFeedScroll,
  subscribeFeedReset,
} from "@/lib/feed/scrollRestore";
import { useT } from "@/lib/i18n/useT";
import { supabase } from "@/lib/supabase/client";
import { WalkModuleView } from "./WalkModules";

type Props = {
  userId: string | null;
  lane: WalkLane;
  sort: "latest" | "popular";
};

type WalkSnap = {
  userId: string | null;
  modules: FeedModule[];
  cursor: string | null;
  hasMore: boolean;
};

function snapshotKeyFor(pathname: string, search: string, lane: WalkLane, sort: string): string {
  const query = search.startsWith("?") ? search.slice(1) : search;
  // walk2: a saved walk1 snapshot could already have hasMore false.
  return `walk2:${pathname || "/feed"}${query ? `?${query}` : ""}:${lane}:${sort}`;
}

function readWalkSnap(key: string, userId: string | null): { modules: FeedModule[]; cursor: string | null; hasMore: boolean; scrollY: number } | null {
  const snap = readFeedSnapshotForMount<WalkSnap>(key);
  const state = snap?.state;
  if (!snap || !state || state.userId !== userId || !Array.isArray(state.modules)) return null;
  const modules = keepVisibleModules(state.modules);
  if (modules.length === 0) return null;
  return {
    modules,
    cursor: typeof state.cursor === "string" ? state.cursor : null,
    hasMore: Boolean(state.hasMore) && typeof state.cursor === "string",
    scrollY: snap.scrollY,
  };
}

export function FeedWalk({ userId, lane, sort }: Props) {
  const { t, locale } = useT();
  const pathname = usePathname() || "/feed";
  const searchParams = useSearchParams();
  const search = searchParams?.toString() ?? "";
  const snapshotKey = snapshotKeyFor(pathname, search, lane, sort);
  const bootRef = useRef<ReturnType<typeof readWalkSnap> | null | undefined>(undefined);
  if (bootRef.current === undefined) {
    bootRef.current = readWalkSnap(snapshotKey, userId);
  }
  const boot = bootRef.current;

  const [modules, setModules] = useState<FeedModule[]>(() => boot?.modules ?? []);
  const [loading, setLoading] = useState(() => !boot);
  const [paging, setPaging] = useState(false);
  const [error, setError] = useState(false);
  const [hasMore, setHasMore] = useState(() => Boolean(boot?.hasMore));
  const fetchSeqRef = useRef(0);
  const cursorRef = useRef<string | null>(boot?.cursor ?? null);
  const loadingMoreRef = useRef(false);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const inflightRef = useRef<{ cursor: string; promise: Promise<WalkPage> } | null>(null);
  const laterRef = useRef<FeedModule[]>([]);
  const modulesRef = useRef<FeedModule[]>(boot?.modules ?? []);
  modulesRef.current = modules;
  const awaitPaintRef = useRef(false);
  const retryAfterRef = useRef(0);
  const errorRef = useRef(false);
  const restoreY = useRef<number | null>(boot && boot.scrollY > 0 ? boot.scrollY : null);
  const restoreGen = useRef(0);
  const snapshotKeyRef = useRef(snapshotKey);
  snapshotKeyRef.current = snapshotKey;

  const requestPage = useCallback(
    async (cursor: string | null): Promise<WalkPage> => {
      if (cursor === null) {
        const booted = takeFeedWalkBoot(lane, sort, locale);
        if (booted) {
          try {
            return await booted;
          } catch {
            /* The early request missed this lane. Ask again. */
          }
        }
      }
      const persisted = readPersistedAuth();
      let token = persisted?.accessToken;
      if (!token) {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        token = session?.access_token;
      }
      const response = await fetch("/api/feed/walk", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ cursor, lane, sort, locale }),
      });
      if (!response.ok) throw new Error("walk");
      const json = (await response.json()) as Partial<WalkPage> & { lane?: unknown };
      if (typeof json.lane === "string" && json.lane !== lane) throw new Error("lane");
      return normalizeWalk(json);
    },
    [lane, sort, locale]
  );

  const showFirst = useCallback((page: WalkPage): FeedModule[] => {
    const split = splitFirstScreen(page.modules);
    laterRef.current = split.later;
    return split.visible;
  }, []);

  const markError = useCallback((value: boolean) => {
    errorRef.current = value;
    setError(value);
  }, []);

  const prefetch = useCallback(
    (cursor: string | null) => {
      if (!cursor) {
        inflightRef.current = null;
        return;
      }
      if (inflightRef.current?.cursor === cursor) return;
      const promise = requestPage(cursor);
      inflightRef.current = { cursor, promise };
      promise.catch(() => {
        if (inflightRef.current?.cursor === cursor) inflightRef.current = null;
      });
    },
    [requestPage]
  );

  useEffect(() => {
    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    return () => {
      window.history.scrollRestoration = previous;
    };
  }, []);

  useEffect(() => {
    const y = restoreY.current;
    if (y == null || modules.length === 0) return;
    const gen = restoreGen.current;
    let frames = 0;
    let raf = 0;
    const tick = () => {
      if (gen !== restoreGen.current) return;
      window.scrollTo(0, y);
      frames += 1;
      const landed = Math.abs(window.scrollY - y) <= 2;
      if (landed || frames >= 24) {
        restoreY.current = null;
        return;
      }
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [modules]);

  useEffect(() => {
    const seq = ++fetchSeqRef.current;
    const saved = readWalkSnap(snapshotKey, userId);
    if (saved) {
      laterRef.current = [];
      awaitPaintRef.current = false;
      retryAfterRef.current = 0;
      if (saved.scrollY > 0) restoreY.current = saved.scrollY;
      cursorRef.current = saved.cursor;
      setModules(saved.modules);
      setHasMore(saved.hasMore);
      setLoading(false);
      markError(false);
      prefetch(saved.cursor);
      return;
    }
    restoreY.current = null;
    cursorRef.current = null;
    laterRef.current = [];
    loadingMoreRef.current = false;
    inflightRef.current = null;
    awaitPaintRef.current = false;
    retryAfterRef.current = 0;
    setModules([]);
    setLoading(true);
    setPaging(false);
    markError(false);
    void requestPage(null)
      .then((page) => {
        if (seq !== fetchSeqRef.current) return;
        laterRef.current = [];
        setModules(showFirst(page));
        cursorRef.current = page.nextCursor;
        setHasMore(laterRef.current.length > 0 || (Boolean(page.nextCursor) && page.modules.length > 0));
        setLoading(false);
      })
      .catch(() => {
        if (seq !== fetchSeqRef.current) return;
        laterRef.current = [];
        setModules([]);
        markError(true);
        setHasMore(false);
        setLoading(false);
      });
  }, [requestPage, showFirst, snapshotKey, userId]);

  const loadMore = useCallback(async () => {
    if (loadingMoreRef.current || awaitPaintRef.current) return;
    if (laterRef.current.length > 0) {
      const extra = laterRef.current;
      laterRef.current = [];
      const next = appendWalkModules(modulesRef.current, extra);
      if (next !== modulesRef.current) {
        awaitPaintRef.current = true;
        modulesRef.current = next;
        setModules(next);
      }
      if (!cursorRef.current) setHasMore(false);
      else prefetch(cursorRef.current);
      return;
    }
    const cursor = cursorRef.current;
    if (!cursor) return;
    const inflight = inflightRef.current;
    if (inflight && inflight.cursor !== cursor) return;
    loadingMoreRef.current = true;
    const seq = fetchSeqRef.current;
    const pending = inflight?.cursor === cursor ? inflight.promise : null;
    if (pending) inflightRef.current = null;
    const spinner = window.setTimeout(() => {
      if (seq === fetchSeqRef.current) setPaging(true);
    }, 180);
    try {
      const page = pending ? await pending : await requestPage(cursor);
      if (seq !== fetchSeqRef.current) return;
      setModules((prev) => {
        const appended = appendWalkModules(prev, page.modules);
        modulesRef.current = appended;
        return appended;
      });
      cursorRef.current = page.nextCursor;
      setHasMore(Boolean(page.nextCursor) && page.modules.length > 0);
      retryAfterRef.current = 0;
      markError(false);
      prefetch(page.nextCursor);
    } catch {
      if (seq !== fetchSeqRef.current) return;
      markError(true);
      retryAfterRef.current = Date.now() + WALK_PAGE_RETRY_MS;
    } finally {
      window.clearTimeout(spinner);
      loadingMoreRef.current = false;
      if (seq === fetchSeqRef.current) setPaging(false);
    }
  }, [markError, prefetch, requestPage]);

  useEffect(() => {
    awaitPaintRef.current = false;
    if (!hasMore) return;
    const el = sentinelRef.current;
    if (!el) return;
    const tryLoad = () => {
      const rect = el.getBoundingClientRect();
      const action = nextWalkBatchAction({
        scrollY: window.scrollY,
        sentinelTop: rect.top,
        viewportHeight: window.innerHeight,
        hasDeferred: laterRef.current.length > 0,
        cursor: cursorRef.current,
        inflightCursor: inflightRef.current?.cursor ?? null,
        busy: loadingMoreRef.current,
        holdingForPaint: awaitPaintRef.current,
        now: Date.now(),
        retryAfter: retryAfterRef.current,
      });
      if (action.type === "wait") return;
      void loadMore();
    };
    const obs = new IntersectionObserver(tryLoad, {
      root: null,
      rootMargin: walkSentinelRootMargin(window.innerHeight || 800),
      threshold: 0,
    });
    obs.observe(el);
    window.addEventListener("scroll", tryLoad, { passive: true });
    window.addEventListener("resize", tryLoad);
    return () => {
      obs.disconnect();
      window.removeEventListener("scroll", tryLoad);
      window.removeEventListener("resize", tryLoad);
    };
  }, [hasMore, loadMore, modules.length]);

  const persistStateRef = useRef<WalkSnap>({
    userId,
    modules,
    cursor: cursorRef.current,
    hasMore,
  });
  useEffect(() => {
    persistStateRef.current = {
      userId,
      modules: laterRef.current.length > 0 ? [...modules, ...laterRef.current] : modules,
      cursor: cursorRef.current,
      hasMore,
    };
  });

  useEffect(() => {
    const persist = () => {
      if (!canWriteFeedSnapshot()) return;
      const state = persistStateRef.current;
      if (state.modules.length === 0) return;
      const y = window.scrollY;
      // A restore mount paints at 0 for a frame, and leaving the page
      // also unmounts after the viewport has jumped to 0. Either write
      // would replace the scroll the click just saved.
      if (y === 0 && restoreY.current != null) return;
      const existing = readFeedSnapshot<WalkSnap>(snapshotKeyRef.current);
      if (shouldPreserveFeedScroll(y, existing?.scrollY)) return;
      saveFeedSnapshot(snapshotKeyRef.current, state, y);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") persist();
    };
    const onPageHide = () => persist();
    const onClick = (ev: MouseEvent) => {
      handleFeedSnapshotClick(ev, persist);
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("click", onClick, true);
      persist();
    };
  }, [snapshotKey]);

  useEffect(() => {
    return subscribeFeedReset(() => {
      restoreGen.current += 1;
      restoreY.current = null;
      window.scrollTo(0, 0);
      if (!feedResetRefetches()) return;
      cursorRef.current = null;
      laterRef.current = [];
      loadingMoreRef.current = false;
      inflightRef.current = null;
      awaitPaintRef.current = false;
      retryAfterRef.current = 0;
      const seq = ++fetchSeqRef.current;
      setModules([]);
      setHasMore(false);
      markError(false);
      setLoading(true);
      setPaging(false);
      void requestPage(null)
        .then((page) => {
          if (seq !== fetchSeqRef.current) return;
          setModules(showFirst(page));
          cursorRef.current = page.nextCursor;
          setHasMore(laterRef.current.length > 0 || (Boolean(page.nextCursor) && page.modules.length > 0));
          setLoading(false);
        })
        .catch(() => {
          if (seq !== fetchSeqRef.current) return;
          laterRef.current = [];
          setModules([]);
          markError(true);
          setHasMore(false);
          setLoading(false);
        });
    });
  }, [requestPage, showFirst]);

  if (loading && modules.length === 0) {
    return <FeedGridSkeleton />;
  }

  if (error && modules.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-center">
        <p className="text-sm text-zinc-700">{t("feed.walk.error")}</p>
        <button
          type="button"
          onClick={() => {
            fetchSeqRef.current += 1;
            inflightRef.current = null;
            awaitPaintRef.current = false;
            retryAfterRef.current = 0;
            setLoading(true);
            markError(false);
            const seq = fetchSeqRef.current;
            void requestPage(null)
              .then((page) => {
                if (seq !== fetchSeqRef.current) return;
                setModules(showFirst(page));
                cursorRef.current = page.nextCursor;
                setHasMore(laterRef.current.length > 0 || (Boolean(page.nextCursor) && page.modules.length > 0));
                setLoading(false);
              })
              .catch(() => {
                if (seq !== fetchSeqRef.current) return;
                markError(true);
                setLoading(false);
              });
          }}
          className="rounded-full border border-zinc-300 px-4 py-1.5 text-xs text-zinc-700 hover:bg-zinc-50"
        >
          {t("feed.errorRetry")}
        </button>
      </div>
    );
  }

  if (modules.length === 0) {
    return (
      <EmptyState
        title={t(lane === "following" ? "feed.followingEmptyTitle" : "feed.walk.empty.title")}
        description={t(lane === "following" ? "feed.walk.followEmpty.body" : "feed.walk.empty.body")}
        action={
          lane === "following"
            ? { label: t("feed.followingEmptyCta"), href: "/people" }
            : { label: t("feed.walk.empty.cta"), href: "/feed?tab=artworks" }
        }
      />
    );
  }

  return (
    <div>
      {modules.map((module, index) => (
        <WalkModuleView
          key={module.key}
          module={module}
          userId={userId}
          lane={lane}
          eager={index === 0}
          warm={walkModuleImageWarm(index, modules.length)}
        />
      ))}
      {hasMore && <div ref={sentinelRef} className="h-8" />}
      {paging && <p className="py-4 text-center text-xs text-zinc-400">{t("feed.walk.loading")}</p>}
      {error && modules.length > 0 && (
        <div className="flex flex-col items-center gap-2 py-4">
          <p className="text-center text-xs text-zinc-500">{t("feed.walk.error")}</p>
          {hasMore && (
            <button
              type="button"
              onClick={() => {
                retryAfterRef.current = 0;
                void loadMore();
              }}
              className="rounded-full border border-zinc-300 px-4 py-1.5 text-xs text-zinc-700 hover:bg-zinc-50"
            >
              {t("feed.errorRetry")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function normalizeWalk(json: Partial<WalkPage>): WalkPage {
  return {
    scenario: json.scenario ?? null,
    modules: keepVisibleModules(Array.isArray(json.modules) ? json.modules : []),
    nextCursor: typeof json.nextCursor === "string" ? json.nextCursor : null,
  };
}

function takeFeedWalkBoot(lane: WalkLane, sort: string, locale: string): Promise<WalkPage> | null {
  if (typeof window === "undefined") return null;
  const host = window as Window & { __theoFeedWalk?: { key: string; promise: Promise<Response> } };
  const slot = host.__theoFeedWalk;
  if (!slot || slot.key !== `${lane}:${sort}:${locale}`) return null;
  delete host.__theoFeedWalk;
  return slot.promise.then(async (response) => {
    if (!response.ok) throw new Error("walk");
    const json = (await response.json()) as Partial<WalkPage> & { lane?: unknown };
    if (typeof json.lane === "string" && json.lane !== lane) throw new Error("lane");
    return normalizeWalk(json);
  });
}

