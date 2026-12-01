import { createHash } from "crypto";
import { NextResponse } from "next/server";
import sharp from "sharp";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  canDownloadArtwork,
  isUuid,
  type DownloadActor,
} from "@/lib/download/access";
import { requireUserFromRequest } from "@/lib/websiteImport/supabaseServer";
import {
  orderedSelection,
  planWork,
  type ArtworkSource,
  type PlanWork,
  type RawSelectionItem,
} from "@/lib/selectionPdf/assemble";
import {
  artistLine,
  httpUrl,
  mediumLine,
  selectionPdfFilename,
} from "@/lib/selectionPdf/caption";
import {
  fxNote,
  issuedUsd,
  loadFxSnapshot,
  printPrice,
  type ShareablePrice,
} from "@/lib/selectionPdf/money";
import { resolveArtworkIds, revisionPayload } from "@/lib/selectionPdf/order";
import { renderSelectionPdf, SelectionImageError, type SelectionPdfPageInput } from "@/lib/selectionPdf/render";
import { readFile } from "fs/promises";
import path from "path";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_WORKS = 200;
const PAGE = 200;

type CaptionPatch = {
  mediumKo?: string;
  mediumEn?: string;
  artistKo?: string;
  artistEn?: string;
  dimensions?: string;
};

let assetsPromise: Promise<{ regular: Uint8Array; medium: Uint8Array; logo: Uint8Array }> | null = null;

