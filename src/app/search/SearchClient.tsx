"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { PageShell } from "@/components/ds/PageShell";
import { SearchArtworkCard } from "@/components/search/SearchArtworkCard";
import { setArtworkBack } from "@/lib/artworkBack";
import { setExhibitionBack } from "@/lib/exhibitionBack";
import { formatIdentityPair, formatUsername } from "@/lib/identity/format";
import type { Locale } from "@/lib/i18n/locale";
import {
  pickLocalizedBio,
  pickLocalizedDisplayName,
  pickLocalizedHostName,
  pickLocalizedTitle,
  pickLocalizedVenueName,
} from "@/lib/i18n/pickLocalized";
import { useT } from "@/lib/i18n/useT";
import { cleanExpandedTerms, mergeSearchBundles } from "@/lib/search/expandQuery";
import { replayPendingListScroll } from "@/lib/list/scrollRestore";
import type { SearchExhibition, SearchNameSlot } from "@/lib/search/findExhibitions";
import { loadPeopleRowExtras, type PeopleRowExtra } from "@/lib/search/peopleRowExtras";
import { formatPeopleMeta, formatSearchShowDates } from "@/lib/search/resultRows";
import { prepareSearch, type SearchBundle } from "@/lib/search/searchBundle";
import { fetchPublicArtworkCardsByIds, getArtworkImageUrl, type ArtworkWithLikes } from "@/lib/supabase/artworks";
import type { PeopleRec } from "@/lib/supabase/peopleRecs";

const PEOPLE_PAGE = 3;
const WORKS_PAGE = 4;
const SHOWS_PAGE = 3;

function fillQuery(template: string, query: string): string {
  return template.replace("{query}", () => query);
}

