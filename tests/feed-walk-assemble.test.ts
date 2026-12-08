import assert from "node:assert/strict";
import {
  assembleWalk,
  DESKTOP_WALK_FIRST_MODULES,
  DESKTOP_WALK_NEXT_MODULES,
  PERSONALIZED_SCENARIOS,
} from "../src/lib/feed/walk/assemble";
import { visibleModule } from "../src/lib/feed/walk/content";
import { decodeCursor, encodeCursor } from "../src/lib/feed/walk/cursor";
import { fillTemplate } from "../src/lib/feed/walk/fill";
import { messages } from "../src/lib/i18n/messages";
import type {
  FeedModule,
  WalkEngagement,
  WalkExhibition,
  WalkFollow,
  WalkPerson,
  WalkPools,
  WalkViewer,
  WalkWork,
} from "../src/lib/feed/walk/types";

/**
 * The walk assembler is pure: scenario order, skip, cursor, and a ban on
 * invented rows. Fixtures below are the only legal names.
 */

function person(partial: Partial<WalkPerson> & Pick<WalkPerson, "id" | "name">): WalkPerson {
  return {
    username: partial.id.toLowerCase(),
    avatarUrl: null,
    oneLine: null,
    school: null,
    city: null,
    role: "artist",
    mediums: [],
    mutualNames: null,
    viewerFollows: false,
    ...partial,
  };
}

function work(
  partial: Partial<WalkWork> & Pick<WalkWork, "id" | "artistId">
): WalkWork {
  return {
    title: partial.title ?? partial.id,
    year: "2024",
    medium: partial.medium ?? "mixed",
    imagePath: null,
    exhibitionIds: partial.exhibitionIds ?? [],
    size: null,
    sizeUnit: null,
    ...partial,
  };
}

function exhibition(
  partial: Partial<WalkExhibition> & Pick<WalkExhibition, "id" | "title">
): WalkExhibition {
  return {
    startDate: "2024-03-01",
    endDate: "2024-04-01",
    curatorId: "Cur",
    hostProfileId: null,
    hostName: null,
    coverPath: null,
    participantIds: [],
    workIds: [],
    city: null,
    ...partial,
  };
}

function viewer(partial: Partial<WalkViewer> = {}): WalkViewer {
  return {
    id: "V",
    school: "Hansung",
    city: "Seoul",
    medium: "Oil",
    role: "artist",
    exhibitionIds: ["E1"],
    artworkIds: ["Wv"],
    followingIds: ["Cur", "F1", "F2", "F3"],
    savedArtworkIds: ["S1", "S2", "S3"],
    inquiredArtworkIds: [],
    likedArtworkIds: ["S1"],
    ...partial,
  };
}

