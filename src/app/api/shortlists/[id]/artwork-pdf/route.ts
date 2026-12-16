import { createHash } from "crypto";
import { NextResponse } from "next/server";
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
  footerPhrase,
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
import { SELECTION_PDF_MAX_WORKS, printPlacementEnlarge } from "@/lib/selectionPdf/imageTargets";
import { loadSelectionPrintImages } from "@/lib/selectionPdf/images";
import { normalizePdfSections, printedThemeName, themeLabels, type PdfSection } from "@/lib/shortlists/arrange";
import { resolveArtworkIds, revisionPayload } from "@/lib/selectionPdf/order";
import { renderSelectionPdf, SelectionImageError, type SelectionPdfPageInput } from "@/lib/selectionPdf/render";
import { readFile } from "fs/promises";
import path from "path";

export const runtime = "nodejs";
export const maxDuration = 300;

const MAX_WORKS = SELECTION_PDF_MAX_WORKS;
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

function missingThemeColumn(error: { message?: string; code?: string } | null): boolean {
  const message = error?.message ?? "";
  return error?.code === "42703" || error?.code === "PGRST204" || message.includes("theme_id");
}

async function fetchItemPage(
  supabase: SupabaseClient,
  shortlistId: string,
  from: number,
  withTheme: boolean,
) {
  if (withTheme) {
    return supabase
      .from("shortlist_items")
      .select("artwork_id, exhibition_id, position, created_at, theme_id")
      .eq("shortlist_id", shortlistId)
      .order("position", { ascending: true })
      .order("created_at", { ascending: true })
      .range(from, from + PAGE - 1);
  }
  return supabase
    .from("shortlist_items")
    .select("artwork_id, exhibition_id, position, created_at")
    .eq("shortlist_id", shortlistId)
    .order("position", { ascending: true })
    .order("created_at", { ascending: true })
    .range(from, from + PAGE - 1);
}

async function loadItems(supabase: SupabaseClient, shortlistId: string): Promise<RawSelectionItem[]> {
  const all: RawSelectionItem[] = [];
  let withTheme = true;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await fetchItemPage(supabase, shortlistId, from, withTheme);
    if (error) {
      if (from === 0 && withTheme && missingThemeColumn(error)) {
        withTheme = false;
        from = -PAGE;
        continue;
      }
      throw new Error("items");
    }
    const rows = (data ?? []) as {
      artwork_id: string | null;
      exhibition_id: string | null;
      position: number | null;
      created_at: string | null;
      theme_id?: string | null;
    }[];
    for (const row of rows) {
      all.push({
        artworkId: row.artwork_id,
        exhibitionId: row.exhibition_id,
        position: row.position ?? 0,
        createdAt: row.created_at ?? "",
        themeId: row.theme_id ?? null,
      });
    }
    if (rows.length < PAGE) break;
  }
  return all;
}

async function loadThemes(
  supabase: SupabaseClient,
  shortlistId: string,
): Promise<{ id: string; name: string; position: number }[]> {
  const { data, error } = await supabase
    .from("shortlist_themes")
    .select("id, name, position")
    .eq("shortlist_id", shortlistId)
    .order("position", { ascending: true });
  if (error || !data) return [];
  return (data as { id: string; name: string | null; position: number | null }[]).map((row) => ({
    id: row.id,
    name: (row.name ?? "").trim(),
    position: row.position ?? 0,
  }));
}

