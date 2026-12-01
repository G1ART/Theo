// After a work is saved to a board, the popup closes itself in 2s.
// Revert, a manual close, and unmount cancel that. A failed save does not
// start it, and a second save replaces the timer instead of stacking one.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  SAVE_TO_BOARD_AUTO_CLOSE_MS,
  createSaveToBoardAutoClose,
  shouldArmSaveToBoardAutoClose,
} from "../src/lib/boards/saveToBoardAutoClose";

const ROOT = path.resolve(__dirname, "..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

assert.equal(SAVE_TO_BOARD_AUTO_CLOSE_MS, 2000);

assert.equal(shouldArmSaveToBoardAutoClose(true, 3, 3), true);
assert.equal(
  shouldArmSaveToBoardAutoClose(false, 3, 3),
  false,
  "a failed save or a revert does not arm",
);
assert.equal(
  shouldArmSaveToBoardAutoClose(true, 3, 4),
  false,
  "close or unmount bumps the session, so a late save must not arm",
);

type Task = { id: number; at: number; fn: () => void };

function fakeClock() {
  let now = 0;
  let next = 1;
  const queue: Task[] = [];
  return {
    schedule(fn: () => void, ms: number) {
      const id = next++;
      queue.push({ id, at: now + ms, fn });
      return id;
    },
    cancel(id: unknown) {
      const index = queue.findIndex((task) => task.id === id);
      if (index >= 0) queue.splice(index, 1);
    },
    advance(ms: number) {
      now += ms;
      const due = queue
        .filter((task) => task.at <= now)
        .sort((a, b) => a.at - b.at || a.id - b.id);
      for (const task of due) {
        const index = queue.indexOf(task);
        if (index < 0) continue;
        queue.splice(index, 1);
        task.fn();
      }
    },
    pending() {
      return queue.length;
    },
  };
}

{
  let delay = 0;
  const timer = createSaveToBoardAutoClose(
    undefined,
    (_fn, ms) => {
      delay = ms;
      return 1;
    },
    () => {},
  );
  timer.arm(() => {});
  assert.equal(delay, 2000);
}

{
  const clock = fakeClock();
  const timer = createSaveToBoardAutoClose(SAVE_TO_BOARD_AUTO_CLOSE_MS, clock.schedule, clock.cancel);
  let closes = 0;
  timer.arm(() => {
    closes += 1;
  });
  clock.advance(1999);
  assert.equal(closes, 0);
  assert.equal(clock.pending(), 1);
  clock.advance(1);
  assert.equal(closes, 1);
  assert.equal(clock.pending(), 0);
  clock.advance(5000);
  assert.equal(closes, 1, "the close runs once");
}

{
  const clock = fakeClock();
  const timer = createSaveToBoardAutoClose(2000, clock.schedule, clock.cancel);
  let closes = 0;
  timer.arm(() => {
    closes += 1;
  });
  clock.advance(1500);
  timer.arm(() => {
    closes += 1;
  });
  assert.equal(clock.pending(), 1, "a second save replaces the timer");
  clock.advance(1999);
  assert.equal(closes, 0);
  clock.advance(1);
  assert.equal(closes, 1);
}

{
  const clock = fakeClock();
  const timer = createSaveToBoardAutoClose(2000, clock.schedule, clock.cancel);
  let closes = 0;
  timer.arm(() => {
    closes += 1;
  });
  timer.clear();
  clock.advance(5000);
  assert.equal(closes, 0, "revert, manual close, or unmount cancels the close");
  timer.clear();
  clock.advance(5000);
  assert.equal(closes, 0);
  timer.arm(() => {
    closes += 1;
  });
  clock.advance(2000);
  assert.equal(closes, 1, "a later save can arm again");
}

{
  // clearTimeout may not run; a stale callback must not close or drop the new timer.
  const fns: Array<() => void> = [];
  let id = 0;
  const timer = createSaveToBoardAutoClose(
    2000,
    (fn) => {
      fns.push(fn);
      return ++id;
    },
    () => {},
  );
  let closes = 0;
  timer.arm(() => {
    closes += 1;
  });
  timer.arm(() => {
    closes += 1;
  });
  fns[0]?.();
  assert.equal(closes, 0);
  fns[1]?.();
  assert.equal(closes, 1);
  fns[1]?.();
  assert.equal(closes, 1);
}

const modal = read("src/components/SaveToShortlistModal.tsx");
assert.match(modal, /createSaveToBoardAutoClose\(/);
assert.match(modal, /shouldArmSaveToBoardAutoClose/);
assert.equal((modal.match(/onClick=\{requestClose\}/g) ?? []).length, 3);
assert.equal((modal.match(/onClick=\{onClose\}/g) ?? []).length, 0);

const toggle = modal.slice(modal.indexOf("const handleToggle"), modal.indexOf("const handleCreate"));
const revertEnd = toggle.indexOf("} else {\n          let error");
assert.ok(revertEnd > toggle.indexOf("if (reverting)"));
const revertBranch = toggle.slice(toggle.indexOf("if (reverting)"), revertEnd);
assert.match(revertBranch, /removeArtworkFromShortlist/);
assert.equal(revertBranch.includes("armCloseAfterSave"), false, "revert only cancels; it does not arm");
assert.match(toggle, /autoCloseRef\.current\.clear\(\)/);
assert.match(toggle, /armCloseAfterSave\(session\)/);
const addElseAt = toggle.lastIndexOf("} else {");
const addFailure = toggle.slice(addElseAt, toggle.indexOf("boards.save.failed", addElseAt) + "boards.save.failed".length);
assert.match(addFailure, /boards\.save\.failed/);
assert.equal(addFailure.includes("armCloseAfterSave"), false, "a failed add does not arm");
assert.match(revertBranch, /t\("boards\.save\.failed"\)/);

const create = modal.slice(modal.indexOf("const handleCreate"));
assert.match(create, /autoCloseRef\.current\.clear\(\)/);
assert.match(create, /if \(added\) armCloseAfterSave\(session\)/);
assert.ok(
  create.indexOf('t("boards.createFailed")') < create.indexOf("armCloseAfterSave"),
  "a failed create returns before any auto-close",
);

const unmount = modal.slice(modal.indexOf("return () => {"), modal.indexOf("if (open) return"));
assert.match(unmount, /autoClose\.clear\(\)/);
assert.match(modal, /sessionRef\.current \+= 1/);

console.log("save-to-board-autoclose.test.ts: ok");