function world(): { viewer: WalkViewer; pools: WalkPools } {
  const people: WalkPerson[] = [
    person({ id: "V", name: "Viewer", school: "Hansung", city: "Seoul", mediums: ["Oil"] }),
    person({ id: "Co", name: "Co Artist", mutualNames: ["Ada"] }),
    person({ id: "R1", name: "Room One" }),
    person({ id: "R2", name: "Room Two" }),
    person({ id: "Lik", name: "Liker" }),
    person({ id: "OA", name: "Oil A", mediums: ["Oil"] }),
    person({ id: "OB", name: "Oil B", mediums: ["Oil"] }),
    person({ id: "OC", name: "Oil C", mediums: ["Oil"] }),
    person({ id: "Fan", name: "Oil Fan" }),
    person({ id: "Cur", name: "Curator Kim", role: "curator", viewerFollows: true }),
    person({ id: "CA", name: "Shown Artist" }),
    person({ id: "CT", name: "Curator Target" }),
    person({ id: "A1", name: "Alum One", school: "Hansung" }),
    person({ id: "A2", name: "Alum Two", school: "Hansung" }),
    person({ id: "A3", name: "Alum Three", school: "Hansung" }),
    person({ id: "Host", name: "North Host", role: "gallery", city: "Seoul" }),
    person({ id: "L1", name: "Local Artist" }),
    person({ id: "L2", name: "Gallery Artist" }),
    person({ id: "Lnet", name: "Local Net" }),
    person({ id: "Cart", name: "Cart Artist" }),
    person({ id: "Cnet", name: "Cart Net" }),
    person({ id: "KX", name: "Liked Maker" }),
    person({ id: "F1", name: "Follow One", viewerFollows: true }),
    person({ id: "F2", name: "Follow Two", viewerFollows: true }),
    person({ id: "F3", name: "Follow Three", viewerFollows: true }),
    person({ id: "PubA", name: "Public Artist" }),
    person({ id: "PubB", name: "Public Peer" }),
    person({
      id: "Decoy",
      name: "Sienna Ko",
      school: "RISD",
      city: "Providence",
    }),
  ];

  const works: WalkWork[] = [
    work({ id: "Wv", artistId: "V", medium: "Oil" }),
    work({ id: "Co1", artistId: "Co", title: "Shared Piece" }),
    work({ id: "R1a", artistId: "R1", exhibitionIds: ["E2"] }),
    work({ id: "R1b", artistId: "R1", exhibitionIds: ["E2"] }),
    work({ id: "R2a", artistId: "R2", exhibitionIds: ["E2"] }),
    work({ id: "Lik1", artistId: "Lik" }),
    work({ id: "OA1", artistId: "OA", medium: "Oil", exhibitionIds: ["Eoil"] }),
    work({ id: "OA2", artistId: "OA", medium: "Oil" }),
    work({ id: "OB1", artistId: "OB", medium: "Oil" }),
    work({ id: "OA3", artistId: "OA", medium: "Oil" }),
    work({ id: "OB2", artistId: "OB", medium: "Oil" }),
    work({ id: "OC1", artistId: "OC", medium: "Oil" }),
    work({ id: "Fan1", artistId: "Fan", medium: "Ink" }),
    work({ id: "CA1", artistId: "CA", exhibitionIds: ["Ecur"] }),
    work({ id: "CA2", artistId: "CA" }),
    work({ id: "CA3", artistId: "CA" }),
    work({ id: "CA4", artistId: "CA" }),
    work({ id: "CT1", artistId: "CT" }),
    work({ id: "CT2", artistId: "CT" }),
    work({ id: "CT3", artistId: "CT" }),
    work({ id: "AL1", artistId: "A1" }),
    work({ id: "AL2", artistId: "A2" }),
    work({ id: "AL3", artistId: "A3" }),
    work({ id: "AL4", artistId: "A1" }),
    work({ id: "AL5", artistId: "A2" }),
    work({ id: "AL6", artistId: "A3" }),
    work({ id: "G1", artistId: "L2", exhibitionIds: ["Eseoul2"] }),
    work({ id: "G2", artistId: "L2", exhibitionIds: ["Eseoul2"] }),
    work({ id: "G3", artistId: "L2", exhibitionIds: ["Eseoul2"] }),
    work({ id: "L2w", artistId: "L2" }),
    work({ id: "S1", artistId: "Cart", exhibitionIds: ["Ecol"] }),
    work({ id: "S2", artistId: "Cart" }),
    work({ id: "S3", artistId: "Cart" }),
    work({ id: "K1", artistId: "KX" }),
    work({ id: "K2", artistId: "KX" }),
    work({ id: "K3", artistId: "KX" }),
    work({ id: "F1a", artistId: "F1" }),
    work({ id: "F2a", artistId: "F2" }),
    work({ id: "F3a", artistId: "F3" }),
    work({ id: "Pout1", artistId: "PubB" }),
    work({ id: "Pout2", artistId: "PubB" }),
    work({ id: "Pout3", artistId: "PubB" }),
    work({ id: "Pin1", artistId: "PubA", exhibitionIds: ["Epub"] }),
    work({ id: "Pin2", artistId: "PubA", exhibitionIds: ["Epub"] }),
    work({ id: "Pin3", artistId: "PubA", exhibitionIds: ["Epub"] }),
    work({ id: "Pmore1", artistId: "PubA" }),
    work({ id: "Pmore2", artistId: "PubA" }),
    work({ id: "Pmore3", artistId: "PubA" }),
  ];

  const exhibitions: WalkExhibition[] = [
    exhibition({
      id: "E1",
      title: "First Room",
      participantIds: ["V", "Co"],
      workIds: ["Co1"],
      curatorId: "Cur",
    }),
    exhibition({
      id: "E2",
      title: "Second Room",
      participantIds: ["Co", "R1", "R2"],
      workIds: ["R1a", "R1b", "R2a"],
      curatorId: "Cur",
    }),
    exhibition({
      id: "Eoil",
      title: "Oil Room",
      participantIds: ["OA"],
      workIds: ["OA1"],
      curatorId: "Cur",
    }),
    exhibition({
      id: "Ecur",
      title: "Curated Room",
      curatorId: "Cur",
      participantIds: ["Cur", "CA"],
      workIds: ["CA1"],
    }),
    exhibition({
      id: "Ect",
      title: "Target Room",
      curatorId: "Cur",
      participantIds: ["CT"],
      workIds: ["CT1"],
    }),
    exhibition({
      id: "Eal",
      title: "Alumni Room",
      curatorId: "Cur",
      participantIds: ["A1", "A2"],
      workIds: ["AL1"],
    }),
    exhibition({
      id: "Eseoul",
      title: "Seoul Room",
      city: "Seoul",
      hostName: "Gallery North",
      hostProfileId: "Host",
      curatorId: "Cur",
      participantIds: ["L1"],
      workIds: [],
    }),
    exhibition({
      id: "Elother",
      title: "Artist Other Room",
      curatorId: "Cur",
      participantIds: ["L2", "Lnet"],
      workIds: ["L2w"],
    }),
    exhibition({
      id: "Eseoul2",
      title: "North Annex",
      city: "Seoul",
      hostName: "Gallery North",
      hostProfileId: "Host",
      curatorId: "Cur",
      participantIds: ["L2"],
      workIds: ["G1", "G2", "G3"],
    }),
    exhibition({
      id: "Ecol",
      title: "Saved Room",
      curatorId: "Cur",
      participantIds: ["Cart"],
      workIds: ["S1"],
    }),
    exhibition({
      id: "Ecol2",
      title: "Network Room",
      curatorId: "Cur",
      participantIds: ["Cnet"],
      workIds: [],
    }),
    exhibition({
      id: "Epub",
      title: "Public Room",
      curatorId: "Cur",
      participantIds: ["PubA", "PubB"],
      workIds: ["Pin1", "Pin2", "Pin3"],
      hostName: "Public Gallery",
    }),
    exhibition({
      id: "Edecoy",
      title: "Quiet Trajectory",
      curatorId: "Decoy",
      participantIds: ["Decoy"],
      workIds: [],
      city: "Providence",
    }),
  ];

  const engagements: WalkEngagement[] = [
    { userId: "Lik", artworkId: "R1a", kind: "like" },
    { userId: "Fan", artworkId: "OA1", kind: "like" },
    { userId: "Cur", artworkId: "CT1", kind: "like" },
    { userId: "Cur", artworkId: "CT2", kind: "like" },
    { userId: "Cur", artworkId: "CT3", kind: "like" },
    { userId: "Cart", artworkId: "K1", kind: "like" },
    { userId: "Cart", artworkId: "K2", kind: "like" },
    { userId: "Cart", artworkId: "K3", kind: "like" },
  ];

  const follows: WalkFollow[] = [
    { followerId: "V", followingId: "Cur" },
    { followerId: "V", followingId: "F1" },
    { followerId: "V", followingId: "F2" },
    { followerId: "V", followingId: "F3" },
    { followerId: "Cart", followingId: "Cnet" },
    { followerId: "Ada", followingId: "Co" },
  ];

  return {
    viewer: viewer(),
    pools: { people, works, exhibitions, engagements, follows },
  };
}

function idsOf(modules: FeedModule[]): { people: string[]; works: string[]; exhibitions: string[] } {
  const people: string[] = [];
  const works: string[] = [];
  const exhibitions: string[] = [];
  for (const mod of modules) {
    if (mod.type === "artist_card") {
      people.push(mod.person.id);
      works.push(...mod.works.map((row) => row.id));
    } else if (mod.type === "related_network") {
      people.push(...mod.people.map((row) => row.id));
    } else if (mod.type === "exhibition_card") {
      exhibitions.push(mod.exhibition.id);
    } else {
      works.push(...mod.works.map((row) => row.id));
    }
  }
  return { people, works, exhibitions };
}

function assertReal(modules: FeedModule[], pools: WalkPools) {
  const ids = idsOf(modules);
  const people = new Set(pools.people.map((row) => row.id));
  const works = new Set(pools.works.map((row) => row.id));
  const exhibitions = new Set(pools.exhibitions.map((row) => row.id));
  for (const id of ids.people) assert.ok(people.has(id), `invented person ${id}`);
  for (const id of ids.works) assert.ok(works.has(id), `invented work ${id}`);
  for (const id of ids.exhibitions) assert.ok(exhibitions.has(id), `invented exhibition ${id}`);
  const blob = JSON.stringify(modules);
  assert.equal(blob.includes("Sienna Ko"), false);
  assert.equal(blob.includes("Quiet Trajectory"), false);
  assert.equal(blob.includes("RISD"), false);
  for (const mod of modules) {
    if (mod.type !== "artist_card") continue;
    const source = pools.people.find((row) => row.id === mod.person.id);
    assert.ok(source);
    assert.deepEqual(mod.person.mutualNames, source.mutualNames);
  }
}

const EXHIBITION_ORDER = [
  "artist_card",
  "exhibition_card",
  "related_network",
  "artwork_gallery",
  "artist_card",
] as const;

const MEDIUM_ORDER = [
  "artwork_gallery",
  "related_network",
  "exhibition_card",
  "related_artwork",
  "artist_card",
] as const;