export function SearchClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { t } = useT();
  const qFromUrl = searchParams.get("q") ?? "";
  const query = qFromUrl.trim();
  const [bundle, setBundle] = useState<SearchBundle | null>(null);
  const [artworks, setArtworks] = useState<ArtworkWithLikes[]>([]);
  const [worksShown, setWorksShown] = useState(WORKS_PAGE);
  const [peopleShown, setPeopleShown] = useState(PEOPLE_PAGE);
  const [showsShown, setShowsShown] = useState(SHOWS_PAGE);
  const [peopleExtras, setPeopleExtras] = useState<Map<string, PeopleRowExtra>>(new Map());
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);

  useLayoutEffect(() => {
    if (loading || !searched) return;
    replayPendingListScroll();
  }, [loading, searched, artworks.length, peopleShown]);

  useEffect(() => {
    setWorksShown(WORKS_PAGE);
    setPeopleShown(PEOPLE_PAGE);
    setShowsShown(SHOWS_PAGE);
    setArtworks([]);
    setBundle(null);
    setPeopleExtras(new Map());
    setSearched(false);
    if (!query) {
      setSuggestion(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void (async () => {
      let primary: SearchBundle;
      try {
        primary = await prepareSearch(query);
      } catch {
        primary = { intent: "work", artworkIds: [], people: [], exhibitions: [], peopleFromNames: false };
      }
      if (cancelled) return;
      setBundle(primary);
      setSuggestion(null);
      setSearched(true);
      setLoading(false);
      const terms = await expandSearchTerms(query);
      if (cancelled || terms.length === 0) return;
      const extras = await Promise.all(
        terms.map((term) =>
          prepareSearch(term).catch(
            () =>
              ({
                intent: "work",
                artworkIds: [],
                people: [],
                exhibitions: [],
                peopleFromNames: false,
              }) satisfies SearchBundle,
          ),
        ),
      );
      if (cancelled) return;
      setBundle(mergeSearchBundles(primary, extras));
    })();
    return () => {
      cancelled = true;
    };
  }, [query]);

  useEffect(() => {
    if (!bundle) return;
    const ids = bundle.artworkIds.slice(0, worksShown);
    if (ids.length === 0) {
      setArtworks([]);
      return;
    }
    let cancelled = false;
    void fetchPublicArtworkCardsByIds(ids).then((rows) => {
      if (!cancelled) setArtworks(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [bundle, worksShown]);

  const artworkTotal = bundle?.artworkIds.length ?? 0;
  const people = (bundle?.people ?? []).slice(0, peopleShown);
  const peopleTotal = bundle?.people.length ?? 0;
  const shows = (bundle?.exhibitions ?? []).slice(0, showsShown);
  const showsTotal = bundle?.exhibitions.length ?? 0;
  const peopleKey = people.map((person) => person.id).join("\n");
  const showEmpty = searched && !loading && artworkTotal === 0 && peopleTotal === 0 && showsTotal === 0;

  useEffect(() => {
    const ids = peopleKey ? peopleKey.split("\n") : [];
    if (ids.length === 0) return;
    let cancelled = false;
    void loadPeopleRowExtras(ids).then((rows) => {
      if (!cancelled) setPeopleExtras(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [peopleKey]);

  function worksBlock() {
    return (
      <section className="mb-12" aria-label={t("search.artworks")} data-search-section="artworks">
        <SectionHead
          title={t("search.artworks")}
          count={artworkTotal}
          hasMore={worksShown < artworkTotal}
          onMore={() => setWorksShown((shown) => shown + WORKS_PAGE)}
        />
        {artworkTotal === 0 ? (
          <p className="text-sm text-zinc-500" data-search-empty>
            {t("search.empty")}
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-x-8 gap-y-10">
            {artworks.map((artwork) => (
              <SearchArtworkCard key={artwork.id} artwork={artwork} />
            ))}
          </div>
        )}
      </section>
    );
  }

  function showsBlock() {
    return (
      <section className="mb-12" aria-label={t("search.exhibitions")} data-search-section="exhibitions">
        <SectionHead
          title={t("search.exhibitions")}
          count={showsTotal}
          hasMore={showsShown < showsTotal}
          onMore={() => setShowsShown((shown) => shown + SHOWS_PAGE)}
        />
        {showsTotal === 0 ? (
          <p className="text-sm text-zinc-500" data-search-empty>
            {t("search.empty")}
          </p>
        ) : (
          <ul className="flex flex-col gap-8">
            {shows.map((show) => (
              <ExhibitionHit key={show.id} show={show} />
            ))}
          </ul>
        )}
      </section>
    );
  }

  function peopleBlock() {
    return (
      <section className="mb-12" aria-label={t("search.people")} data-search-section="people">
        <SectionHead
          title={t("search.people")}
          count={peopleTotal}
          hasMore={peopleShown < peopleTotal}
          onMore={() => setPeopleShown((shown) => shown + PEOPLE_PAGE)}
        />
        {peopleTotal === 0 ? (
          <p className="text-sm text-zinc-500" data-search-empty>
            {t("search.empty")}
          </p>
        ) : (
          <ul className="flex flex-col gap-6">
            {people.map((person) => (
              <PeopleHit key={person.id} person={person} extra={peopleExtras.get(person.id)} />
            ))}
          </ul>
        )}
      </section>
    );
  }

  return (
    <PageShell variant="default" flushTop className="pb-14 pt-8">
      {query ? (
        <h1 data-search-heading className="mb-8 text-base font-medium text-zinc-900">
          {fillQuery(t("search.resultsFor"), query)}
        </h1>
      ) : null}

      {loading ? <p className="text-sm text-zinc-500">{t("common.loading")}</p> : null}

      {!loading && searched ? peopleBlock() : null}
      {!loading && searched ? worksBlock() : null}
      {!loading && searched ? showsBlock() : null}

      {showEmpty && suggestion ? (
        <button
          type="button"
          onClick={() => {
            router.replace(`/search?q=${encodeURIComponent(suggestion)}`);
          }}
          className="rounded-full border border-zinc-900 bg-zinc-900 px-4 py-2 text-sm font-medium text-white"
        >
          {t("people.searchSuggestion").replace("{suggestion}", suggestion)}
        </button>
      ) : null}
    </PageShell>
  );
}

function SectionHead({
  title,
  count,
  hasMore,
  onMore,
}: {
  title: string;
  count: number;
  hasMore: boolean;
  onMore: () => void;
}) {
  const { t } = useT();
  return (
    <div className="mb-4 flex items-baseline justify-between gap-3">
      <h2 className="text-base font-semibold text-zinc-900">
        {title} <span className="font-normal text-zinc-500">({count})</span>
      </h2>
      {hasMore ? (
        <button type="button" onClick={onMore} className="shrink-0 text-xs text-zinc-500 hover:text-zinc-900">
          {t("rail.myConnection.more")} &gt;
        </button>
      ) : null}
    </div>
  );
}

function PeopleHit({ person, extra }: { person: PeopleRec; extra?: PeopleRowExtra }) {
  const { t, locale } = useT();
  const username = (person.username ?? "").replace(/^@+/, "");
  const identity = formatIdentityPair(person, t, locale);
  const handle = formatUsername(person);
  const avatar = person.avatar_url
    ? person.avatar_url.startsWith("http")
      ? person.avatar_url
      : getArtworkImageUrl(person.avatar_url, "avatar")
    : null;
  const worksLabel =
    extra?.worksCount != null
      ? t("myArtists.worksCount").replace("{count}", String(extra.worksCount))
      : "";
  const meta = formatPeopleMeta({
    location: extra?.location ?? null,
    medium: extra?.medium ?? null,
    worksCount: extra?.worksCount ?? null,
    worksLabel,
  });
  const bio = extra ? pickLocalizedBio(extra, locale).trim() : "";
  return (
    <li data-search-person className="flex items-start gap-4">
      <Link
        href={`/u/${username}`}
        data-people-profile=""
        className="flex min-w-0 flex-1 gap-3"
      >
        <span className="h-11 w-11 shrink-0 overflow-hidden rounded-full bg-zinc-100">
          {avatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={avatar} alt="" className="h-full w-full object-cover" />
          ) : (
            <span className="flex h-full w-full items-center justify-center text-sm text-zinc-500">
              {identity.primary.slice(0, 1)}
            </span>
          )}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium text-zinc-900">{identity.primary}</span>
          {handle && handle !== identity.primary ? (
            <span className="block truncate text-xs text-zinc-500">{handle}</span>
          ) : null}
          {meta ? <span className="mt-1 block truncate text-xs text-zinc-500">{meta}</span> : null}
          {bio ? <span className="mt-1 line-clamp-2 block text-sm text-zinc-600">{bio}</span> : null}
        </span>
      </Link>
      {extra && extra.thumbs.length > 0 ? (
        <div data-search-person-thumbs className="ml-auto flex shrink-0 gap-2">
          {extra.thumbs.map((thumb) => (
            <Link
              key={thumb.id}
              href={`/artwork/${thumb.id}`}
              onClick={() => setArtworkBack()}
              className="h-[4.5rem] w-[4.5rem] overflow-hidden bg-zinc-100"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={getArtworkImageUrl(thumb.path, "thumb")} alt="" className="h-full w-full object-cover" />
            </Link>
          ))}
        </div>
      ) : null}
    </li>
  );
}

function creditName(slot: SearchNameSlot | null | undefined, locale: Locale): string {
  if (!slot) return "";
  return pickLocalizedDisplayName(slot, locale).trim();
}

function galleryName(show: SearchExhibition, locale: Locale): string {
  const hostName = pickLocalizedHostName(show, locale).trim();
  const venue = pickLocalizedVenueName(show, locale).trim();
  const host = creditName(show.host, locale);
  return hostName || venue || host || (show.hostLabel ?? "").trim();
}

function ExhibitionHit({ show }: { show: SearchExhibition }) {
  const { t, locale } = useT();
  const title = pickLocalizedTitle(show, locale) || show.title || "";
  const curator = creditName(show.curator, locale);
  const gallery = galleryName(show, locale);
  const dates = formatSearchShowDates(show.start_date, show.end_date);
  const poster = show.posterPath ? getArtworkImageUrl(show.posterPath, "thumb") : null;
  return (
    <li className="flex items-start gap-4">
      <Link
        href={`/e/${show.id}`}
        onClick={() => setExhibitionBack()}
        data-search-poster
        className="relative h-28 w-28 shrink-0 overflow-hidden bg-zinc-100"
      >
        {poster ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={poster} alt="" className="h-full w-full object-cover" />
        ) : null}
        <span className="pointer-events-none absolute bottom-1.5 left-1.5 rounded bg-white/90 px-1 py-0.5 text-[10px] lowercase leading-none text-zinc-600">
          ({t("exhibition.posters")})
        </span>
      </Link>
      <div className="min-w-0 flex-1">
        <Link
          href={`/e/${show.id}`}
          onClick={() => setExhibitionBack()}
          className="block text-sm font-medium text-zinc-900 hover:underline"
        >
          {title}
        </Link>
        {curator ? (
          <p className="mt-2 flex items-center gap-2 text-xs text-zinc-600">
            <span>{t("exhibition.curator")}</span>
            <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-zinc-800">{curator}</span>
          </p>
        ) : null}
        {gallery ? (
          <p className="mt-1.5 flex items-center gap-2 text-xs text-zinc-600">
            <span>{t("shell.role.gallery")}</span>
            <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-zinc-800">{gallery}</span>
          </p>
        ) : null}
        <div className="mt-3 flex items-baseline justify-between gap-3">
          <Link
            href={`/e/${show.id}`}
            onClick={() => setExhibitionBack()}
            className="text-sm text-zinc-800 hover:text-zinc-950"
          >
            {t("feed.walk.viewMore")} &gt;
          </Link>
          {dates ? <span className="shrink-0 text-xs text-zinc-500">{dates}</span> : null}
        </div>
      </div>
    </li>
  );
}

const EXPAND_MS = 4000;

async function expandSearchTerms(query: string): Promise<string[]> {
  const trimmed = query.trim();
  if ([...trimmed].length < 2) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), EXPAND_MS);
  try {
    const response = await fetch("/api/search/expand", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ q: trimmed.slice(0, 200) }),
      signal: controller.signal,
    });
    if (!response.ok) return [];
    const body = (await response.json()) as { terms?: unknown };
    return cleanExpandedTerms(trimmed, body.terms);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}