function readSections(value: unknown): { title: string | null; ids: string[] }[] | null {
  if (!Array.isArray(value)) return null;
  const sections: { title: string | null; ids: string[] }[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const record = raw as { title?: unknown; ids?: unknown };
    const ids = Array.isArray(record.ids) ? record.ids.filter((id): id is string => typeof id === "string") : [];
    sections.push({
      title: typeof record.title === "string" ? record.title : null,
      ids,
    });
  }
  return sections;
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
    const profiles = new Map<string, { ko: string | null; en: string | null; handle: string | null }>();
    if (artistIds.length > 0) {
      const { data: people, error: peopleError } = await supabase
        .from("profiles")
        .select("id, username, display_name, display_name_ko, display_name_en")
        .in("id", artistIds);
      if (peopleError) throw new Error("profiles");
      for (const person of (people ?? []) as {
        id: string;
        username: string | null;
        display_name: string | null;
        display_name_ko: string | null;
        display_name_en: string | null;
      }[]) {
        profiles.set(person.id, {
          ko: person.display_name_ko || (person.display_name && /[가-힣]/.test(person.display_name) ? person.display_name : null),
          en: person.display_name_en || (person.display_name && !/[가-힣]/.test(person.display_name) ? person.display_name : null),
          handle: person.username,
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
        artistHandle: person?.handle ?? null,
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
    artistId: work.artistId,
    artistHandle: work.artistHandle,
    artistNameKo: work.artistKo,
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
  let themes: { id: string; name: string; position: number }[] = [];
  try {
    items = await loadItems(auth.supabase, id);
    themes = await loadThemes(auth.supabase, id);
  } catch {
    return NextResponse.json({ ok: false, error: "items" }, { status: 500 });
  }
  const selection = orderedSelection(items, themes);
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
      themes: themes.map((theme) => ({ id: theme.id, name: theme.name, position: theme.position })),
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
          themeId: items.find((item) => item.artworkId === work.id)?.themeId ?? null,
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
  const allowed = new Set(selection.artworkIds);
  const requestedSections = readSections(body.sections);
  const sections: PdfSection[] | null = requestedSections
    ? normalizePdfSections(requestedSections, allowed)
    : null;
  const sectionIds = sections?.flatMap((section) => section.ids) ?? [];
  const chosenIds = sectionIds.length > 0 ? sectionIds : resolved.ids;
  if (chosenIds.length === 0) {
    return NextResponse.json({ ok: false, error: "empty" }, { status: 400 });
  }
  const labels = sections ? themeLabels(sections) : null;
  const showThemes = body.showThemes === true;
  const chosen = chosenIds.map((artworkId) => works.find((work) => work.id === artworkId)!);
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
        send({ type: "progress", done: 0, total: chosen.length });
        const loaded = await loadSelectionPrintImages(
          chosen,
          paper,
          async ({ path: objectPath, transform, signal }) => {
            const { data, error } = await auth.supabase.storage.from("artworks").download(
              objectPath,
              { transform },
              { signal },
            );
            if (error || !data) throw new Error("image");
            return new Uint8Array(await data.arrayBuffer());
          },
          {
            onProgress: (done, total, id) => {
              const work = chosen.find((row) => row.id === id);
              send({ type: "progress", done, total, id, title: work?.title });
            },
          },
        );
        if (!loaded.ok) {
          const work = chosen.find((row) => row.id === loaded.id);
          send({ type: "error", code: "image", id: loaded.id, title: work?.title });
          controller.close();
          return;
        }
        const pages: SelectionPdfPageInput[] = chosen.map((work, index) => {
          const plate = loaded.images[index];
          const printed = printPrice({
            shareable: shareableOf(work),
            includeKrw,
            fx: note,
            issueUsd: issuedUsd(shareableOf(work), issueRaw[work.id], allow.get(work.id) === true),
            allowIssuePrice: allow.get(work.id) === true,
          });
          return {
            ...pageInput(
              work,
              patches[work.id],
              printed.text,
              printed.fx?.line1 ?? null,
              printed.fx?.line2 ?? null,
              printPlacementEnlarge(enlarge.has(work.id), plate.width, plate.height, paper),
              plate.bytes,
            ),
            themeName: printedThemeName(showThemes, labels?.get(work.id)),
          };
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
          footerText: Object.prototype.hasOwnProperty.call(body, "footerText")
            ? footerPhrase(asText(body.footerText) ?? "")
            : undefined,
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