function assets() {
  if (!assetsPromise) {
    const root = process.cwd();
    assetsPromise = Promise.all([
      readFile(path.join(root, "src/lib/selectionPdf/fonts/NotoSansKR-Regular.ttf")),
      readFile(path.join(root, "src/lib/selectionPdf/fonts/NotoSansKR-Medium.ttf")),
      readFile(path.join(root, "public/theo-logo.png")),
    ]).then(([regular, medium, logo]) => ({
      regular: new Uint8Array(regular),
      medium: new Uint8Array(medium),
      logo: new Uint8Array(logo),
    }));
  }
  return assetsPromise;
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function asText(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function revisionOf(works: readonly PlanWork[]): string {
  return createHash("sha256").update(revisionPayload(works)).digest("hex");
}

async function loadItems(supabase: SupabaseClient, shortlistId: string): Promise<RawSelectionItem[]> {
  const all: RawSelectionItem[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("shortlist_items")
      .select("artwork_id, exhibition_id, position, created_at")
      .eq("shortlist_id", shortlistId)
      .order("position", { ascending: true })
      .order("created_at", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error("items");
    const rows = data ?? [];
    for (const row of rows as {
      artwork_id: string | null;
      exhibition_id: string | null;
      position: number | null;
      created_at: string | null;
    }[]) {
      all.push({
        artworkId: row.artwork_id,
        exhibitionId: row.exhibition_id,
        position: row.position ?? 0,
        createdAt: row.created_at ?? "",
      });
    }
    if (rows.length < PAGE) break;
  }
  return all;
}

async function loadSources(supabase: SupabaseClient, ids: string[]): Promise<Map<string, ArtworkSource>> {
  const out = new Map<string, ArtworkSource>();
  for (let i = 0; i < ids.length; i += 80) {
    const slice = ids.slice(i, i + 80);
    const [{ data: cards, error: cardError }, { data: images, error: imageError }] = await Promise.all([
      supabase
        .from("artwork_cards")
        .select(
          "id, title, title_ko, title_en, year, medium, medium_ko, medium_en, size, size_unit, width_cm, height_cm, depth_cm, dims_confirmed_at, visibility, artist_id, viewer_fields",
        )
        .in("id", slice),
      supabase
        .from("artwork_images")
        .select("artwork_id, storage_path, sort_order, original_storage_path")
        .in("artwork_id", slice),
    ]);
    if (cardError || imageError) throw new Error("artworks");
    const imagesById = new Map<string, ArtworkSource["images"][number][]>();
    for (const image of (images ?? []) as {
      artwork_id: string;
      storage_path: string | null;
      sort_order: number | null;
      original_storage_path: string | null;
    }[]) {
      const list = imagesById.get(image.artwork_id) ?? [];
      list.push(image);
      imagesById.set(image.artwork_id, list);
    }
    const artistIds = [
      ...new Set(
        ((cards ?? []) as { artist_id: string | null }[])
          .map((row) => row.artist_id)
          .filter((id): id is string => !!id),
      ),
    ];
    const profiles = new Map<string, { ko: string | null; en: string | null }>();
    if (artistIds.length > 0) {
      const { data: people, error: peopleError } = await supabase
        .from("profiles")
        .select("id, display_name, display_name_ko, display_name_en")
        .in("id", artistIds);
      if (peopleError) throw new Error("profiles");
      for (const person of (people ?? []) as {
        id: string;
        display_name: string | null;
        display_name_ko: string | null;
        display_name_en: string | null;
      }[]) {
        profiles.set(person.id, {
          ko: person.display_name_ko || (person.display_name && /[가-힣]/.test(person.display_name) ? person.display_name : null),
          en: person.display_name_en || (person.display_name && !/[가-힣]/.test(person.display_name) ? person.display_name : null),
        });
      }
    }
    for (const card of (cards ?? []) as Record<string, unknown>[]) {
      const id = String(card.id);
      const artistId = asText(card.artist_id);
      const person = artistId ? profiles.get(artistId) : undefined;
      out.set(id, {
        id,
        title: asText(card.title),
        titleKo: asText(card.title_ko),
        titleEn: asText(card.title_en),
        year: card.year,
        medium: asText(card.medium),
        mediumKo: asText(card.medium_ko),
        mediumEn: asText(card.medium_en),
        size: asText(card.size),
        sizeUnit: asText(card.size_unit),
        widthCm: asNumber(card.width_cm),
        heightCm: asNumber(card.height_cm),
        depthCm: asNumber(card.depth_cm),
        dimsConfirmedAt: asText(card.dims_confirmed_at),
        visibility: asText(card.visibility),
        artistId,
        viewerFields: card.viewer_fields,
        images: imagesById.get(id) ?? [],
        artistKo: person?.ko ?? null,
        artistEn: person?.en ?? null,
      });
    }
  }
  return out;
}

async function posterIds(supabase: SupabaseClient, workIds: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (workIds.length === 0) return map;
  const { data: links, error } = await supabase
    .from("exhibition_works")
    .select("work_id, exhibition_id")
    .in("work_id", workIds);
  if (error || !links?.length) return map;
  const exhibitionIds = [...new Set((links as { exhibition_id: string }[]).map((row) => row.exhibition_id))];
  const { data: projects, error: projectError } = await supabase
    .from("projects")
    .select("id, host_profile_id, curator_id, project_type")
    .in("id", exhibitionIds)
    .eq("project_type", "exhibition");
  if (projectError || !projects) return map;
  const byExhibition = new Map<string, string[]>();
  for (const project of projects as { id: string; host_profile_id: string | null; curator_id: string | null }[]) {
    byExhibition.set(project.id, [project.host_profile_id, project.curator_id].filter((id): id is string => !!id));
  }
  for (const link of links as { work_id: string; exhibition_id: string }[]) {
    const ids = byExhibition.get(link.exhibition_id);
    if (!ids) continue;
    map.set(link.work_id, [...(map.get(link.work_id) ?? []), ...ids]);
  }
  return map;
}

async function accountWriters(
  supabase: SupabaseClient,
  userId: string,
  actingAsProfileId: string | null,
): Promise<Set<string>> {
  if (!actingAsProfileId || actingAsProfileId === userId || !isUuid(actingAsProfileId)) return new Set();
  const { data, error } = await supabase.rpc("is_active_account_delegate_writer", {
    p_owner_profile_id: actingAsProfileId,
  });
  if (error || data !== true) return new Set();
  return new Set([actingAsProfileId]);
}

function shareableOf(work: PlanWork): ShareablePrice {
  if (work.shareable === "usd" && work.publicAmount != null) return { kind: "usd", usd: work.publicAmount };
  if (work.shareable === "krw" && work.publicAmount != null) return { kind: "krw", krw: work.publicAmount };
  if (work.shareable === "unsupported") return { kind: "unsupported" };
  return { kind: "blank" };
}

function pageInput(
  work: PlanWork,
  patch: CaptionPatch | undefined,
  priceText: string | null,
  fxLine1: string | null,
  fxLine2: string | null,
  enlarge: boolean,
  image: Uint8Array,
): SelectionPdfPageInput {
  const medium = mediumLine({
    mediumKo: work.mediumKo,
    mediumEn: work.mediumEn,
    overrideKo: patch?.mediumKo,
    overrideEn: patch?.mediumEn,
  });
  const artist = artistLine(patch?.artistKo ?? work.artistKo, patch?.artistEn ?? work.artistEn);
  const dimensionText = (patch?.dimensions ?? "").trim() || (work.dimensionUnclear ? "" : work.dimensions);
  return {
    id: work.id,
    title: work.title,
    yearLabel: work.yearLabel,
    artist: artist.text,
    medium: medium.text,
    dimensions: dimensionText,
    priceText,
    fxLine1,
    fxLine2,
    image: { bytes: image },
    enlarge,
    artworkHref: work.artworkHref,
  };
}

async function embeddable(bytes: Uint8Array): Promise<Uint8Array> {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8) return bytes;
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50) return bytes;
  const jpeg = await sharp(bytes).rotate().jpeg({ quality: 90 }).toBuffer();
  return new Uint8Array(jpeg);
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireUserFromRequest(req);
  if (!auth.ok) return auth.response;
  const { id } = await ctx.params;
  if (!isUuid(id)) return NextResponse.json({ ok: false, error: "invalid" }, { status: 400 });

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "invalid" }, { status: 400 });
  }

  const { data: shortlist, error: shortlistError } = await auth.supabase
    .from("shortlists")
    .select("id, owner_id, title")
    .eq("id", id)
    .maybeSingle();
  if (shortlistError || !shortlist) {
    return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
  }
  const ownerId = (shortlist as { owner_id: string }).owner_id;
  const selectionTitle = (shortlist as { title: string | null }).title ?? "";

  const { data: owner } = await auth.supabase
    .from("profiles")
    .select("display_name, display_name_ko, display_name_en, website")
    .eq("id", ownerId)
    .maybeSingle();
  const ownerRow = (owner ?? {}) as {
    display_name?: string | null;
    display_name_ko?: string | null;
    display_name_en?: string | null;
    website?: string | null;
  };
  const issuerKo =
    (ownerRow.display_name_ko ?? "").trim() ||
    ((ownerRow.display_name && /[가-힣]/.test(ownerRow.display_name) ? ownerRow.display_name : "") ?? "");
  const issuerEn =
    (ownerRow.display_name_en ?? "").trim() ||
    ((ownerRow.display_name && !/[가-힣]/.test(ownerRow.display_name) ? ownerRow.display_name : "") ?? "");

  let items: RawSelectionItem[];
  try {
    items = await loadItems(auth.supabase, id);
  } catch {
    return NextResponse.json({ ok: false, error: "items" }, { status: 500 });
  }
  const selection = orderedSelection(items);
  if (selection.artworkIds.length > MAX_WORKS) {
    return NextResponse.json({ ok: false, error: "too_many" }, { status: 400 });
  }
  let sources: Map<string, ArtworkSource>;
  try {
    sources = await loadSources(auth.supabase, selection.artworkIds);
  } catch {
    return NextResponse.json({ ok: false, error: "artworks" }, { status: 500 });
  }
  const works = selection.artworkIds.map((artworkId, index) =>
    planWork(sources.get(artworkId) ?? null, artworkId, index),
  );
  const revision = revisionOf(works);

  if (body.mode !== "pdf") {
    const actingAs = typeof body.actingAsProfileId === "string" ? body.actingAsProfileId : null;
    const actor: DownloadActor = {
      userId: auth.userId,
      actingAsProfileId: actingAs && isUuid(actingAs) ? actingAs : null,
      accountWriterFor: await accountWriters(auth.supabase, auth.userId, actingAs && isUuid(actingAs) ? actingAs : null),
    };
    const posters = await posterIds(
      auth.supabase,
      works.filter((work) => work.available).map((work) => work.id),
    );
    return NextResponse.json({
      ok: true,
      revision,
      exhibitionCount: selection.exhibitionCount,
      selectionTitle,
      issuer: { ko: issuerKo, en: issuerEn, website: httpUrl(ownerRow.website) },
      works: works.map((work) => {
        const source = sources.get(work.id);
        const canSetIssuePrice =
          !!source &&
          canDownloadArtwork(actor, {
            artistId: source.artistId,
            published: source.visibility === "public",
            exhibitionPosterIds: posters.get(work.id) ?? [],
          });
        return {
          id: work.id,
          selectionIndex: work.selectionIndex,
          available: work.available,
          title: work.title,
          year: work.year,
          yearLabel: work.yearLabel,
          artistKo: work.artistKo,
          artistEn: work.artistEn,
          artistLine: work.artistLine,
          artistMissing: work.artistMissing,
          mediumKo: work.mediumKo,
          mediumEn: work.mediumEn,
          medium: work.medium,
          mediumWarning: work.mediumWarning,
          dimensions: work.dimensions,
          dimensionRaw: work.dimensionRaw,
          dimensionUnclear: work.dimensionUnclear,
          areaCm2: work.areaCm2,
          hasImage: !!work.imagePath,
          artworkHref: work.artworkHref,
          shareable: work.shareable,
          publicAmount: work.publicAmount,
          canSetIssuePrice,
        };
      }),
    });
  }

  if (body.revision !== revision) {
    return NextResponse.json({ ok: false, error: "stale", revision }, { status: 409 });
  }
  const requested = Array.isArray(body.artworkIds) ? body.artworkIds.filter((item): item is string => typeof item === "string") : null;
  const resolved = resolveArtworkIds(selection.artworkIds, requested);
  if (resolved.foreign.length > 0) {
    return NextResponse.json({ ok: false, error: "foreign" }, { status: 400 });
  }
  if (resolved.ids.length === 0) {
    return NextResponse.json({ ok: false, error: "empty" }, { status: 400 });
  }
  const chosen = resolved.ids.map((artworkId) => works.find((work) => work.id === artworkId)!);
  const missing = chosen.filter((work) => !work.available || !work.imagePath);
  if (missing.length > 0) {
    return NextResponse.json({
      ok: false,
      error: "unavailable",
      ids: missing.map((work) => work.id),
    }, { status: 422 });
  }

  const paper = body.paper === "letter" ? "letter" : "a4";
  const includeKrw = body.includeKrw === true;
  const enlarge = new Set(Array.isArray(body.enlargeIds) ? body.enlargeIds.filter((item): item is string => typeof item === "string") : []);
  const patches = body.captions && typeof body.captions === "object" ? (body.captions as Record<string, CaptionPatch>) : {};
  const issueRaw = body.issuePrices && typeof body.issuePrices === "object" ? (body.issuePrices as Record<string, unknown>) : {};
  const actingAs = typeof body.actingAsProfileId === "string" && isUuid(body.actingAsProfileId) ? body.actingAsProfileId : null;
  const actor: DownloadActor = {
    userId: auth.userId,
    actingAsProfileId: actingAs,
    accountWriterFor: await accountWriters(auth.supabase, auth.userId, actingAs),
  };
  const posters = await posterIds(auth.supabase, chosen.map((work) => work.id));
  const allow = new Map<string, boolean>();
  for (const work of chosen) {
    const source = sources.get(work.id);
    allow.set(
      work.id,
      !!source &&
        canDownloadArtwork(actor, {
          artistId: source.artistId,
          published: source.visibility === "public",
          exhibitionPosterIds: posters.get(work.id) ?? [],
        }),
    );
  }

  const needsFx =
    includeKrw || chosen.some((work) => work.shareable === "krw");
  const zone = typeof body.timeZone === "string" ? body.timeZone : "Asia/Seoul";
  const fx = needsFx ? await loadFxSnapshot({ now: new Date(), timeZone: zone }) : null;
  const note = fx ? fxNote(fx) : null;

  const selectionKo = asText(body.selectionTitleKo)?.trim() || (/[가-힣]/.test(selectionTitle) ? selectionTitle : "");
  const selectionEn = asText(body.selectionTitleEn)?.trim() || (!/[가-힣]/.test(selectionTitle) ? selectionTitle : "");
  const filename = selectionPdfFilename(selectionKo || selectionEn || selectionTitle, paper);

  const stream = new ReadableStream({
    async start(controller) {
      const enc = new TextEncoder();
      const send = (value: unknown) => controller.enqueue(enc.encode(`${JSON.stringify(value)}\n`));
      try {
        const images = new Map<string, Uint8Array>();
        let done = 0;
        send({ type: "progress", done, total: chosen.length });
        const failed: { work: PlanWork | null } = { work: null };
        await pool(chosen, 4, async (work) => {
          if (failed.work) return;
          const { data, error } = await auth.supabase.storage.from("artworks").download(work.imagePath);
          if (error || !data) {
            failed.work = work;
            return;
          }
          images.set(work.id, await embeddable(new Uint8Array(await data.arrayBuffer())));
          done += 1;
          send({ type: "progress", done, total: chosen.length, id: work.id, title: work.title });
        });
        if (failed.work) {
          send({ type: "error", code: "image", id: failed.work.id, title: failed.work.title });
          controller.close();
          return;
        }
        const pages: SelectionPdfPageInput[] = chosen.map((work) => {
          const printed = printPrice({
            shareable: shareableOf(work),
            includeKrw,
            fx: note,
            issueUsd: issuedUsd(shareableOf(work), issueRaw[work.id], allow.get(work.id) === true),
            allowIssuePrice: allow.get(work.id) === true,
          });
          return pageInput(
            work,
            patches[work.id],
            printed.text,
            printed.fx?.line1 ?? null,
            printed.fx?.line2 ?? null,
            enlarge.has(work.id),
            images.get(work.id)!,
          );
        });
        const font = await assets();
        const rendered = await renderSelectionPdf({
          paper,
          selectionKo,
          selectionEn,
          issuerKo: asText(body.issuerNameKo)?.trim() || issuerKo,
          issuerEn: asText(body.issuerNameEn)?.trim() || issuerEn,
          issuerUrl: httpUrl(ownerRow.website),
          works: pages,
          regularFont: font.regular,
          mediumFont: font.medium,
          logoPng: font.logo,
          language: body.locale === "en" ? "en" : "ko",
        });
        send({
          type: "pdf",
          filename,
          pages: rendered.pages,
        });
        controller.enqueue(enc.encode("\n"));
        controller.enqueue(rendered.bytes);
        controller.close();
      } catch (error) {
        if (error instanceof SelectionImageError) {
          send({ type: "error", code: "image", id: error.workId });
        } else {
          send({ type: "error", code: "failed" });
        }
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson",
      "Cache-Control": "no-store",
    },
  });
}

async function pool<T>(items: readonly T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      await fn(items[index]);
    }
  });
  await Promise.all(workers);
}