function testOrderAndCursor() {
  const { viewer: me, pools } = world();
  const first = assembleWalk({ lane: "personalized", viewer: me, pools, cursor: null });
  assert.equal(first.scenario, "exhibition_network");
  assert.deepEqual(first.modules.map((mod) => mod.type), EXHIBITION_ORDER);
  assert.equal(first.modules[0]?.reason.params.exhibition, "First Room");
  assert.equal(first.modules[1]?.type === "exhibition_card" && first.modules[1].exhibition.title, "Second Room");
  assertReal(first.modules, pools);

  const cursor = decodeCursor(first.nextCursor);
  assert.ok(cursor);
  assert.equal(cursor.si, 1);
  assert.equal(cursor.off, 1);
  assert.ok(cursor.used.length > 0);

  const second = assembleWalk({ lane: "personalized", viewer: me, pools, cursor });
  assert.equal(second.scenario, "shared_medium");
  assert.deepEqual(second.modules.map((mod) => mod.type), MEDIUM_ORDER);
  assert.equal(second.modules[0]?.type, "artwork_gallery");
  assert.equal(second.modules[0]?.reason.params.medium, "Oil");
  assert.notEqual(second.nextCursor, first.nextCursor);
  assertReal(second.modules, pools);

  const firstIds = new Set(idsOf(first.modules).works);
  for (const id of idsOf(second.modules).works) {
    assert.equal(firstIds.has(id), false, `work ${id} repeated on the next page`);
  }
}

function testSkipWhenMissing() {
  const { pools } = world();
  const bare = viewer({
    school: null,
    city: null,
    medium: "Oil",
    exhibitionIds: [],
    followingIds: [],
    savedArtworkIds: [],
    inquiredArtworkIds: [],
    likedArtworkIds: [],
  });
  const page = assembleWalk({ lane: "personalized", viewer: bare, pools, cursor: null });
  assert.equal(page.scenario, "shared_medium");
  assert.equal(page.modules[0]?.type, "artwork_gallery");
  assert.equal(page.modules.some((mod) => mod.reason.key.startsWith("feed.walk.ex.")), false);
  assertReal(page.modules, pools);
}

function testEmptyWhenNothingReal() {
  const emptyViewer = viewer({
    id: "V",
    school: null,
    city: null,
    medium: null,
    exhibitionIds: [],
    followingIds: [],
    savedArtworkIds: [],
    inquiredArtworkIds: [],
    likedArtworkIds: [],
  });
  const pools: WalkPools = {
    people: [person({ id: "V", name: "Viewer" }), person({ id: "Only", name: "Only" })],
    works: [work({ id: "W1", artistId: "Only" })],
    exhibitions: [],
    engagements: [],
    follows: [],
  };
  const page = assembleWalk({
    lane: "personalized",
    viewer: emptyViewer,
    pools,
    cursor: null,
  });
  assert.equal(page.scenario, "public");
  assert.equal(page.modules.length, 1);
  assert.equal(page.modules[0]?.type, "artwork_gallery");
  if (page.modules[0]?.type === "artwork_gallery") {
    assert.deepEqual(
      page.modules[0].works.map((row) => row.id),
      ["W1"]
    );
  }
  assert.equal(page.nextCursor, null);

  const none = assembleWalk({
    lane: "public",
    viewer: anonViewer(),
    pools: { ...pools, works: [] },
    cursor: null,
  });
  assert.equal(none.scenario, null);
  assert.deepEqual(none.modules, []);
  assert.equal(none.nextCursor, null);
}

function testCollectorEndsOnExhibition() {
  const { viewer: me, pools } = world();
  const si = PERSONALIZED_SCENARIOS.indexOf("collector");
  const page = assembleWalk({
    lane: "personalized",
    viewer: me,
    pools,
    cursor: decodeCursor(encodeCursor({ v: 1, si, off: 0, used: [] })),
  });
  assert.equal(page.scenario, "collector");
  assert.equal(page.modules.at(-1)?.type, "exhibition_card");
  assert.notEqual(page.modules.at(-1)?.type, "artist_card");
  assertReal(page.modules, pools);
}

function testLoggedOutIsPublic() {
  const { pools } = world();
  const anon = viewer({
    id: null,
    school: null,
    city: null,
    medium: null,
    exhibitionIds: [],
    followingIds: [],
    savedArtworkIds: [],
    artworkIds: [],
  });
  const page = assembleWalk({ lane: "personalized", viewer: anon, pools, cursor: null });
  assert.equal(page.scenario, "public");
  assert.ok(page.modules.length >= 3);
  for (const mod of page.modules) {
    assert.equal(mod.reason.key.startsWith("feed.walk.public."), true, mod.reason.key);
  }
  for (const mod of page.modules) {
    assert.equal(mod.reason.params.school, undefined);
    assert.equal(mod.title.params.school, undefined);
  }
  assertReal(page.modules, pools);

  const next = decodeCursor(page.nextCursor);
  assert.ok(next);
  assert.ok(next.off > 0);
  const again = assembleWalk({ lane: "public", viewer: anon, pools, cursor: next });
  if (again.modules.length > 0) {
    assert.equal(again.scenario, "public");
    const used = new Set(idsOf(page.modules).exhibitions);
    for (const id of idsOf(again.modules).exhibitions) {
      assert.equal(used.has(id), false);
    }
  }
}

function testFollowingGroupsRealFollows() {
  const { viewer: me, pools } = world();
  const page = assembleWalk({ lane: "following", viewer: me, pools, cursor: null });
  assert.equal(page.scenario, "following");
  assert.equal(page.modules[0]?.type, "artwork_gallery");
  const ids = idsOf(page.modules);
  for (const workId of ids.works) {
    const row = pools.works.find((work) => work.id === workId);
    assert.ok(row);
    assert.ok(me.followingIds.includes(row.artistId), workId);
  }
  for (const personId of ids.people) {
    assert.ok(me.followingIds.includes(personId), personId);
  }
  assertReal(page.modules, pools);
}

function testBadCursorRestarts() {
  const { viewer: me, pools } = world();
  assert.equal(decodeCursor("%%%"), null);
  const page = assembleWalk({
    lane: "personalized",
    viewer: me,
    pools,
    cursor: decodeCursor("not-a-cursor"),
  });
  assert.equal(page.scenario, "exhibition_network");
}

function galleryParams(modules: FeedModule[]): string[] {
  return modules
    .map((mod) => mod.reason.params.gallery)
    .filter((value): value is string => typeof value === "string");
}

function testLocalGalleryUsesLinkedAccountName() {
  const { viewer: me, pools } = world();
  const cursor = { v: 1 as const, si: PERSONALIZED_SCENARIOS.indexOf("local"), off: 0, used: [] };

  const linked = assembleWalk({ lane: "personalized", viewer: me, pools, cursor });
  assert.equal(linked.scenario, "local");
  const linkedNames = galleryParams(linked.modules);
  assert.ok(linkedNames.length > 0);
  assert.deepEqual([...new Set(linkedNames)], ["North Host"]);

  const textOnly: WalkPools = {
    ...pools,
    exhibitions: pools.exhibitions.map((row) =>
      row.hostProfileId === "Host" ? { ...row, hostProfileId: null } : row
    ),
  };
  const unlinked = assembleWalk({ lane: "personalized", viewer: me, pools: textOnly, cursor });
  assert.equal(unlinked.scenario, "local");
  assert.deepEqual([...new Set(galleryParams(unlinked.modules))], ["Gallery North"]);
}

