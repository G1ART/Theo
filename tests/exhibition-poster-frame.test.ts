/**
 * Exhibition posters keep the file's ratio. The frame is not a gray
 * square, and a wider fallback view is not stretched into a poster.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  EXHIBITION_POSTER_SLOT_PX,
  fittedPosterSize,
} from "../src/lib/exhibitions/posterFrame";

const root = join(__dirname, "..");
const read = (rel: string) => readFileSync(join(root, rel), "utf8");

assert.equal(EXHIBITION_POSTER_SLOT_PX, 200);

// Portrait poster: full slot height, only its own width, nothing cropped.
{
  const box = fittedPosterSize(900, 1500);
  assert.ok(box);
  assert.equal(box.aspectRatio, "900 / 1500");
  assert.ok(Math.abs(box.height - 200) < 1e-9);
  assert.ok(Math.abs(box.width - 120) < 1e-9);
  assert.ok(Math.abs(box.width / box.height - 900 / 1500) < 1e-9);
}

// Fallback view that is wider than it is tall stays wide. It is not pulled into a portrait frame.
{
  const box = fittedPosterSize(1500, 900);
  assert.ok(box);
  assert.equal(box.aspectRatio, "1500 / 900");
  assert.ok(Math.abs(box.width - 200) < 1e-9);
  assert.ok(Math.abs(box.height - 120) < 1e-9);
}

// No reported size: do not invent a wide frame.
assert.equal(fittedPosterSize(0, 400), null);
assert.equal(fittedPosterSize(400, 0), null);
assert.equal(fittedPosterSize(Number.NaN, 400), null);

const frame = read("src/components/exhibitions/FittedExhibitionImage.tsx");
assert.match(frame, /fittedPosterSize\(img\.naturalWidth,\s*img\.naturalHeight/);
assert.match(frame, /aspectRatio: box\.aspectRatio/);
assert.match(frame, /sm:h-auto sm:w-auto sm:max-h-\[200px\] sm:max-w-\[200px\]/);
assert.match(frame, /h-auto w-full/);
assert.doesNotMatch(frame, /bg-zinc-|bg-neutral-|bg-gray-|bg-stone-/);
assert.doesNotMatch(frame, /object-cover|object-contain|aspect-square|aspect-\[/);

const card = read("src/components/feed/walk/WalkModules.tsx");
const from = card.indexOf("function ExhibitionCard");
const to = card.indexOf("function ExhibitionWorkThumbs");
assert.ok(from >= 0 && to > from);
const exhibition = card.slice(from, to);
assert.match(exhibition, /FittedExhibitionImage/);
assert.match(exhibition, /fitDesktopSlot/);
assert.doesNotMatch(exhibition, /SquareImage|bg-zinc-100|aspect-square|object-contain|object-cover/);

console.log("exhibition poster frame ok");
