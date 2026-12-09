import assert from "node:assert/strict";
import {
  assembleWalk,
  DESKTOP_WALK_FIRST_MODULES,
  DESKTOP_WALK_NEXT_MODULES,
  PERSONALIZED_SCENARIOS,
} from "../src/lib/feed/walk/assemble";
import { decodeCursor } from "../src/lib/feed/walk/cursor";
import {
  FEED_TOP_COOKIE,
  parseFeedTopCookie,
  serializeFeedTop,
  TOP_ARTIST_RUN,
  topWorkIds,
} from "../src/lib/feed/walk/mix";
import type { FeedModule, WalkExhibition, WalkPerson, WalkPools, WalkViewer, WalkWork } from "../src/lib/feed/walk/types";

function person(id: string, name = id): WalkPerson {
  return {
    id,
    name,
    username: id.toLowerCase(),
    avatarUrl: null,
    oneLine: null,
    school: null,
    city: null,
    role: "artist",
    mediums: [],
    mutualNames: null,
    viewerFollows: false,
  };
}

function work(id: string, artistId: string): WalkWork {
  return {
    id,
    title: id,
    year: "2024",
    medium: "Oil",
    artistId,
    imagePath: null,
    exhibitionIds: [],
    size: null,
    sizeUnit: null,
  };
}

function exhibition(id: string, participantIds: string[]): WalkExhibition {
  return {
    id,
    title: `Hall ${id}`,
    startDate: "2024-03-01",
    endDate: "2024-04-01",
    curatorId: participantIds[0] ?? "P0",
    hostProfileId: null,
    hostName: null,
    coverPath: null,
    participantIds,
    workIds: [],
    city: null,
    status: "live",
  };
}

function anon(): WalkViewer {
  return {
    id: null,
    school: null,
    city: null,
    medium: null,
    role: null,
    exhibitionIds: [],
    artworkIds: [],
    followingIds: [],
    savedArtworkIds: [],
    inquiredArtworkIds: [],
    likedArtworkIds: [],
  };
}

function signed(partial: Partial<WalkViewer> = {}): WalkViewer {
  return {
    id: "V",
    school: null,
    city: null,
    medium: null,
    role: "artist",
    exhibitionIds: [],
    artworkIds: [],
    followingIds: [],
    savedArtworkIds: [],
    inquiredArtworkIds: [],
    likedArtworkIds: [],
    ...partial,
  };
}

function catalog(artists: string[], perArtist: number): WalkPools {
  const people = artists.map((id) => person(id));
  const works: WalkWork[] = [];
  for (const artistId of artists) {
    for (let n = 0; n < perArtist; n += 1) works.push(work(`${artistId}${n}`, artistId));
  }
  return { people, works, exhibitions: [], engagements: [], follows: [] };
}

function workIds(page: { modules: readonly FeedModule[] }): string[] {
  const ids: string[] = [];
  for (const mod of page.modules) {
    if (!("works" in mod) || !Array.isArray(mod.works)) continue;
    for (const row of mod.works) ids.push(row.id);
  }
  return ids;
}

function maxRun(ids: readonly string[], artistOf: (id: string) => string): number {
  let max = 0;
  let run = 0;
  let last = "";
  for (const id of ids) {
    const artist = artistOf(id);
    if (artist === last) run += 1;
    else {
      last = artist;
      run = 1;
    }
    if (run > max) max = run;
  }
  return max;
}

function testSameSeedStaysPutAndAnotherSeedChangesTheTop() {
  const pools = catalog(["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"], 12);
  const first = assembleWalk({ lane: "public", viewer: anon(), pools, cursor: null, seed: 11, desktop: true });
  const again = assembleWalk({ lane: "public", viewer: anon(), pools, cursor: null, seed: 11, desktop: true });
  assert.deepEqual(workIds(first), workIds(again));
  assert.deepEqual(
    first.modules.map((mod) => mod.key),
    again.modules.map((mod) => mod.key)
  );
  const other = assembleWalk({ lane: "public", viewer: anon(), pools, cursor: null, seed: 29, desktop: true });
  assert.notDeepEqual(workIds(first).slice(0, 6), workIds(other).slice(0, 6));
  assert.ok(first.modules.length >= DESKTOP_WALK_FIRST_MODULES);
  assert.notEqual(first.modules.length, 3);
}