function anonViewer(): WalkViewer {
  return viewer({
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
  });
}

function testPlaceholderExhibitionOmitsShells() {
  const enPeople = messages.en["feed.walk.public.people.reason"];
  const koPeople = messages.ko["feed.walk.public.people.reason"];
  const enShow = messages.en["feed.walk.public.show.reason"];
  const koShow = messages.ko["feed.walk.public.show.reason"];
  assert.equal(enPeople, "People in {exhibition}.");
  assert.equal(koPeople, "{exhibition}의 사람들입니다.");
  assert.equal(enShow, "Now on view: {exhibition}.");
  assert.equal(koShow, "지금 공개된 전시, {exhibition}.");
  assert.equal(fillTemplate(enPeople, { exhibition: "title" }), "");
  assert.equal(fillTemplate(koPeople, { exhibition: "title" }), "");
  assert.equal(fillTemplate(enShow, { exhibition: "Title" }), "");
  assert.equal(fillTemplate(koShow, { exhibition: "" }), "");
  assert.equal(fillTemplate(enPeople, { exhibition: "Public Room" }), "People in Public Room.");
  assert.equal(fillTemplate(messages.en["feed.walk.worksOf"], { name: "" }), "");
  assert.equal(fillTemplate(messages.ko["feed.walk.worksOf"], { name: " " }), "");
  assert.equal(fillTemplate(messages.en["feed.walk.worksOf"], { name: "Lea" }), "Lea's Artwork");

  const shellNetwork: FeedModule = {
    type: "related_network",
    key: "public:people:lea",
    title: { key: "feed.walk.public.people.title", params: {} },
    reason: { key: "feed.walk.public.people.reason", params: { exhibition: "title" } },
    people: [
      { ...person({ id: "Lea", name: "Lea", username: "lea" }), mutualAvatars: null },
    ],
  };
  assert.equal(visibleModule(shellNetwork), null);
  const shellShow: FeedModule = {
    type: "exhibition_card",
    key: "public:show:bad",
    title: { key: "feed.walk.public.show.title", params: {} },
    reason: { key: "feed.walk.public.show.reason", params: { exhibition: "title" } },
    exhibition: {
      id: "Ebad",
      title: "title",
      startDate: null,
      endDate: null,
      curator: { id: "Lea", name: "Lea", username: "lea", avatarUrl: null },
      gallery: { id: "Lea", name: "Lea", username: "lea", avatarUrl: null },
      coverPath: null,
      city: null,
      works: [],
    },
  };
  assert.equal(visibleModule(shellShow), null);
  const blankShow: FeedModule = {
    ...shellShow,
    exhibition: { ...shellShow.exhibition, title: "  " },
    reason: { key: "feed.walk.public.show.reason", params: { exhibition: "  " } },
  };
  assert.equal(visibleModule(blankShow), null);
  const emptyGallery: FeedModule = {
    type: "artwork_gallery",
    key: "public:works:empty",
    title: { key: "feed.walk.public.works.title", params: {} },
    reason: { key: "feed.walk.public.works.reason", params: {} },
    works: [],
  };
  assert.equal(visibleModule(emptyGallery), null);
  const realShow = visibleModule({
    ...shellShow,
    exhibition: { ...shellShow.exhibition, title: "Public Room", coverPath: null },
    reason: { key: "feed.walk.public.show.reason", params: { exhibition: "Public Room" } },
  });
  assert.equal(realShow?.type, "exhibition_card");

  for (const title of ["title", "Title", "TITLE", "", "   "]) {
    const pools: WalkPools = {
      people: [
        person({ id: "Lea", name: "Lea", username: "lea" }),
        person({ id: "Yoon", name: "Yoon Lee" }),
        person({ id: "Qiqi", name: "Qiqi Zhou" }),
        person({ id: "Jiwon", name: "지웬닛아트코리아" }),
      ],
      works: [
        work({ id: "W1", artistId: "Yoon", title: "Mother", imagePath: "mother.jpg" }),
        work({ id: "W2", artistId: "Qiqi", title: "Untitled", imagePath: "untitled.jpg" }),
        work({ id: "W3", artistId: "Jiwon", title: "Narrow Opening", imagePath: "narrow.jpg" }),
      ],
      exhibitions: [
        exhibition({
          id: "Ebad",
          title,
          curatorId: "Lea",
          hostProfileId: "Lea",
          hostName: "Lea",
          participantIds: ["Lea"],
          workIds: [],
          coverPath: null,
        }),
      ],
      engagements: [],
      follows: [],
    };
    const page = assembleWalk({
      lane: "public",
      viewer: anonViewer(),
      pools,
      cursor: null,
    });
    assert.equal(page.scenario, "public", title);
    assert.equal(
      page.modules.some((mod) => mod.type === "exhibition_card"),
      false,
      title
    );
    assert.equal(
      page.modules.some((mod) => mod.type === "related_network"),
      false,
      title
    );
    const gallery = page.modules.find((mod) => mod.type === "artwork_gallery");
    assert.ok(gallery && gallery.type === "artwork_gallery", title);
    assert.ok(gallery.works.length >= 1, title);
    assert.deepEqual(
      gallery.works.map((row) => row.title),
      ["Mother", "Untitled", "Narrow Opening"]
    );
    for (const mod of page.modules) {
      for (const value of Object.values(mod.reason.params)) {
        assert.notEqual(value.trim().toLowerCase(), "title");
        assert.notEqual(value.trim(), "");
      }
    }
    const blob = JSON.stringify(page.modules);
    assert.equal(blob.includes("People in title"), false);
    assert.equal(blob.includes("Now on view: title"), false);
  }
}

function isWorkModule(mod: FeedModule): boolean {
  return mod.type === "artwork_gallery" || mod.type === "related_artwork" || mod.type === "curators_view";
}

function isMixedPage(modules: FeedModule[]): boolean {
  const nonArtwork = modules.some(
    (mod) => mod.type === "artist_card" || mod.type === "exhibition_card" || mod.type === "related_network"
  );
  const works = modules.some(
    (mod) => isWorkModule(mod) || (mod.type === "artist_card" && mod.works.length > 0)
  );
  return nonArtwork && works && modules.length > 0 && modules.length <= 6;
}

function thinCatalog(): WalkPools {
  const people = [
    person({ id: "A", name: "Ada" }),
    person({ id: "B", name: "Bea" }),
    person({ id: "C", name: "Cara" }),
  ];
  const works = [
    work({ id: "W1", artistId: "A", title: "North Piece" }),
    work({ id: "W2", artistId: "B", title: "South Piece" }),
    work({ id: "W3", artistId: "C", title: "East Piece" }),
    work({ id: "W4", artistId: "A", title: "West Piece" }),
    work({ id: "W5", artistId: "B", title: "Later Piece" }),
    work({ id: "W6", artistId: "C", title: "Last Piece" }),
  ];
  const exhibitions = [
    exhibition({
      id: "E1",
      title: "North Hall",
      curatorId: "A",
      participantIds: [],
      workIds: [],
    }),
    exhibition({
      id: "E2",
      title: "South Hall",
      curatorId: "B",
      participantIds: [],
      workIds: [],
    }),
  ];
  return { people, works, exhibitions, engagements: [], follows: [] };
}

