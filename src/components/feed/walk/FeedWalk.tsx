"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { EmptyState, FeedGridSkeleton } from "@/components/ds";
import { feedWalkBootKey, feedWalkClientDesktop, readPersistedAuth } from "@/lib/feed/walk/boot";
import { keepVisibleModules } from "@/lib/feed/walk/content";
import {
  appendWalkModules,
  modulesMountedFromPage,
  nextWalkBatchAction,
  pagesStillBelowFold,
  startsNewWalkRequest,
  walkCursorToRequest,
  walkFollowupCursor,
  walkIsDesktop,
  walkModuleImageWarm,
  walkPagesAhead,
  walkSentinelRootMargin,
  WALK_DESKTOP_INITIAL_MODULES,
  WALK_PAGE_RETRY_MS,
} from "@/lib/feed/walk/paging";
import { modulesForFirstPaint, openingContinuation } from "@/lib/feed/walk/screen";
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
  // walk3: a walk2 snapshot still ended on a 3-module chapter.
  return `walk3:${pathname || "/feed"}${query ? `?${query}` : ""}:${lane}:${sort}`;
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
  const [viewportWidth, setViewportWidth] = useState(0);
  const [loading, setLoading] = useState(() => !boot);
  const [error, setError] = useState(false);
  const [hasMore, setHasMore] = useState(() => Boolean(boot?.hasMore));
  const fetchSeqRef = useRef(0);
  const cursorRef = useRef<string | null>(boot?.cursor ?? null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const inflightRef = useRef<{ cursor: string; promise: Promise<WalkPage> } | null>(null);
  const readyRef = useRef<Map<string, WalkPage>>(new Map());
  const prefetchRef = useRef<(cursor: string | null) => void>(() => {});
  const attachRef = useRef<() => void>(() => {});
  const retryTimerRef = useRef(0);
  const laterRef = useRef<FeedModule[]>([]);
  const pageStartsRef = useRef<number[]>([]);
  const markerRefs = useRef<Map<number, HTMLDivElement | null>>(new Map());
  const belowFoldRef = useRef(0);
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
      const desktop = feedWalkClientDesktop();
      const response = await fetch(desktop ? "/api/feed/walk?desktop=1" : "/api/feed/walk", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          cursor,
          lane,
          sort,
          locale,
          desktop,
          width: typeof window !== "undefined" ? window.innerWidth : 0,
        }),
      });
      if (!response.ok) throw new Error("walk");
      const json = (await response.json()) as Partial<WalkPage> & { lane?: unknown };
      if (typeof json.lane === "string" && json.lane !== lane) throw new Error("lane");
      return normalizeWalk(json);
    },
    [lane, sort, locale]
  );

  const showFirst = useCallback((page: WalkPage): FeedModule[] => {
    const split = modulesForFirstPaint(page.modules, feedWalkClientDesktop());
    laterRef.current = split.later;
    return split.visible;
  }, []);

  const markError = useCallback((value: boolean) => {
    errorRef.current = value;
    setError(value);
  }, []);

  function countReadyChain(): number {
    let count = 0;
    let cursor = cursorRef.current;
    const seen = new Set<string>();
    while (cursor && readyRef.current.has(cursor) && !seen.has(cursor) && count < 8) {
      seen.add(cursor);
      count += 1;
      const next = readyRef.current.get(cursor)?.nextCursor ?? null;
      cursor = next && next !== cursor ? next : null;
    }
    return count;
  }

  function readyChainModuleCount(): number {
    let count = 0;
    let cursor = cursorRef.current;
    const seen = new Set<string>();
    while (cursor && readyRef.current.has(cursor) && !seen.has(cursor) && seen.size < 24) {
      seen.add(cursor);
      count += readyRef.current.get(cursor)?.modules.length ?? 0;
      const next = readyRef.current.get(cursor)?.nextCursor ?? null;
      cursor = next && next !== cursor ? next : null;
    }
    return count;
  }

  function countModulesBelow(viewportHeight: number): number {
    const nodes = document.querySelectorAll("[data-feed-module]");
    let below = 0;
    for (const node of nodes) {
      if (node.getBoundingClientRect().top >= viewportHeight) below += 1;
    }
    return below;
  }

  function cursorAfterReadyChain(): string | null {
    let cursor = cursorRef.current;
    const seen = new Set<string>();
    while (cursor && !seen.has(cursor)) {
      seen.add(cursor);
      if (inflightRef.current?.cursor === cursor) return null;
      if (!readyRef.current.has(cursor)) return cursor;
      const next = readyRef.current.get(cursor)?.nextCursor ?? null;
      if (!next || next === cursor) return null;
      cursor = next;
    }
    return null;
  }

  function measureFeedGap(viewportHeight: number): number {
    const el = sentinelRef.current;
    if (el) return el.getBoundingClientRect().top - viewportHeight;
    return document.documentElement.scrollHeight - window.scrollY - viewportHeight;
  }

  const prefetch = useCallback(
    (cursor: string | null) => {
      const readyCursor = cursor && readyRef.current.has(cursor) ? cursor : null;
      const request = walkCursorToRequest(cursor, inflightRef.current?.cursor ?? null, readyCursor);
      if (!request) return;
      const seq = fetchSeqRef.current;
      const promise = requestPage(request);
      inflightRef.current = { cursor: request, promise };
      const settle = () => {
        if (inflightRef.current?.promise === promise) inflightRef.current = null;
      };
      promise.then(
        (page) => {
          if (seq !== fetchSeqRef.current) return;
          settle();
          readyRef.current.set(request, page);
          const nextCursor = page.nextCursor === request ? null : page.nextCursor;
          // The opening frame stays the first screen. Desktop keeps asking
          // until the module cards in hand cover the screen plus the buffer
          // below it. A phone still stops at two pages.
          if (awaitPaintRef.current) {
            const width = window.innerWidth || 0;
            if (walkIsDesktop(width)) {
              const follow = cursorAfterReadyChain();
              const known =
                modulesRef.current.length + laterRef.current.length + readyChainModuleCount();
              if (follow && known < WALK_DESKTOP_INITIAL_MODULES) prefetchRef.current(follow);
              return;
            }
            const mount = cursorRef.current;
            const ready = mount && readyRef.current.has(mount) ? 1 : 0;
            const follow = walkFollowupCursor({
              requestedCursor: request,
              nextCursor,
              mountCursor: mount,
              inflightCursor: inflightRef.current?.cursor ?? null,
              readyCursor: nextCursor && readyRef.current.has(nextCursor) ? nextCursor : null,
              pagesAhead: walkPagesAhead(belowFoldRef.current, ready, inflightRef.current ? 1 : 0),
            });
            if (follow) prefetchRef.current(follow);
            return;
          }
          attachRef.current();
        },
        () => {
          if (seq !== fetchSeqRef.current) return;
          settle();
          retryAfterRef.current = Date.now() + WALK_PAGE_RETRY_MS;
          const el = sentinelRef.current;
          const height = window.innerHeight || 800;
          if (
            request === cursorRef.current &&
            modulesRef.current.length > 0 &&
            el &&
            el.getBoundingClientRect().top <= height
          ) {
            markError(true);
          }
          window.clearTimeout(retryTimerRef.current);
          retryTimerRef.current = window.setTimeout(() => {
            if (seq !== fetchSeqRef.current) return;
            const mount = cursorRef.current;
            const buffered = mount ? readyRef.current.get(mount) : undefined;
            const stillNeeded =
              request === mount || buffered?.nextCursor === request || cursorAfterReadyChain() === request;
            if (stillNeeded) prefetchRef.current(request);
          }, WALK_PAGE_RETRY_MS);
        }
      );
    },
    [markError, requestPage]
  );

  useEffect(() => {
    const apply = () => setViewportWidth(window.innerWidth);
    apply();
    window.addEventListener("resize", apply);
    return () => window.removeEventListener("resize", apply);
  }, []);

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

  prefetchRef.current = prefetch;

  useEffect(() => {
    const seq = ++fetchSeqRef.current;
    window.clearTimeout(retryTimerRef.current);
    readyRef.current.clear();
    inflightRef.current = null;
    pageStartsRef.current = [];
    markerRefs.current.clear();
    belowFoldRef.current = 0;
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
      prefetchRef.current(saved.cursor);
      return () => {
        fetchSeqRef.current += 1;
        window.clearTimeout(retryTimerRef.current);
      };
    }
    restoreY.current = null;
    cursorRef.current = null;
    laterRef.current = [];
    awaitPaintRef.current = false;
    retryAfterRef.current = 0;
    setModules([]);
    setLoading(true);
    markError(false);
    void requestPage(null)
      .then((page) => {
        if (seq !== fetchSeqRef.current) return;
        awaitPaintRef.current = true;
        setModules(showFirst(page));
        cursorRef.current = page.nextCursor;
        setHasMore(laterRef.current.length > 0 || (Boolean(page.nextCursor) && page.modules.length > 0));
        setLoading(false);
        prefetchRef.current(page.nextCursor);
      })
      .catch(() => {
        if (seq !== fetchSeqRef.current) return;
        laterRef.current = [];
        setModules([]);
        markError(true);
        setHasMore(false);
        setLoading(false);
      });
    return () => {
      fetchSeqRef.current += 1;
      window.clearTimeout(retryTimerRef.current);
    };
  }, [requestPage, showFirst, snapshotKey, userId]);

  const attachNear = useCallback(() => {
    if (awaitPaintRef.current) return;
    let current = modulesRef.current;
    let changed = false;
    const mountedCursors = new Set<string>();
    const readyCount = () => {
      const cursor = cursorRef.current;
      if (!cursor || !readyRef.current.has(cursor)) return 0;
      let count = 1;
      const page = readyRef.current.get(cursor);
      const follow = page && page.nextCursor && page.nextCursor !== cursor ? page.nextCursor : null;
      if (follow && readyRef.current.has(follow)) count += 1;
      return count;
    };
    const width = window.innerWidth || 0;
    const height = window.innerHeight || 800;
    const desktop = walkIsDesktop(width);
    const gap = measureFeedGap(height);
    const measuredBelow = countModulesBelow(height);
    let appendedNow = 0;
    for (let step = 0; step < 8; step += 1) {
      const cursor = cursorRef.current;
      const inflightCount = inflightRef.current ? 1 : 0;
      const action = nextWalkBatchAction({
        hasDeferred: laterRef.current.length > 0,
        cursor,
        inflightCursor: inflightRef.current?.cursor ?? null,
        inflightCount,
        readyCursor: cursor && readyRef.current.has(cursor) ? cursor : null,
        busy: false,
        holdingForPaint: false,
        now: Date.now(),
        retryAfter: retryAfterRef.current,
        pagesAhead: desktop
          ? belowFoldRef.current + countReadyChain() + inflightCount
          : walkPagesAhead(belowFoldRef.current, readyCount(), inflightCount),
        width,
        viewportHeight: height,
        remainingBelowPx: gap,
        modulesBelow: measuredBelow + appendedNow,
        fetchCursor: desktop ? cursorAfterReadyChain() : undefined,
      });
      if (action.type === "wait") break;
      if (action.type === "append-deferred") {
        const extra = openingContinuation(laterRef.current);
        laterRef.current = [];
        const next = appendWalkModules(current, extra);
        if (next !== current) {
          appendedNow += next.length - current.length;
          current = next;
          changed = true;
        }
        if (!cursorRef.current) setHasMore(false);
        continue;
      }
      if (action.type === "append-ready") {
        if (!cursor || mountedCursors.has(cursor)) break;
        mountedCursors.add(cursor);
        const page = readyRef.current.get(cursor);
        if (!page) break;
        readyRef.current.delete(cursor);
        const nextCursor = page.nextCursor === cursor ? null : page.nextCursor;
        const start = current.length;
        const appended = appendWalkModules(current, modulesMountedFromPage(page.modules));
        cursorRef.current = nextCursor;
        setHasMore(Boolean(nextCursor) && page.modules.length > 0);
        retryAfterRef.current = 0;
        if (errorRef.current) markError(false);
        if (appended !== current) {
          if (appended.length > start) {
            appendedNow += appended.length - start;
            pageStartsRef.current.push(start);
            belowFoldRef.current += 1;
          }
          current = appended;
          changed = true;
        }
        if (!nextCursor || page.modules.length === 0) break;
        continue;
      }
      if (action.type === "fetch" && startsNewWalkRequest(action)) prefetchRef.current(action.cursor);
      break;
    }
    if (changed) {
      modulesRef.current = current;
      setModules(current);
    }
  }, [markError]);

  attachRef.current = attachNear;

  useEffect(() => {
    const opening = awaitPaintRef.current;
    awaitPaintRef.current = false;
    if (!hasMore && laterRef.current.length === 0) return;
    let frame = 0;
    let cancelled = false;
    const run = () => {
      if (cancelled) return;
      const starts = pageStartsRef.current;
      if (starts.length > 0) {
        belowFoldRef.current = pagesStillBelowFold({
          markerTops: starts.map((index) => {
            const el = markerRefs.current.get(index);
            return el ? el.getBoundingClientRect().top : null;
          }),
          viewportHeight: window.innerHeight || 800,
        });
      }
      attachRef.current();
    };
    // The first screen has already painted. Join the rest of that
    // response before the next paint, without waiting for a scroll.
    if (opening) run();
    const schedule = () => {
      if (cancelled || frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        run();
      });
    };
    const el = sentinelRef.current;
    let margin = walkSentinelRootMargin(window.innerHeight || 800, window.innerWidth || 0);
    let obs = el
      ? new IntersectionObserver(schedule, {
          root: null,
          rootMargin: margin,
          threshold: 0,
        })
      : null;
    if (el && obs) obs.observe(el);
    const watchResize = () => {
      const next = walkSentinelRootMargin(window.innerHeight || 800, window.innerWidth || 0);
      if (next !== margin && el) {
        margin = next;
        obs?.disconnect();
        obs = new IntersectionObserver(schedule, {
          root: null,
          rootMargin: margin,
          threshold: 0,
        });
        obs.observe(el);
      }
      schedule();
    };
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", watchResize);
    if (!opening) schedule();
    return () => {
      cancelled = true;
      obs?.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", watchResize);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [hasMore, modules.length]);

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
      readyRef.current.clear();
      inflightRef.current = null;
      pageStartsRef.current = [];
      markerRefs.current.clear();
      belowFoldRef.current = 0;
      awaitPaintRef.current = false;
      retryAfterRef.current = 0;
      window.clearTimeout(retryTimerRef.current);
      const seq = ++fetchSeqRef.current;
      setModules([]);
      setHasMore(false);
      markError(false);
      setLoading(true);
      void requestPage(null)
        .then((page) => {
          if (seq !== fetchSeqRef.current) return;
          awaitPaintRef.current = true;
          setModules(showFirst(page));
          cursorRef.current = page.nextCursor;
          setHasMore(laterRef.current.length > 0 || (Boolean(page.nextCursor) && page.modules.length > 0));
          setLoading(false);
          prefetchRef.current(page.nextCursor);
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
            readyRef.current.clear();
            inflightRef.current = null;
            pageStartsRef.current = [];
            markerRefs.current.clear();
            belowFoldRef.current = 0;
            laterRef.current = [];
            awaitPaintRef.current = false;
            retryAfterRef.current = 0;
            window.clearTimeout(retryTimerRef.current);
            setLoading(true);
            markError(false);
            const seq = fetchSeqRef.current;
            void requestPage(null)
              .then((page) => {
                if (seq !== fetchSeqRef.current) return;
                awaitPaintRef.current = true;
                setModules(showFirst(page));
                cursorRef.current = page.nextCursor;
                setHasMore(laterRef.current.length > 0 || (Boolean(page.nextCursor) && page.modules.length > 0));
                setLoading(false);
                prefetchRef.current(page.nextCursor);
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
        <Fragment key={module.key}>
          {pageStartsRef.current.includes(index) ? (
            <div
              ref={(node) => {
                if (node) markerRefs.current.set(index, node);
                else markerRefs.current.delete(index);
              }}
              className="h-0 overflow-hidden"
              aria-hidden
            />
          ) : null}
          <WalkModuleView
            module={module}
            userId={userId}
            lane={lane}
            eager={index === 0}
            warm={walkModuleImageWarm(index, modules.length, viewportWidth)}
          />
        </Fragment>
      ))}
      {hasMore && <div ref={sentinelRef} className="h-8" />}
      {error && modules.length > 0 && (
        <div className="flex flex-col items-center gap-2 py-4">
          <p className="text-center text-xs text-zinc-500">{t("feed.walk.error")}</p>
          {hasMore && (
            <button
              type="button"
              onClick={() => {
                retryAfterRef.current = 0;
                prefetchRef.current(cursorRef.current);
                attachRef.current();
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
  if (!slot || slot.key !== feedWalkBootKey(lane, sort, locale, feedWalkClientDesktop())) return null;
  delete host.__theoFeedWalk;
  return slot.promise.then(async (response) => {
    if (!response.ok) throw new Error("walk");
    const json = (await response.json()) as Partial<WalkPage> & { lane?: unknown };
    if (typeof json.lane === "string" && json.lane !== lane) throw new Error("lane");
    return normalizeWalk(json);
  });
}

