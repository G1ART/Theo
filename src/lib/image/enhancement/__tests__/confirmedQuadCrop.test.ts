// The quad on the crop step is the quad the warp samples. A search
// band around that quad must not become the saved picture: that band
// is the wooden frame, and starting the copy at the buffer origin
// shifts the result up and left.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  bufferCornersForSourceQuad,
  cropRectFromCorners,
  orientedReadWindow,
} from "../cropWindow";
import { objectContainContentRect } from "../objectContainRect";
import { bufferToSource, fullFrame, planArtworkRectification, renderRectified } from "../rectifyArtwork";

const corners = [
  [0.22, 0.16],
  [0.78, 0.15],
  [0.8, 0.86],
  [0.2, 0.84],
] as const;
const srcW = 1000;
const srcH = 1500;

const crop = cropRectFromCorners(corners);
const window = orientedReadWindow(crop, srcW, srcH, 4096, 0.08);
const bufferCorners = bufferCornersForSourceQuad(corners, window);

for (let i = 0; i < 4; i += 1) {
  const back = bufferToSource(bufferCorners[i], {
    width: srcW,
    height: srcH,
    originX: window.readX,
    originY: window.readY,
    scaleX: window.scaleX,
    scaleY: window.scaleY,
  });
  assert.ok(Math.abs(back[0] - corners[i][0] * srcW) < 1e-6, `x ${i}`);
  assert.ok(Math.abs(back[1] - corners[i][1] * srcH) < 1e-6, `y ${i}`);
}

// The read starts before the quad. The quad itself must not sit on
// that origin, or the frame in the band is what gets copied.
assert.ok(window.readX < Math.min(...corners.map((p) => p[0] * srcW)) - 8);
assert.ok(window.readY < Math.min(...corners.map((p) => p[1] * srcH)) - 8);
assert.ok(bufferCorners[0][0] > 8 && bufferCorners[0][1] > 8);

const FRAME = [92, 58, 36] as const;
const ART = [186, 196, 120] as const;
const data = new Uint8ClampedArray(window.outW * window.outH * 4);
for (let i = 0; i < data.length; i += 4) {
  data[i] = FRAME[0];
  data[i + 1] = FRAME[1];
  data[i + 2] = FRAME[2];
  data[i + 3] = 255;
}
const x0 = Math.max(0, Math.floor(Math.min(...bufferCorners.map((p) => p[0])) - 4));
const y0 = Math.max(0, Math.floor(Math.min(...bufferCorners.map((p) => p[1])) - 4));
const x1 = Math.min(window.outW, Math.ceil(Math.max(...bufferCorners.map((p) => p[0])) + 4));
const y1 = Math.min(window.outH, Math.ceil(Math.max(...bufferCorners.map((p) => p[1])) + 4));
for (let y = y0; y < y1; y += 1) {
  for (let x = x0; x < x1; x += 1) {
    const i = (y * window.outW + x) * 4;
    data[i] = ART[0];
    data[i + 1] = ART[1];
    data[i + 2] = ART[2];
  }
}
// The band outside the quad is still the frame.
assert.equal(data[0], FRAME[0]);

const plan = planArtworkRectification({
  raster: { data, width: window.outW, height: window.outH },
  corners: bufferCorners,
  frame: fullFrame(window.outW, window.outH),
  mode: "auto",
  aspectSource: "estimated",
  longEdge: Math.max(window.outW, window.outH),
});
const out = renderRectified(
  { data, width: window.outW, height: window.outH },
  plan,
  fullFrame(window.outW, window.outH),
);
const cornerPx = (out.data[0] << 16) + (out.data[1] << 8) + out.data[2];
const artPx = (ART[0] << 16) + (ART[1] << 8) + ART[2];
const framePx = (FRAME[0] << 16) + (FRAME[1] << 8) + FRAME[2];
assert.equal(cornerPx, artPx, "output origin is the confirmed quad, not the frame band");
assert.notEqual(cornerPx, framePx);
const mid = ((Math.floor(out.height / 2) * out.width + Math.floor(out.width / 2)) * 4);
assert.equal(out.data[mid], ART[0]);
assert.equal(out.data[mid + 1], ART[1]);

// Letterbox: a portrait photo in a wide slot. The center of the image
// is the center of the painted rect, not the center of the element.
{
  const box = { left: 0, top: 0, width: 400, height: 200 };
  const content = objectContainContentRect(box, 1000, 1500);
  assert.ok(content.width < box.width);
  assert.equal(content.height, box.height);
  assert.ok(content.left > 0);
  const cx = content.left + content.width * 0.5;
  assert.ok(Math.abs(cx - box.width / 2) < 1e-6);
}
{
  const box = { left: 10, top: 20, width: 300, height: 450 };
  const content = objectContainContentRect(box, 1000, 1500);
  assert.equal(content.left, box.left);
  assert.equal(content.top, box.top);
  assert.equal(content.width, box.width);
  assert.equal(content.height, box.height);
}

const root = join(__dirname, "..", "..", "..", "..", "..");
const engine = readFileSync(join(root, "src/lib/image/enhancement/localFlatEngine.ts"), "utf8");
const editor = readFileSync(join(root, "src/components/upload/ImageStandardizeEditor.tsx"), "utf8");
assert.match(engine, /orientedReadWindow\(/);
assert.match(engine, /bufferCornersForSourceQuad\(/);
assert.match(engine, /drawImage\(/);
assert.doesNotMatch(engine, /createImageBitmap\(\s*(?:input\.file|file)\s*,\s*[^\s{]/);
const approve = editor.slice(
  editor.indexOf("const handleEnhanceApprove"),
  editor.indexOf("const handleEnhanceReject"),
);
assert.equal(approve.includes("detectArtworkQuad"), false);
assert.match(editor, /liveQuadRef\.current/);
assert.match(editor, /confirmedQuadRef\.current/);

console.log("confirmedQuadCrop.test.ts: ok");