function testNextPageStaysMixed() {
  const { viewer: me, pools } = world();
  const first = assembleWalk({ lane: "personalized", viewer: me, pools, cursor: null });
  const second = assembleWalk({
    lane: "personalized",
    viewer: me,
    pools,
    cursor: decodeCursor(first.nextCursor),
  });
  assert.equal(isMixedPage(second.modules), true);
  assert.equal(second.modules.every(isWorkModule), false);

  const bare = viewer({
    id: "V",
    school: null,
    city: null,
    medium: null,
    exhibitionIds: [],
    followingIds: [],
    savedArtworkIds: [],
    inquiredArtworkIds: [],
    likedArtworkIds: [],
  });
  const thin = thinCatalog();
  const opened = assembleWalk({ lane: "personalized", viewer: bare, pools: thin, cursor: null });
  assert.equal(opened.scenario, "public");
  assert.equal(isMixedPage(opened.modules), true);
  for (const mod of opened.modules) {
    assert.equal(mod.reason.key.startsWith("feed.walk.public."), true, mod.reason.key);
    assert.equal(mod.reason.params.school, undefined);
  }
  const continued = assembleWalk({
    lane: "personalized",
    viewer: bare,
    pools: thin,
    cursor: decodeCursor(opened.nextCursor),
  });
  assert.equal(isMixedPage(continued.modules), true);
  assert.equal(continued.modules.every(isWorkModule), false);
  const seen = new Set(idsOf(opened.modules).exhibitions);
  assert.ok(seen.size > 0);
  for (const id of idsOf(continued.modules).exhibitions) {
    assert.equal(seen.has(id), false, id);
  }
  assertReal(opened.modules, thin);
  assertReal(continued.modules, thin);
}

function testArtworkOnlyWhenNoExhibitionsLeft() {
  const pools: WalkPools = {
    people: [
      person({ id: "A", name: "Ada" }),
      person({ id: "B", name: "Bea" }),
      person({ id: "C", name: "Cara" }),
    ],
    works: [
      work({ id: "W1", artistId: "A" }),
      work({ id: "W2", artistId: "B" }),
      work({ id: "W3", artistId: "C" }),
      work({ id: "W4", artistId: "A" }),
      work({ id: "W5", artistId: "B" }),
      work({ id: "W6", artistId: "C" }),
    ],
    exhibitions: [],
    engagements: [],
    follows: [],
  };
  const page = assembleWalk({ lane: "public", viewer: anonViewer(), pools, cursor: null });
  assert.ok(page.modules.length > 0);
  assert.equal(page.modules.every(isWorkModule), true);
}

function testNewPassWhenExhibitionsWereUsed() {
  const people = [
    person({ id: "A", name: "Ada" }),
    person({ id: "B", name: "Bea" }),
    person({ id: "C", name: "Cara" }),
  ];
  const works = [
    work({ id: "W1", artistId: "A" }),
    work({ id: "W2", artistId: "B" }),
    work({ id: "W3", artistId: "C" }),
    work({ id: "W4", artistId: "A" }),
    work({ id: "W5", artistId: "B" }),
    work({ id: "W6", artistId: "C" }),
  ];
  const exhibitions = [
    exhibition({ id: "E1", title: "Old Hall", curatorId: "A", participantIds: ["A"], workIds: [] }),
    exhibition({ id: "E2", title: "Mid Hall", curatorId: "B", participantIds: ["B"], workIds: [] }),
    exhibition({ id: "E3", title: "New Hall", curatorId: "C", participantIds: ["C"], workIds: [] }),
  ];
  const pools: WalkPools = { people, works, exhibitions, engagements: [], follows: [] };
  const cursor = decodeCursor(
    encodeCursor({
      v: 1,
      si: 0,
      off: 3,
      used: ["e:E1", "e:E2", "e:E3", "p:A", "p:B", "p:C", "w:W1"],
    })
  );
  const page = assembleWalk({ lane: "public", viewer: anonViewer(), pools, cursor });
  assert.equal(isMixedPage(page.modules), true);
  assert.equal(page.modules.every(isWorkModule), false);
  const shown = idsOf(page.modules).exhibitions;
  assert.ok(shown.includes("E1"));
  assert.equal(shown.includes("E2"), false);
  assert.equal(shown.includes("E3"), false);
  assertReal(page.modules, pools);
}

function testPlannedExhibitionStaysOffPublicWalk() {
  const people = [
    person({ id: "A", name: "규원", username: "lea" }),
    person({ id: "B", name: "Bea" }),
    person({ id: "C", name: "Cara" }),
  ];
  const works = [
    work({ id: "W1", artistId: "A" }),
    work({ id: "W2", artistId: "B" }),
    work({ id: "W3", artistId: "C" }),
  ];
  const draft = exhibition({
    id: "Test",
    title: "Test",
    status: "planned",
    curatorId: "A",
    participantIds: ["A"],
    workIds: [],
  });
  const live = exhibition({
    id: "Live",
    title: "North Hall",
    status: "live",
    curatorId: "B",
    participantIds: ["B"],
    workIds: [],
  });
  const pools: WalkPools = {
    people,
    works,
    exhibitions: [draft, live],
    engagements: [],
    follows: [],
  };
  const page = assembleWalk({ lane: "public", viewer: anonViewer(), pools, cursor: null });
  const shown = idsOf(page.modules).exhibitions;
  assert.equal(shown.includes("Test"), false);
  assert.ok(shown.includes("Live"));

  const onlyDraft = assembleWalk({
    lane: "public",
    viewer: anonViewer(),
    pools: { ...pools, exhibitions: [draft] },
    cursor: null,
  });
  assert.equal(idsOf(onlyDraft.modules).exhibitions.includes("Test"), false);
  assert.ok(onlyDraft.modules.length > 0);
  assert.equal(onlyDraft.modules.every(isWorkModule), true);
}

function exhibitionCard(
  thumbs: WalkExhibition["thumbs"],
  workIds: string[] = [],
  extra: Partial<WalkExhibition> = {}
) {
  const people = [
    person({ id: "A", name: "규원", username: "lea" }),
    person({ id: "B", name: "Bea" }),
    person({ id: "C", name: "Cara" }),
  ];
  const works = [
    work({ id: "W1", artistId: "A", title: "Caption One", imagePath: "w1.jpg" }),
    work({ id: "W2", artistId: "B", title: "Caption Two", imagePath: "w2.jpg" }),
    work({ id: "W3", artistId: "C", title: "Caption Three", imagePath: "w3.jpg" }),
  ];
  const live = exhibition({
    id: "Live",
    title: "Three by Three",
    status: "live",
    curatorId: "B",
    participantIds: ["B"],
    workIds,
    thumbs,
    ...extra,
  });
  const page = assembleWalk({
    lane: "public",
    viewer: anonViewer(),
    pools: { people, works, exhibitions: [live], engagements: [], follows: [] },
    cursor: null,
  });
  const card = page.modules.find((mod) => mod.type === "exhibition_card");
  assert.ok(card && card.type === "exhibition_card");
  return card;
}