function testScrollKeepsTheSeedOrder() {
  const pools = catalog(["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"], 12);
  const first = assembleWalk({ lane: "public", viewer: anon(), pools, cursor: null, seed: 11, back: ["A0"], desktop: true });
  const cursor = decodeCursor(first.nextCursor);
  assert.ok(cursor);
  assert.equal(cursor.seed, 11);
  assert.deepEqual(cursor.back, ["A0"]);
  const second = assembleWalk({ lane: "public", viewer: anon(), pools, cursor, desktop: true });
  const secondAgain = assembleWalk({
    lane: "public",
    viewer: anon(),
    pools,
    cursor,
    seed: 11,
    back: ["A0"],
    desktop: true,
  });
  assert.deepEqual(workIds(second), workIds(secondAgain));
  assert.deepEqual(
    second.modules.map((mod) => mod.key),
    secondAgain.modules.map((mod) => mod.key)
  );
  assert.ok(second.modules.length >= DESKTOP_WALK_NEXT_MODULES);
  assert.notEqual(second.modules.length, 3);
  const seen = new Set(workIds(first));
  for (const id of workIds(second)) assert.equal(seen.has(id), false, id);
  const reshuffle = assembleWalk({ lane: "public", viewer: anon(), pools, cursor: null, seed: 11, back: ["A0"], desktop: true });
  assert.deepEqual(workIds(reshuffle), workIds(first));
}

function testFollowBoostFillsWithPublicWorks() {
  const artists = ["Fav", "A", "B", "C", "D", "E", "F"];
  const pools = catalog(artists, 2);
  const viewer = signed({ followingIds: ["Fav"] });
  let seed = 1;
  let plainIds: string[] = [];
  for (; seed < 30; seed += 1) {
    plainIds = workIds(
      assembleWalk({ lane: "public", viewer: anon(), pools, cursor: null, seed, desktop: false })
    );
    if (plainIds[0] !== "Fav0" && plainIds[0] !== "Fav1") break;
  }
  assert.ok(seed < 30);
  const boosted = assembleWalk({
    lane: "personalized",
    viewer,
    pools,
    cursor: null,
    seed,
    desktop: false,
  });
  const ids = workIds(boosted);
  assert.ok(ids[0] === "Fav0" || ids[0] === "Fav1");
  assert.ok(ids.some((id) => !id.startsWith("Fav")));
  assert.equal(boosted.scenario, "public");

  const empty = assembleWalk({
    lane: "personalized",
    viewer: signed(),
    pools,
    cursor: null,
    seed,
    desktop: false,
  });
  const filled = workIds(empty);
  assert.ok(filled.length >= 6);
  assert.ok(filled.every((id) => pools.works.some((row) => row.id === id)));
  assert.notEqual(filled[0], ids[0]);
}

function testSignalsAndPreviousTopMoveTheOpening() {
  const pools = catalog(["A", "B", "C", "D", "E", "F"], 2);
  pools.people.push(person("V", "Viewer"), person("Pal", "Pal"));
  pools.works.push(work("Liked", "B"), work("Saved", "C"), work("Linked", "D"));
  pools.exhibitions.push(exhibition("Room", ["V", "D"]));
  pools.follows.push({ followerId: "Pal", followingId: "E" });
  const liked = assembleWalk({
    lane: "personalized",
    viewer: signed({ likedArtworkIds: ["Liked"] }),
    pools,
    cursor: null,
    seed: 3,
    desktop: false,
  });
  assert.equal(workIds(liked)[0], "Liked");

  const saved = assembleWalk({
    lane: "personalized",
    viewer: signed({ savedArtworkIds: ["Saved"] }),
    pools,
    cursor: null,
    seed: 3,
    desktop: false,
  });
  assert.equal(workIds(saved)[0], "Saved");

  const connected = assembleWalk({
    lane: "personalized",
    viewer: signed({ exhibitionIds: ["Room"] }),
    pools,
    cursor: null,
    seed: 8,
    desktop: false,
  });
  const connectedIds = workIds(connected);
  assert.equal(connectedIds[0]?.startsWith("D") || connectedIds[0] === "Linked", true);
  assert.ok(connectedIds.some((id) => id !== "Linked" && !id.startsWith("D")));

  const friend = assembleWalk({
    lane: "personalized",
    viewer: signed({ followingIds: ["Pal"] }),
    pools,
    cursor: null,
    seed: 8,
    desktop: false,
  });
  assert.ok(workIds(friend).slice(0, 3).some((id) => id.startsWith("E")));

  const opening = assembleWalk({ lane: "public", viewer: anon(), pools, cursor: null, seed: 4, desktop: false });
  const top = topWorkIds(opening.modules);
  assert.ok(top.length > 0);
  const next = assembleWalk({
    lane: "public",
    viewer: anon(),
    pools,
    cursor: null,
    seed: 6,
    back: top,
    desktop: false,
  });
  assert.equal(top.includes(workIds(next)[0]), false);
}

