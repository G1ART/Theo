import type { FeedModule, WalkExhibition, WalkLane, WalkPerson, WalkPools, WalkViewer, WalkWork } from "./types";

/**
 * One refresh, one seed. Scroll pages copy the seed (and the works pushed
 * back) onto the cursor, so the order is chosen once and then only walked.
 * Scores use signals the walk already loaded. They never replace the catalog.
 */
export const TOP_ARTIST_RUN = 2;
/** Artist run kept across the works a desktop opening can place. */
export const TOP_WORK_SPAN = 36;
export const FEED_TOP_REMEMBER = 12;
export const FEED_TOP_COOKIE = "theo_feed_top";
export const FEED_TOP_MAX_AGE = 60 * 60 * 2;
export const FEED_TOP_LIMIT = 24;

const ID = /^[A-Za-z0-9_-]{1,80}$/;
const SCORE_FOLLOW = 8;
const SCORE_SAVED = 5;
const SCORE_LIKED = 5;
const SCORE_SAME_ARTIST = 2;
const SCORE_CONNECTED = 2;
const SCORE_SHOW = 4;
const SCORE_SHOW_FOLLOW = 3;

/** Works already placed in artist / network cards. Galleries keep their row. */
const PEER_TYPES = new Set(["exhibition_card", "related_network", "artist_card"]);

export type TopRun = { last: string; run: number; left: number };

export function freshFeedSeed(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return (buf[0]! % 0x7ffffffe) + 1;
}

export function readFeedSeed(value: unknown): number {
  const seed = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(seed) || seed <= 0 || seed > 0x7fffffff) return 0;
  return seed;
}

export function readFeedBack(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return normalizeSeenIds(value.filter((item): item is string => typeof item === "string"));
}

export function mixSeed(seed: number, id: string): number {
  let hash = Math.imul(seed >>> 0, 0x9e3779b1) >>> 0;
  for (let i = 0; i < id.length; i += 1) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 0x5bd1e995);
    hash ^= hash >>> 15;
  }
  return hash >>> 0;
}

export function mixWalkPools(
  pools: WalkPools,
  input: { seed: number; back: readonly string[]; lane: WalkLane; viewer: WalkViewer }
): WalkPools {
  const seed = input.seed > 0 ? input.seed : 0;
  const back = normalizeSeenIds(input.back);
  if (seed === 0 && back.length === 0) return pools;
  const boost = input.lane === "personalized" && !!input.viewer.id;
  const scoreOf = boost ? workScore(input.viewer, pools) : () => 0;
  const works = orderWorks(pools.works, seed, back, scoreOf);
  if (seed === 0) return { ...pools, works };
  return {
    ...pools,
    works,
    people: orderPeople(pools.people, seed),
    exhibitions: orderExhibitions(pools.exhibitions, seed, boost, input.viewer),
  };
}

/**
 * Same-kind modules trade places. Work rows stay in the order they were
 * filled, so the artist cap at the top is the order a reader sees.
 */
export function orderPeerModules(modules: readonly FeedModule[], seed: number): FeedModule[] {
  if (!seed || modules.length < 2) return modules.slice();
  const groups = new Map<string, FeedModule[]>();
  for (const mod of modules) {
    if (!PEER_TYPES.has(mod.type)) continue;
    const list = groups.get(mod.type);
    if (list) list.push(mod);
    else groups.set(mod.type, [mod]);
  }
  let movable = false;
  for (const list of groups.values()) {
    if (list.length >= 2) movable = true;
  }
  if (!movable) return modules.slice();
  for (const [type, list] of groups) {
    groups.set(
      type,
      list
        .map((mod, index) => ({ mod, index, hash: mixSeed(seed, `${type}:${mod.key}`) }))
        .sort((a, b) => a.hash - b.hash || a.index - b.index)
        .map((row) => row.mod)
    );
  }
  const at = new Map<string, number>();
  return modules.map((mod) => {
    const list = groups.get(mod.type);
    if (!list) return mod;
    const index = at.get(mod.type) ?? 0;
    at.set(mod.type, index + 1);
    return list[index] ?? mod;
  });
}

export function topWorkIds(modules: readonly FeedModule[], limit = FEED_TOP_REMEMBER): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const mod of modules) {
    if (!("works" in mod) || !Array.isArray(mod.works)) continue;
    for (const work of mod.works) {
      if (!work?.id || seen.has(work.id)) continue;
      seen.add(work.id);
      ids.push(work.id);
      if (ids.length >= limit) return ids;
    }
  }
  return ids;
}

export function serializeFeedTop(ids: readonly string[]): string {
  return normalizeSeenIds(ids).join(",");
}

export function parseFeedTopCookie(header: string | null | undefined): string[] {
  if (!header) return [];
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    if (trimmed.slice(0, eq) !== FEED_TOP_COOKIE) continue;
    let value = trimmed.slice(eq + 1);
    if (value.length > 4000) return [];
    try {
      value = decodeURIComponent(value);
    } catch {
      return [];
    }
    return normalizeSeenIds(value.split(","));
  }
  return [];
}