function testExhibitionCardThumbs() {
  const eight = Array.from({ length: 8 }, (_, index) => ({
    id: `T${index + 1}`,
    imagePath: `t${index + 1}.jpg`,
    visibility: "public" as const,
    workKind: "artwork" as const,
  }));
  const full = exhibitionCard([
    { id: "Goods", imagePath: "goods.jpg", visibility: "public", workKind: "art_goods" },
    { id: "Held", imagePath: "held.jpg", visibility: "public", workKind: "collected" },
    { id: "Quiet", imagePath: "quiet.jpg", visibility: "private", workKind: "artwork" },
    { id: "Blank", imagePath: null, visibility: "public", workKind: "print_edition" },
    ...eight,
  ]);
  assert.deepEqual(full.exhibition.works, [
    { id: "T1", imagePath: "t1.jpg" },
    { id: "T2", imagePath: "t2.jpg" },
    { id: "T3", imagePath: "t3.jpg" },
    { id: "T4", imagePath: "t4.jpg" },
    { id: "T5", imagePath: "t5.jpg" },
    { id: "T6", imagePath: "t6.jpg" },
  ]);
  const blob = JSON.stringify(full.exhibition.works);
  assert.equal(blob.includes("artistName"), false);
  assert.equal(blob.includes("artistId"), false);
  assert.equal(blob.includes("title"), false);
  assert.equal(blob.includes("Caption"), false);
  assert.equal(blob.includes("Goods"), false);
  assert.equal(blob.includes("workKind"), false);

  const few = exhibitionCard([
    { id: "P1", imagePath: "p1.jpg", visibility: "public", workKind: "print_edition" },
    { id: "P2", imagePath: "p2.jpg", visibility: "public", workKind: "artwork" },
  ]);
  assert.equal(few.exhibition.works.length, 2);
  assert.deepEqual(
    few.exhibition.works.map((row) => row.id),
    ["P1", "P2"]
  );

  const none = exhibitionCard([]);
  assert.deepEqual(none.exhibition.works, []);
  assert.equal(none.exhibition.title, "Three by Three");
}

function worksOf(artistId: string, count: number) {
  return Array.from({ length: count }, (_, index) => ({
    id: `${artistId}-${index}`,
    imagePath: `${artistId}-${index}.jpg`,
    visibility: "public" as const,
    workKind: "artwork" as const,
    artistId,
  }));
}

function testGroupShowThumbs() {
  const two = exhibitionCard([...worksOf("A", 8), ...worksOf("B", 8)]);
  assert.deepEqual(
    two.exhibition.works.map((row) => row.id),
    ["A-0", "A-1", "A-2", "B-0", "B-1", "B-2"]
  );
  assert.equal(JSON.stringify(two.exhibition.works).includes("artistId"), false);

  const three = exhibitionCard([...worksOf("A", 4), ...worksOf("B", 4), ...worksOf("C", 4)]);
  assert.deepEqual(
    three.exhibition.works.map((row) => row.id),
    ["A-0", "A-1", "B-0", "B-1", "C-0", "C-1"]
  );

  const four = exhibitionCard(["A", "B", "C", "D"].flatMap((artist) => worksOf(artist, 3)));
  assert.deepEqual(
    four.exhibition.works.map((row) => row.id),
    ["A-0", "A-1", "B-0", "B-1", "C-0", "D-0"]
  );

  const five = exhibitionCard(["A", "B", "C", "D", "E"].flatMap((artist) => worksOf(artist, 3)));
  assert.deepEqual(
    five.exhibition.works.map((row) => row.id),
    ["A-0", "A-1", "B-0", "C-0", "D-0", "E-0"]
  );

  const sevenArtists = ["A", "B", "C", "D", "E", "F", "G"];
  const sevenRows = sevenArtists.flatMap((artist) => worksOf(artist, 3));
  const seven = exhibitionCard(sevenRows);
  assert.deepEqual(
    seven.exhibition.works.map((row) => row.id),
    ["A-0", "B-0", "C-0", "D-0", "E-0", "F-0"]
  );
  const again = exhibitionCard(sevenRows);
  assert.deepEqual(
    again.exhibition.works.map((row) => row.id),
    seven.exhibition.works.map((row) => row.id)
  );

  const manual = ["G-1", "A-2", "C-1", "E-0", "B-1", "D-2"];
  const chosen = exhibitionCard(sevenRows, [], { feedThumbWorkIds: manual });
  assert.deepEqual(
    chosen.exhibition.works.map((row) => row.id),
    manual
  );

  const shortPick = exhibitionCard(sevenRows, [], { feedThumbWorkIds: ["G-1", "A-2"] });
  assert.deepEqual(
    shortPick.exhibition.works.map((row) => row.id),
    ["G-1", "A-2"]
  );

  const solo = exhibitionCard(worksOf("A", 8));
  assert.deepEqual(
    solo.exhibition.works.map((row) => row.id),
    ["A-0", "A-1", "A-2", "A-3", "A-4", "A-5"]
  );
}

function catalogPeople(count = 4): WalkPerson[] {
  return Array.from({ length: count }, (_, index) =>
    person({ id: `P${index}`, name: `Artist ${index}` })
  );
}

function catalogWorks(count: number): WalkWork[] {
  return Array.from({ length: count }, (_, index) =>
    work({
      id: `W${index}`,
      artistId: `P${index % 4}`,
      title: `Piece ${index}`,
    })
  );
}

function drainWalk(pools: WalkPools, lane: "public" | "personalized" = "public") {
  const seen: string[] = [];
  let cursor: ReturnType<typeof decodeCursor> = null;
  let pages = 0;
  let sawCursor = false;
  let endedOnNull = false;
  while (pages < 20) {
    const page = assembleWalk({
      lane,
      viewer: lane === "public" ? anonViewer() : viewer({
        id: "V",
        school: null,
        city: null,
        medium: null,
        exhibitionIds: [],
        followingIds: [],
        savedArtworkIds: [],
        inquiredArtworkIds: [],
        likedArtworkIds: [],
        artworkIds: [],
      }),
      pools,
      cursor,
    });
    pages += 1;
    if (page.modules.length === 0) {
      assert.equal(page.nextCursor, null);
      endedOnNull = true;
      break;
    }
    const ids = idsOf(page.modules).works;
    assert.ok(ids.length > 0);
    for (const id of ids) {
      assert.equal(seen.includes(id), false, `work ${id} repeated`);
      seen.push(id);
    }
    if (page.nextCursor) sawCursor = true;
    if (!page.nextCursor) break;
    cursor = decodeCursor(page.nextCursor);
    assert.ok(cursor);
  }
  return { seen, pages, sawCursor, endedOnNull };
}

