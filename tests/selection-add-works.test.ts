/**
 * Selection bulk add: skip works already saved, append in grid order
 * after the current last position, reject an empty pick, and reject a
 * caller who does not own or edit the selection.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();

(async () => {
  const {
    decideSelectionAppend,
    isSelectionWriteForbidden,
    isUniqueArtworkConflict,
    selectionAppendAllowed,
  } = await import("../src/lib/shortlists/appendArtworks");
  const { messages } = await import("../src/lib/i18n/messages");

  const owner = {
    actorId: "owner",
    ownerId: "owner",
    editorIds: [] as string[],
    actingAsOwner: false,
  };

  assert.equal(messages.ko["boards.addWorks.open"], "작품 추가");
  assert.equal(messages.ko["boards.addWorks.searchLabel"], "아티스트 검색");
  assert.equal(messages.ko["boards.addWorks.saved"], "담김");
  assert.equal(messages.ko["boards.addWorks.addCount"], "{n}점 담기");
  assert.equal(messages.en["boards.addWorks.open"], "Add works");
  assert.equal(messages.en["boards.addWorks.saved"], "Added");
  assert.equal(messages.en["boards.addWorks.addCount"], "Add {n}");

  assert.equal(selectionAppendAllowed(owner), true);
  assert.equal(
    selectionAppendAllowed({ ...owner, actorId: "editor", editorIds: ["editor"] }),
    true,
  );
  assert.equal(
    selectionAppendAllowed({ ...owner, actorId: "delegate", actingAsOwner: true }),
    true,
  );
  assert.equal(
    selectionAppendAllowed({ ...owner, actorId: null, actingAsOwner: true }),
    false,
  );
  assert.equal(
    selectionAppendAllowed({ ...owner, actorId: "stranger" }),
    false,
  );
  assert.equal(
    selectionAppendAllowed({ ...owner, actorId: "viewer", editorIds: [] }),
    false,
  );

  // Nothing checked.
  {
    const decision = decideSelectionAppend({
      access: owner,
      existing: [{ artworkId: "a", position: 0 }],
      requestedIds: [],
    });
    assert.equal(decision.ok, false);
    if (!decision.ok) assert.equal(decision.reason, "empty");
  }
  {
    const decision = decideSelectionAppend({
      access: owner,
      existing: [],
      requestedIds: ["", "  "],
    });
    assert.equal(decision.ok, false);
    if (!decision.ok) assert.equal(decision.reason, "empty");
  }

  // A stranger is rejected before any row is planned.
  {
    const decision = decideSelectionAppend({
      access: { actorId: "stranger", ownerId: "owner", editorIds: [], actingAsOwner: false },
      existing: [{ artworkId: "a", position: 0 }],
      requestedIds: ["c", "d"],
    });
    assert.equal(decision.ok, false);
    if (!decision.ok) {
      assert.equal(decision.reason, "forbidden");
      assert.deepEqual(decision.skippedIds, []);
    }
  }
  {
    const decision = decideSelectionAppend({
      access: { actorId: "stranger", ownerId: "owner", editorIds: [], actingAsOwner: false },
      existing: [],
      requestedIds: [],
    });
    assert.equal(decision.ok, false);
    if (!decision.ok) assert.equal(decision.reason, "forbidden");
  }

  // Already saved works drop out. The rest keep grid order and sit
  // after the current maximum, including when every saved row is 0.
  {
    const decision = decideSelectionAppend({
      access: owner,
      existing: [
        { artworkId: "a", position: 0 },
        { artworkId: "b", position: 0 },
      ],
      requestedIds: ["c", "a", "c", "d", "b", "e"],
    });
    assert.equal(decision.ok, true);
    if (decision.ok) {
      assert.deepEqual(
        decision.rows.map((row) => row.artworkId),
        ["c", "d", "e"],
      );
      assert.deepEqual(
        decision.rows.map((row) => row.position),
        [1, 2, 3],
      );
      assert.deepEqual(decision.skippedIds, ["a", "b"]);
      assert.ok(decision.rows.every((row) => row.position > 0));
    }
  }

  // A higher existing position stays the end. New rows do not reuse it.
  {
    const decision = decideSelectionAppend({
      access: owner,
      existing: [
        { artworkId: "a", position: 0 },
        { artworkId: "b", position: 4 },
        { artworkId: null, position: 2 },
      ],
      requestedIds: ["c", "b", "d"],
    });
    assert.equal(decision.ok, true);
    if (decision.ok) {
      assert.deepEqual(
        decision.rows.map((row) => [row.artworkId, row.position]),
        [
          ["c", 5],
          ["d", 6],
        ],
      );
    }
  }

  // Second batch continues after the first.
  {
    const first = decideSelectionAppend({
      access: owner,
      existing: [],
      requestedIds: ["a", "b"],
    });
    assert.equal(first.ok, true);
    if (!first.ok) return;
    assert.deepEqual(
      first.rows.map((row) => row.position),
      [0, 1],
    );
    const second = decideSelectionAppend({
      access: owner,
      existing: first.rows.map((row) => ({ artworkId: row.artworkId, position: row.position })),
      requestedIds: ["b", "c"],
    });
    assert.equal(second.ok, true);
    if (second.ok) {
      assert.deepEqual(second.rows, [{ artworkId: "c", position: 2 }]);
      assert.deepEqual(second.skippedIds, ["b"]);
    }
  }

  // Every requested work is already in the selection.
  {
    const decision = decideSelectionAppend({
      access: owner,
      existing: [{ artworkId: "a", position: 3 }],
      requestedIds: ["a", "a"],
    });
    assert.equal(decision.ok, false);
    if (!decision.ok) {
      assert.equal(decision.reason, "already");
      assert.deepEqual(decision.skippedIds, ["a"]);
    }
  }

  assert.equal(isUniqueArtworkConflict({ code: "23505" }), true);
  assert.equal(
    isUniqueArtworkConflict({ message: 'duplicate key value violates unique constraint "uq_shortlist_artwork"' }),
    true,
  );
  assert.equal(isUniqueArtworkConflict({ code: "42501" }), false);
  assert.equal(
    isSelectionWriteForbidden({ message: "new row violates row-level security policy" }),
    true,
  );
  assert.equal(isSelectionWriteForbidden({ code: "42501" }), true);
  assert.equal(isSelectionWriteForbidden({ code: "23505" }), false);

  const sql = readFileSync(join(root, "supabase/migrations/p0_wave2_differentiation.sql"), "utf8");
  assert.ok(sql.includes("CREATE UNIQUE INDEX IF NOT EXISTS uq_shortlist_artwork"));
  assert.ok(sql.includes('CREATE POLICY "shortlist_items_owner"'));
  assert.ok(
    sql.includes(
      "WITH CHECK (EXISTS (SELECT 1 FROM shortlists s WHERE s.id = shortlist_id AND s.owner_id = auth.uid()))",
    ),
  );

  const lib = readFileSync(join(root, "src/lib/supabase/shortlists.ts"), "utf8");
  assert.ok(lib.includes("decideSelectionAppend"));
  assert.ok(lib.includes("isUniqueArtworkConflict"));
  const single = lib.slice(lib.indexOf("export async function addArtworkToShortlist"));
  assert.ok(single.includes("addArtworksToShortlist"));

  const ui = readFileSync(join(root, "src/components/board/SelectionAddWorks.tsx"), "utf8");
  assert.equal(ui.includes("router.push"), false);
  assert.ok(ui.includes('roles: ["artist"]'));
  assert.ok(ui.includes("listPublicArtworksByArtistId"));
  assert.ok(ui.includes("applyProfileOrdering"));
  assert.ok(ui.includes("boards.addWorks.saved"));

  const page = readFileSync(join(root, "src/app/my/shortlists/[id]/page.tsx"), "utf8");
  assert.ok(page.includes("<SelectionAddWorks"));
  assert.ok(page.includes("reloadItems"));

  console.log("selection-add-works: ok");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