export function normalizeSeenIds(ids: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (!ID.test(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= FEED_TOP_LIMIT) break;
  }
  return out;
}

function workScore(viewer: WalkViewer, pools: WalkPools): (work: WalkWork) => number {
  const following = new Set(viewer.followingIds);
  const liked = new Set(viewer.likedArtworkIds);
  const saved = new Set(viewer.savedArtworkIds);
  const likedArtists = new Set<string>();
  const savedArtists = new Set<string>();
  for (const work of pools.works) {
    if (liked.has(work.id)) likedArtists.add(work.artistId);
    if (saved.has(work.id)) savedArtists.add(work.artistId);
  }
  const connected = connectedArtists(viewer, pools);
  return (work) => {
    let score = 0;
    if (following.has(work.artistId)) score += SCORE_FOLLOW;
    if (saved.has(work.id)) score += SCORE_SAVED;
    else if (savedArtists.has(work.artistId)) score += SCORE_SAME_ARTIST;
    if (liked.has(work.id)) score += SCORE_LIKED;
    else if (likedArtists.has(work.artistId)) score += SCORE_SAME_ARTIST;
    if (connected.has(work.artistId)) score += SCORE_CONNECTED;
    return score;
  };
}

function connectedArtists(viewer: WalkViewer, pools: WalkPools): Set<string> {
  const ids = new Set<string>();
  if (!viewer.id) return ids;
  const mine = new Set(viewer.exhibitionIds);
  for (const exhibition of pools.exhibitions) {
    if (!mine.has(exhibition.id)) continue;
    for (const id of exhibition.participantIds) {
      if (id && id !== viewer.id) ids.add(id);
    }
  }
  const following = new Set(viewer.followingIds);
  for (const edge of pools.follows) {
    if (!following.has(edge.followerId) || !edge.followingId || edge.followingId === viewer.id) continue;
    ids.add(edge.followingId);
  }
  return ids;
}

function orderWorks(
  works: readonly WalkWork[],
  seed: number,
  back: readonly string[],
  scoreOf: (work: WalkWork) => number
): WalkWork[] {
  const behind = new Set(back);
  const ranked = works
    .map((work, index) => ({
      work,
      index,
      behind: behind.has(work.id) ? 1 : 0,
      score: scoreOf(work),
      hash: seed ? mixSeed(seed, work.id) : 0,
    }))
    .sort((a, b) => a.behind - b.behind || b.score - a.score || a.hash - b.hash || a.index - b.index)
    .map((row) => row.work);
  return spreadArtists(ranked, TOP_ARTIST_RUN, TOP_WORK_SPAN);
}

function spreadArtists(works: WalkWork[], cap: number, span: number): WalkWork[] {
  if (works.length < 2 || span < 1 || cap < 1) return works;
  const pending = works.slice();
  const out: WalkWork[] = [];
  let last = "";
  let run = 0;
  while (pending.length > 0 && out.length < span) {
    let pick = 0;
    if (run >= cap) {
      const other = pending.findIndex((work) => work.artistId !== last);
      if (other >= 0) pick = other;
    }
    const next = pending.splice(pick, 1)[0];
    if (!next) break;
    out.push(next);
    if (next.artistId === last) run += 1;
    else {
      last = next.artistId;
      run = 1;
    }
  }
  return out.concat(pending);
}

function orderPeople(people: readonly WalkPerson[], seed: number): WalkPerson[] {
  return people
    .map((person, index) => ({ person, index, hash: mixSeed(seed, person.id) }))
    .sort((a, b) => a.hash - b.hash || a.index - b.index)
    .map((row) => row.person);
}

function orderIds(ids: readonly string[], seed: number): string[] {
  if (ids.length < 2) return ids.slice();
  return ids
    .map((id, index) => ({ id, index, hash: mixSeed(seed, id) }))
    .sort((a, b) => a.hash - b.hash || a.index - b.index)
    .map((row) => row.id);
}

function orderExhibitions(
  exhibitions: readonly WalkExhibition[],
  seed: number,
  boost: boolean,
  viewer: WalkViewer
): WalkExhibition[] {
  const following = new Set(viewer.followingIds);
  const mine = new Set(viewer.exhibitionIds);
  return exhibitions
    .map((exhibition, index) => {
      let score = 0;
      if (boost) {
        if (mine.has(exhibition.id)) score += SCORE_SHOW;
        if (exhibition.participantIds.some((id) => following.has(id))) score += SCORE_SHOW_FOLLOW;
      }
      return { exhibition, index, score, hash: mixSeed(seed, exhibition.id) };
    })
    .sort((a, b) => b.score - a.score || a.hash - b.hash || a.index - b.index)
    .map((row) => ({
      ...row.exhibition,
      participantIds: orderIds(row.exhibition.participantIds, seed),
      workIds: orderIds(row.exhibition.workIds, seed),
    }));
}