function testUnseenWorksKeepACursorUntilThePoolIsEmpty() {
  const pools: WalkPools = {
    people: catalogPeople(),
    works: catalogWorks(30),
    exhibitions: [],
    engagements: [],
    follows: [],
  };
  const drained = drainWalk(pools);
  assert.equal(drained.seen.length, 30);
  assert.equal(drained.sawCursor, true);
  assert.equal(drained.endedOnNull, false);
  assert.ok(drained.pages < 20);

  const again = assembleWalk({
    lane: "public",
    viewer: anonViewer(),
    pools,
    cursor: decodeCursor(
      encodeCursor({
        v: 1,
        si: 0,
        off: 2,
        used: pools.works.map((row) => `w:${row.id}`),
      })
    ),
  });
  assert.equal(again.modules.length, 0);
  assert.equal(again.nextCursor, null);
}

function testOpenCatalogKeepsACursorAfterThisPool() {
  const pools: WalkPools = {
    people: catalogPeople(),
    works: catalogWorks(2),
    exhibitions: [],
    engagements: [],
    follows: [],
    catalogOpen: true,
  };
  const page = assembleWalk({ lane: "public", viewer: anonViewer(), pools, cursor: null });
  assert.ok(page.modules.length > 0);
  assert.equal(page.nextCursor == null, false);
  const ids = idsOf(page.modules).works;
  assert.deepEqual(ids.sort(), ["W0", "W1"]);
}

function testWorksContinueAfterShowsCannotFill() {
  const pools: WalkPools = {
    people: catalogPeople(),
    works: catalogWorks(10),
    exhibitions: [
      exhibition({
        id: "Live",
        title: "North Hall",
        status: "live",
        curatorId: "P0",
        participantIds: ["P1"],
        workIds: [],
      }),
    ],
    engagements: [],
    follows: [],
  };
  const drained = drainWalk(pools, "personalized");
  assert.equal(drained.seen.length, 10);
  assert.equal(drained.sawCursor, true);
  assert.ok(drained.pages < 20);
}

function testCursorKeepsShownWorksPastTheOldCap() {
  const used = Array.from({ length: 500 }, (_, index) => `w:${index}`);
  const decoded = decodeCursor(encodeCursor({ v: 1, si: 1, off: 3, used }));
  assert.ok(decoded);
  assert.equal(decoded.used.length, 500);
  assert.equal(decoded.used[0], "w:0");
  assert.equal(decoded.used[499], "w:499");
}

function artistCardPeople(modules: FeedModule[]): string[] {
  return modules.filter((mod) => mod.type === "artist_card").map((mod) => mod.person.id);
}

function artistCardWorks(modules: FeedModule[]): string[] {
  return modules
    .filter((mod) => mod.type === "artist_card")
    .flatMap((mod) => mod.works.map((row) => row.id));
}

function testCuratedGalleryIsNotAnArtistYouMightKnow() {
  const { viewer: me, pools } = world();
  pools.people.push(
    person({
      id: "Gal",
      name: "Gallery Korea",
      username: "g1artkorea",
      role: "gallery",
      artistPersona: false,
    })
  );
  pools.works.push(
    work({ id: "Cur1", artistId: "Gal", authored: false, title: "Abundance Structure (yellow)" }),
    work({ id: "Cur2", artistId: "Gal", authored: false, title: "Abundance Structure (green)" })
  );
  const shared = pools.exhibitions.find((row) => row.id === "E1");
  assert.ok(shared);
  shared.participantIds = ["V", "Gal", "Co"];
  const second = pools.exhibitions.find((row) => row.id === "E2");
  assert.ok(second);
  second.participantIds = ["Gal", "Co", "R1", "R2"];

  const page = assembleWalk({ lane: "personalized", viewer: me, pools, cursor: null });
  assert.equal(page.scenario, "exhibition_network");
  assert.equal(artistCardPeople(page.modules).includes("Gal"), false);
  assert.equal(artistCardWorks(page.modules).includes("Cur1"), false);
  assert.equal(artistCardWorks(page.modules).includes("Cur2"), false);
  assert.equal(artistCardPeople(page.modules)[0], "Co");

  const hybrid = person({
    id: "Hy",
    name: "Hybrid Artist",
    role: "gallery",
    artistPersona: true,
  });
  const onlyHybrid = assembleWalk({
    lane: "following",
    viewer: viewer({
      id: "V",
      exhibitionIds: [],
      followingIds: ["Hy", "Gal"],
      artworkIds: [],
      savedArtworkIds: [],
      likedArtworkIds: [],
      school: null,
      medium: null,
    }),
    pools: {
      people: [
        person({ id: "V", name: "Viewer" }),
        hybrid,
        person({ id: "Gal", name: "Gallery Korea", role: "gallery", artistPersona: false }),
      ],
      works: [
        work({ id: "Hy1", artistId: "Hy" }),
        work({ id: "Hy2", artistId: "Hy" }),
        work({ id: "Hy3", artistId: "Hy" }),
        work({ id: "Cur1", artistId: "Gal", authored: false }),
      ],
      exhibitions: [],
      engagements: [],
      follows: [],
    },
    cursor: null,
  });
  assert.deepEqual(artistCardPeople(onlyHybrid.modules), ["Hy"]);
  assert.equal(artistCardWorks(onlyHybrid.modules).includes("Cur1"), false);
}

function testPairGridTakesFourWithoutPaddingOrChangingTheDesktopCap() {
  const people = ["A", "B", "C", "D", "E"].map((id) => person({ id, name: id }));
  const outside = [0, 1, 2, 3, 4].map((n) =>
    work({ id: `Out${n}`, artistId: "E", title: `Outside ${n}` })
  );
  const onShow = [
    ...[0, 1, 2, 3].map((n) => work({ id: `A${n}`, artistId: "A", title: `Ada ${n}`, exhibitionIds: ["Show"] })),
    ...[0, 1].map((n) => work({ id: `Ax${n}`, artistId: "A", title: `Ada extra ${n}` })),
    ...["B", "C", "D"].flatMap((id) =>
      [0, 1].map((n) => work({ id: `${id}${n}`, artistId: id, title: `${id} ${n}`, exhibitionIds: ["Show"] }))
    ),
  ];
  const showIds = onShow.filter((row) => row.exhibitionIds.includes("Show")).map((row) => row.id);
  const pools: WalkPools = {
    people,
    works: [...outside, ...onShow],
    exhibitions: [
      exhibition({
        id: "Show",
        title: "Four Square",
        status: "live",
        participantIds: ["A", "B", "C", "D"],
        workIds: showIds,
        curatorId: "A",
      }),
    ],
    engagements: [],
    follows: [],
  };
  const page = assembleWalk({
    lane: "public",
    viewer: anonViewer(),
    pools,
    cursor: null,
  });
  const gallery = page.modules.find((mod) => mod.type === "artwork_gallery");
  const curated = page.modules.find((mod) => mod.type === "curators_view");
  const related = page.modules.find((mod) => mod.type === "related_artwork");
  const network = page.modules.find((mod) => mod.type === "related_network");
  const artist = page.modules.find((mod) => mod.type === "artist_card");
  const show = page.modules.find((mod) => mod.type === "exhibition_card");
  assert.ok(gallery && gallery.type === "artwork_gallery");
  assert.equal(gallery.works.length, 4);
  assert.equal(gallery.desktopCount, 3);
  assert.equal(new Set(gallery.works.map((row) => row.id)).size, 4);
  assert.ok(curated && curated.type === "curators_view");
  assert.equal(curated.works.length, 4);
  assert.equal(curated.desktopCount, 3);
  assert.ok(related && related.type === "related_artwork");
  assert.equal(related.works.length, 4);
  assert.equal(related.desktopCount, 3);
  assert.ok(network && network.type === "related_network");
  assert.equal(network.people.length, 4);
  assert.equal(network.desktopCount, 3);
  if (artist && artist.type === "artist_card") {
    assert.ok(artist.works.length <= 3);
    assert.ok(artist.works.length >= 1);
  }
  assert.ok(show && show.type === "exhibition_card");
  assert.equal("desktopCount" in show, false);

  const fewPools: WalkPools = {
    ...pools,
    works: outside.slice(0, 3),
    exhibitions: [],
  };
  const few = assembleWalk({
    lane: "public",
    viewer: anonViewer(),
    pools: fewPools,
    cursor: null,
  });
  assert.equal(few.modules[0]?.type, "artwork_gallery");
  if (few.modules[0]?.type === "artwork_gallery") {
    assert.equal(few.modules[0].works.length, 3);
    assert.equal(few.modules[0].desktopCount, undefined);
  }

  const longPools: WalkPools = {
    people,
    works: Array.from({ length: 6 }, (_, n) => work({ id: `L${n}`, artistId: "E", title: `Long ${n}` })),
    exhibitions: [],
    engagements: [],
    follows: [],
  };
  const long = assembleWalk({
    lane: "public",
    viewer: anonViewer(),
    pools: longPools,
    cursor: null,
  });
  assert.equal(long.modules[0]?.type, "artwork_gallery");
  if (long.modules[0]?.type === "artwork_gallery") {
    assert.equal(long.modules[0].works.length, 6);
    assert.equal(long.modules[0].desktopCount, undefined);
  }
}

