import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { assembleWalk } from "@/lib/feed/walk/assemble";
import { decodeCursor } from "@/lib/feed/walk/cursor";
import { loadWalkPools } from "@/lib/feed/walk/loadPools";
import type { Locale } from "@/lib/i18n/locale";

export const dynamic = "force-dynamic";

/**
 * One page of the main-feed walk. The client appends `modules` in order.
 * It does not choose or shuffle the scenario.
 */
export async function POST(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? "";
  if (!url || !anon) {
    return NextResponse.json({ scenario: null, modules: [], nextCursor: null }, { status: 503 });
  }

  let body: { cursor?: unknown; lane?: unknown; sort?: unknown; locale?: unknown } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    body = {};
  }

  const header = request.headers.get("authorization");
  const token = header?.match(/^Bearer\s+(\S+)$/i)?.[1] ?? null;
  const supabase = createClient(url, anon, {
    global: { headers: token ? { Authorization: `Bearer ${token}` } : {} },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  const sort = body.sort === "popular" ? "popular" : "latest";
  const locale: Locale = body.locale === "ko" ? "ko" : "en";
  const cursor = typeof body.cursor === "string" ? decodeCursor(body.cursor) : null;

  const started = Date.now();
  const userIdPromise = token
    ? supabase.auth.getUser(token).then(({ data, error }) => (!error && data.user?.id ? data.user.id : null))
    : Promise.resolve<string | null>(null);
  const { viewer, pools, timing, lane } = await loadWalkPools(supabase, {
    userIdPromise,
    requestedLane: body.lane,
    sort,
    locale,
    cursor,
  });
  const loadedAt = Date.now();
  const page = assembleWalk({ lane, viewer, pools, cursor });
  const assembleMs = Date.now() - loadedAt;
  const loadMs = loadedAt - started;
  const totalMs = loadMs + assembleMs;
  console.info(
    `[feed.walk] lane=${lane} off=${cursor?.off ?? 0} loadMs=${loadMs} assembleMs=${assembleMs} totalMs=${totalMs} scenario=${page.scenario ?? "none"} modules=${page.modules.length} waves=${timing.waves.join("+") || "-"} skipped=${timing.skipped.join(",") || "-"}`
  );
  return NextResponse.json({ ...page, lane }, {
    headers: {
      "cache-control": "no-store",
      "server-timing": `load;dur=${loadMs}, assemble;dur=${assembleMs}, total;dur=${totalMs}`,
    },
  });
}
