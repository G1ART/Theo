/**
 * Exhibition representative image is the poster. Exhibition photos are
 * installation views. Every public card calls the same selector.
 *
 * Poster: exhibition_media.bucket_title = 'poster' (type stays 'custom').
 * Installation view: exhibition_media.type = 'installation'.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  exhibitionImageRole,
  selectExhibitionImages,
  type ExhibitionImageSource,
} from "../src/lib/exhibitions/selectExhibitionImages";

const root = join(__dirname, "..");
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

function row(
  partial: ExhibitionImageSource & { storage_path: string }
): ExhibitionImageSource {
  return { media_kind: "image", sort_order: 0, ...partial };
}

const ohaeng: ExhibitionImageSource[] = [
  row({ type: "installation", bucket_title: null, storage_path: "install-doc.jpg", sort_order: 0 }),
  row({ type: "installation", bucket_title: null, storage_path: "install-room.jpg", sort_order: 1 }),
  row({
    type: "custom",
    bucket_title: "poster",
    storage_path: "poster.webp",
    sort_order: 19,
  }),
  row({ type: "side_event", bucket_title: null, storage_path: "party.jpg", sort_order: 2 }),
];

// Poster is the representative even when the saved cover starts with an installation shot.
{
  const selected = selectExhibitionImages({
    media: ohaeng,
    coverPaths: ["install-doc.jpg", "poster.webp"],
  });
  assert.equal(selected.representativePath, "poster.webp");
  assert.deepEqual(selected.representativePaths, ["poster.webp"]);
  assert.deepEqual(
    selected.installationPhotos.map((item) => item.storage_path),
    ["install-doc.jpg", "install-room.jpg"]
  );
  assert.equal(
    selected.installationPhotos.some((item) => item.storage_path === "poster.webp"),
    false
  );
  assert.equal(
    selected.installationPhotos.some((item) => item.storage_path === "party.jpg"),
    false
  );
  assert.deepEqual(selected.coverStack.slice(0, 2), ["poster.webp", "install-doc.jpg"]);
}

// No installation views: the photo list stays empty. The poster is not put back.
{
  const selected = selectExhibitionImages({
    media: [row({ type: "custom", bucket_title: "poster", storage_path: "only-poster.webp" })],
    coverPaths: ["only-poster.webp"],
  });
  assert.equal(selected.representativePath, "only-poster.webp");
  assert.deepEqual(selected.installationPhotos, []);
}

// No poster image: installation, then the saved cover.
{
  const installs = selectExhibitionImages({
    media: [row({ type: "installation", bucket_title: null, storage_path: "room.jpg", sort_order: 4 })],
    coverPaths: ["saved-cover.jpg"],
  });
  assert.equal(installs.representativePath, "room.jpg");
  assert.deepEqual(
    installs.installationPhotos.map((item) => item.storage_path),
    ["room.jpg"]
  );

  const covers = selectExhibitionImages({
    media: [row({ type: "side_event", bucket_title: null, storage_path: "party.jpg" })],
    coverPaths: ["saved-cover.jpg", "second.jpg"],
  });
  assert.equal(covers.representativePath, "saved-cover.jpg");
  assert.deepEqual(covers.installationPhotos, []);

  const empty = selectExhibitionImages({ media: [], coverPaths: [] });
  assert.equal(empty.representativePath, null);
  assert.deepEqual(empty.representativePaths, []);
  assert.deepEqual(empty.installationPhotos, []);
}

// A PDF poster cannot be the tile. The next real image is the installation view.
{
  const selected = selectExhibitionImages({
    media: [
      row({
        type: "custom",
        bucket_title: " poster ",
        storage_path: "invite.pdf",
        media_kind: "pdf",
        sort_order: 0,
      }),
      row({
        type: "installation",
        bucket_title: null,
        storage_path: "room.jpg",
        sort_order: 1,
      }),
    ],
    coverPaths: ["saved-cover.jpg"],
  });
  assert.equal(selected.representativePath, "room.jpg");
  assert.deepEqual(
    selected.installationPhotos.map((item) => item.storage_path),
    ["room.jpg"]
  );
}

// Several posters: earliest sort_order is the representative. Later posters stay out of the photo list.
{
  const selected = selectExhibitionImages({
    media: [
      row({ type: "custom", bucket_title: "포스터", storage_path: "later.webp", sort_order: 3 }),
      row({ type: "custom", bucket_title: "poster", storage_path: "first.webp", sort_order: 1 }),
      row({ type: "installation", bucket_title: null, storage_path: "room.jpg", sort_order: 2 }),
    ],
    coverPaths: null,
  });
  assert.equal(selected.representativePath, "first.webp");
  assert.deepEqual(selected.representativePaths, ["first.webp", "later.webp"]);
  assert.deepEqual(
    selected.installationPhotos.map((item) => item.storage_path),
    ["room.jpg"]
  );
}

// A poster label wins even when the type column still says installation.
{
  const labeled = row({
    type: "installation",
    bucket_title: "poster",
    storage_path: "mislabeled.jpg",
    sort_order: 0,
  });
  assert.equal(exhibitionImageRole(labeled), "poster");
  const selected = selectExhibitionImages({
    media: [
      labeled,
      row({ type: "installation", bucket_title: null, storage_path: "room.jpg", sort_order: 1 }),
    ],
    coverPaths: ["room.jpg"],
  });
  assert.equal(selected.representativePath, "mislabeled.jpg");
  assert.deepEqual(
    selected.installationPhotos.map((item) => item.storage_path),
    ["room.jpg"]
  );
}

// Missing media still uses the saved cover. That is the only fallback when the role rows were not loaded.
{
  const selected = selectExhibitionImages({
    media: undefined,
    coverPaths: ["cover-a.jpg", "cover-b.jpg"],
  });
  assert.equal(selected.representativePath, "cover-a.jpg");
  assert.deepEqual(selected.coverStack, ["cover-a.jpg", "cover-b.jpg"]);
}

const surfaces = [
  "src/app/e/[id]/page.tsx",
  "src/components/explore/ExploreExhibitionCard.tsx",
  "src/components/UserProfileContent.tsx",
  "src/components/studio/StudioPortfolioPanel.tsx",
  "src/components/SortableExhibitionRow.tsx",
  "src/components/feed/ExhibitionMemoryStrip.tsx",
  "src/app/my/exhibitions/page.tsx",
  "src/lib/feed/walk/loadPools.ts",
];

for (const rel of surfaces) {
  const source = read(rel);
  assert.match(source, /selectExhibitionImages\(/, `${rel} must use the shared selector`);
  assert.doesNotMatch(
    source,
    /cover_image_paths\s*\?\.\s*\[0\]/,
    `${rel} must not take the first saved cover itself`
  );
  assert.doesNotMatch(
    source,
    /cover_image_paths\s*\?\?\s*\[\]\)\s*\[0\]/,
    `${rel} must not take the first saved cover itself`
  );
}

const detail = read("src/app/e/[id]/page.tsx");
assert.match(detail, /exhibitionImages\.representativePaths/);
assert.match(detail, /exhibitionImages\.installationPhotos/);
assert.doesNotMatch(detail, /mediaBuckets\.flatMap/);

const pools = read("src/lib/feed/walk/loadPools.ts");
assert.match(pools, /representativePath/);
assert.match(read("src/lib/feed/walk/assemble.ts"), /coverPath: exhibition\.coverPath/);
const walkCard = read("src/components/feed/walk/WalkModules.tsx");
assert.match(walkCard, /exhibition\.coverPath/);
assert.doesNotMatch(walkCard, /cover_image_paths/);
assert.doesNotMatch(walkCard, /selectExhibitionImages/);

console.log("exhibition image selection ok");