function testDesktopWalkIsNotAThreeModuleChapter() {
  const showCount = 16;
  const people = [person({ id: "Maker", name: "Maker" })];
  const works = Array.from({ length: 60 }, (_, n) =>
    work({ id: `W${n}`, artistId: "Maker", title: `Work ${n}` })
  );
  const exhibitions = Array.from({ length: showCount }, (_, n) => {
    people.push(person({ id: `P${n}`, name: `Person ${n}` }));
    return exhibition({
      id: `Show${n}`,
      title: `Hall ${n}`,
      status: "live",
      participantIds: [`P${n}`],
      workIds: [],
    });
  });
  const pools: WalkPools = { people, works, exhibitions, engagements: [], follows: [] };
  const phone = assembleWalk({ lane: "public", viewer: anonViewer(), pools, cursor: null });
  assert.deepEqual(
    phone.modules.map((mod) => mod.type),
    ["artwork_gallery", "exhibition_card", "related_network"]
  );
  const phoneNext = assembleWalk({
    lane: "public",
    viewer: anonViewer(),
    pools,
    cursor: decodeCursor(phone.nextCursor),
  });
  assert.equal(phoneNext.modules.length, 3);

  const first = assembleWalk({
    lane: "public",
    viewer: anonViewer(),
    pools,
    cursor: null,
    desktop: true,
  });
  assert.ok(first.modules.length >= DESKTOP_WALK_FIRST_MODULES);
  assert.ok(first.modules.length <= DESKTOP_WALK_FIRST_MODULES + 5);
  assert.notEqual(first.modules.length, 3);
  assert.ok(first.nextCursor);
  const seen = new Set(first.modules.map((mod) => mod.key));
  assert.equal(seen.size, first.modules.length);
  const second = assembleWalk({
    lane: "public",
    viewer: anonViewer(),
    pools,
    cursor: decodeCursor(first.nextCursor),
    desktop: true,
  });
  assert.ok(second.modules.length >= DESKTOP_WALK_NEXT_MODULES);
  assert.notEqual(second.modules.length, 3);
  for (const mod of second.modules) assert.equal(seen.has(mod.key), false);

  const only = assembleWalk({
    lane: "public",
    viewer: anonViewer(),
    pools: {
      people: [person({ id: "Maker", name: "Maker" }), person({ id: "P0", name: "Person 0" })],
      works: works.slice(0, 3),
      exhibitions: exhibitions.slice(0, 1),
      engagements: [],
      follows: [],
    },
    cursor: null,
    desktop: true,
  });
  assert.equal(only.modules.length, 3);
}

function testDesktopWorkTailIsNotOneGallery() {
  const people = [person({ id: "Maker", name: "Maker" })];
  const works = Array.from({ length: 120 }, (_, n) =>
    work({ id: `C${n}`, artistId: "Maker", title: `Cont ${n}` })
  );
  const pools: WalkPools = { people, works, exhibitions: [], engagements: [], follows: [] };
  const phone = assembleWalk({ lane: "public", viewer: anonViewer(), pools, cursor: null });
  assert.equal(phone.modules.length, 1);
  if (phone.modules[0]?.type === "artwork_gallery") {
    assert.equal(phone.modules[0].works.length, 24);
  }
  const first = assembleWalk({
    lane: "public",
    viewer: anonViewer(),
    pools,
    cursor: null,
    desktop: true,
  });
  assert.ok(first.modules.length >= DESKTOP_WALK_FIRST_MODULES);
  assert.ok(first.modules.every((mod) => mod.type === "artwork_gallery"));
  assert.notEqual(first.modules.length, 1);
  const second = assembleWalk({
    lane: "public",
    viewer: anonViewer(),
    pools,
    cursor: decodeCursor(first.nextCursor),
    desktop: true,
  });
  assert.ok(second.modules.length >= DESKTOP_WALK_NEXT_MODULES);
  const seen = new Set(first.modules.map((mod) => mod.key));
  for (const mod of second.modules) assert.equal(seen.has(mod.key), false);
}

testDesktopWalkIsNotAThreeModuleChapter();
testDesktopWorkTailIsNotOneGallery();
testPairGridTakesFourWithoutPaddingOrChangingTheDesktopCap();
testCuratedGalleryIsNotAnArtistYouMightKnow();
testExhibitionCardThumbs();
testGroupShowThumbs();
testOrderAndCursor();
testSkipWhenMissing();
testEmptyWhenNothingReal();
testCollectorEndsOnExhibition();
testLoggedOutIsPublic();
testFollowingGroupsRealFollows();
testBadCursorRestarts();
testLocalGalleryUsesLinkedAccountName();
testPlaceholderExhibitionOmitsShells();
testNextPageStaysMixed();
testArtworkOnlyWhenNoExhibitionsLeft();
testNewPassWhenExhibitionsWereUsed();
testPlannedExhibitionStaysOffPublicWalk();
testUnseenWorksKeepACursorUntilThePoolIsEmpty();
testOpenCatalogKeepsACursorAfterThisPool();
testWorksContinueAfterShowsCannotFill();
testCursorKeepsShownWorksPastTheOldCap();

console.log("feed-walk-assemble: ok");
