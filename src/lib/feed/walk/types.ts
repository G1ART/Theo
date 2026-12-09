import type { ExhibitionThumb, ExhibitionThumbInput } from "./exhibitionThumbs";

/**
 * Modular main-feed walk.
 *
 * The assembler only arranges rows it was given. Reason copy is a
 * translation key plus names taken from those rows.
 */

export type WalkRole = "artist" | "curator" | "gallery" | "collector" | "other";

export type WalkPerson = {
  id: string;
  name: string;
  username: string | null;
  avatarUrl: string | null;
  /** Structured one-liner (education program / school). Never a bio. */
  oneLine: string | null;
  school: string | null;
  city: string | null;
  role: WalkRole;
  /**
   * Artist persona (`main_role` or `roles` includes artist).
   * Omitted on older fixtures, which fall back to `role === "artist"`.
   * A gallery or curator role alone is not an artist persona.
   */
  artistPersona?: boolean;
  mediums: string[];
  /**
   * Mutual connection names computed from stored follow edges.
   * `null` means the graph was not queried — the UI omits the line.
   */
  mutualNames: string[] | null;
  /** Avatars aligned with `mutualNames`. Absent when the graph was not queried. */
  mutualAvatars?: (string | null)[] | null;
  viewerFollows: boolean;
};

export type WalkWork = {
  id: string;
  title: string;
  year: string | null;
  medium: string | null;
  artistId: string;
  imagePath: string | null;
  exhibitionIds: string[];
  size: string | null;
  sizeUnit: "cm" | "in" | null;
  /**
   * False when `artistId` is only the uploader of a lister claim
   * (curated, inventory, exhibited, owns). Omitted means authored.
   */
  authored?: boolean;
};

export type WalkExhibition = {
  id: string;
  title: string;
  startDate: string | null;
  endDate: string | null;
  /** Credited curator: the account that verified the curator invite email, else curator_id. */
  curatorId: string;
  /** Invited curator's name while the invite email is not verified; credited instead of curatorId. */
  curatorName?: string | null;
  hostProfileId: string | null;
  hostName: string | null;
  coverPath: string | null;
  participantIds: string[];
  workIds: string[];
  /**
   * Participating works already resolved for the highlight card.
   * Omitted by older fixtures, which fall back to `workIds`.
   * An empty list means the exhibition was checked and has nothing to show.
   */
  thumbs?: ExhibitionThumbInput[];
  /**
   * Gallery-chosen feed thumbnails, in display order.
   * Null or omitted means the feed divides the slots across artists.
   * Honored only when more than six artists have a showable work.
   */
  feedThumbWorkIds?: string[] | null;
  /** Host or curator profile city. Null when neither profile has a city. */
  city: string | null;
  /**
   * `live` and `ended` belong on the public walk. `planned` is still a draft.
   * Omitted only by older fixtures, which stay eligible.
   */
  status?: string | null;
};

export type WalkEngagement = {
  userId: string;
  artworkId: string;
  kind: "like" | "save" | "inquiry";
};

export type WalkFollow = {
  followerId: string;
  followingId: string;
};

export type WalkViewer = {
  id: string | null;
  school: string | null;
  city: string | null;
  medium: string | null;
  role: WalkRole | null;
  exhibitionIds: string[];
  artworkIds: string[];
  followingIds: string[];
  savedArtworkIds: string[];
  inquiredArtworkIds: string[];
  likedArtworkIds: string[];
};

export type WalkPools = {
  people: WalkPerson[];
  works: WalkWork[];
  exhibitions: WalkExhibition[];
  engagements: WalkEngagement[];
  follows: WalkFollow[];
  /**
   * The catalog query stopped before the table ended.
   * Older public works may still exist beyond this pool.
   */
  catalogOpen?: boolean;
};

export type WalkCursor = {
  v: 1;
  /** Next scenario index inside the lane rotation. */
  si: number;
  /** Pages already produced. Advances even when a scenario is skipped. */
  off: number;
  /** `p:|w:|e:` keys already placed, so the next page does not repeat them. */
  used: string[];
  /**
   * Seed for this refresh. Scroll pages copy it so the order does not
   * change mid-feed. Older cursors omit it and keep pool order.
   */
  seed?: number;
  /** Work ids from the previous refresh's top, held behind this refresh. */
  back?: string[];
};

export type WalkCopy = {
  key: string;
  params: Record<string, string>;
};

export type WalkCredit = {
  id: string | null;
  name: string;
  username: string | null;
  avatarUrl: string | null;
};

export type WalkPersonView = {
  id: string;
  name: string;
  username: string | null;
  avatarUrl: string | null;
  oneLine: string | null;
  school: string | null;
  city: string | null;
  role: WalkRole;
  mutualNames: string[] | null;
  mutualAvatars: (string | null)[] | null;
  viewerFollows: boolean;
};

export type WalkWorkView = {
  id: string;
  title: string;
  year: string | null;
  medium: string | null;
  artistId: string;
  artistName: string;
  artistUsername: string | null;
  artistAvatarUrl: string | null;
  imagePath: string | null;
  size: string | null;
  sizeUnit: "cm" | "in" | null;
  curator: WalkCredit | null;
  gallery: WalkCredit | null;
};

export type WalkExhibitionView = {
  id: string;
  title: string;
  startDate: string | null;
  endDate: string | null;
  curator: WalkCredit | null;
  gallery: WalkCredit | null;
  coverPath: string | null;
  city: string | null;
  /** Up to six image-only works. Empty when the exhibition has none to show. */
  works: ExhibitionThumb[];
};

type ModuleBase = {
  key: string;
  title: WalkCopy;
  reason: WalkCopy;
};

export type ArtistCardModule = ModuleBase & {
  type: "artist_card";
  person: WalkPersonView;
  works: WalkWorkView[];
};

export type ArtworkGalleryModule = ModuleBase & {
  type: "artwork_gallery";
  works: WalkWorkView[];
  /**
   * Desktop (`sm`, 640px) shows this many. Mobile shows the rest, up to
   * four. Omitted on the long public continuation, which shows every work.
   */
  desktopCount?: number;
};

export type ExhibitionCardModule = ModuleBase & {
  type: "exhibition_card";
  exhibition: WalkExhibitionView;
};

export type RelatedNetworkModule = ModuleBase & {
  type: "related_network";
  people: WalkPersonView[];
  /**
   * When this is lower than `people.length`, desktop shows only this many.
   * The extra faces fill the mobile 2×2 and were already on this page.
   */
  desktopCount?: number;
};

export type CuratorsViewModule = ModuleBase & {
  type: "curators_view";
  works: WalkWorkView[];
  /** Desktop shows this many. Mobile shows the rest, up to four. */
  desktopCount?: number;
};

export type RelatedArtworkModule = ModuleBase & {
  type: "related_artwork";
  works: WalkWorkView[];
  /** Desktop shows this many. Mobile shows the rest, up to four. */
  desktopCount?: number;
};

export type FeedModule =
  | ArtistCardModule
  | ArtworkGalleryModule
  | ExhibitionCardModule
  | RelatedNetworkModule
  | CuratorsViewModule
  | RelatedArtworkModule;

export type WalkScenario =
  | "exhibition_network"
  | "shared_medium"
  | "curatorial"
  | "school"
  | "local"
  | "collector"
  | "public"
  | "following";

export type WalkLane = "personalized" | "public" | "following";

export type WalkPage = {
  scenario: WalkScenario | null;
  modules: FeedModule[];
  nextCursor: string | null;
};