function testArtistRunCapAndDesktopChapterSize() {
  const pools = catalog(["A", "B", "C"], 9);
  const page = assembleWalk({ lane: "public", viewer: anon(), pools, cursor: null, seed: 8, desktop: false });
  const ids = workIds(page);
  assert.ok(ids.length >= 12);
  assert.ok(maxRun(ids.slice(0, 12), (id) => id[0] ?? "") <= TOP_ARTIST_RUN);

  const shows = Array.from({ length: 16 }, (_, n) => exhibition(`Show${n}`, [`P${n}`]));
  const people = [person("Maker"), ...shows.map((row) => person(row.participantIds[0] ?? "P"))];
  const works = Array.from({ length: 60 }, (_, n) => work(`W${n}`, n % 3 === 0 ? "Maker" : `P${n % 16}`));
  for (let n = 0; n < 16; n += 1) {
    if (!people.some((row) => row.id === `P${n}`)) people.push(person(`P${n}`));
  }
  const wide: WalkPools = { people, works, exhibitions: shows, engagements: [], follows: [] };
  const first = assembleWalk({ lane: "public", viewer: anon(), pools: wide, cursor: null, seed: 13, desktop: true });
  assert.ok(first.modules.length >= DESKTOP_WALK_FIRST_MODULES);
  assert.ok(first.modules.length <= DESKTOP_WALK_FIRST_MODULES + 5);
  assert.notEqual(first.modules.length, 3);
  const second = assembleWalk({
    lane: "public",
    viewer: anon(),
    pools: wide,
    cursor: decodeCursor(first.nextCursor),
    desktop: true,
  });
  assert.ok(second.modules.length >= DESKTOP_WALK_NEXT_MODULES);
  assert.notEqual(second.modules.length, 3);
}

function testForYouStartsOnADifferentScenario() {
  const pools = catalog(["OA", "OB", "OC"], 3);
  pools.people.forEach((row) => {
    row.mediums = ["Oil"];
    row.school = "Hansung";
  });
  pools.works.forEach((row) => {
    row.medium = "Oil";
  });
  const viewer = signed({ medium: "Oil", school: "Hansung" });
  const fromMedium = assembleWalk({ lane: "personalized", viewer, pools, cursor: null, seed: 1 });
  const fromSchool = assembleWalk({ lane: "personalized", viewer, pools, cursor: null, seed: 3 });
  assert.equal(fromMedium.scenario, "shared_medium");
  assert.equal(fromSchool.scenario, "school");
  assert.equal(PERSONALIZED_SCENARIOS[1], "shared_medium");
  assert.equal(PERSONALIZED_SCENARIOS[3], "school");
  assert.notDeepEqual(
    fromMedium.modules.map((mod) => mod.type),
    fromSchool.modules.map((mod) => mod.type)
  );
}

function testSeenCookie() {
  assert.deepEqual(parseFeedTopCookie(null), []);
  assert.deepEqual(parseFeedTopCookie(`${FEED_TOP_COOKIE}=A0,B1`), ["A0", "B1"]);
  assert.deepEqual(parseFeedTopCookie(`a=1; ${FEED_TOP_COOKIE}=${encodeURIComponent("C2,D3")}`), ["C2", "D3"]);
  assert.equal(serializeFeedTop(["A0", "A0", "nope id", "B1"]), "A0,B1");
}

testSameSeedStaysPutAndAnotherSeedChangesTheTop();
testScrollKeepsTheSeedOrder();
testFollowBoostFillsWithPublicWorks();
testSignalsAndPreviousTopMoveTheOpening();
testArtistRunCapAndDesktopChapterSize();
testForYouStartsOnADifferentScenario();
testSeenCookie();

console.log("feed-walk-mix: ok");
