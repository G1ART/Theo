"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useActingAs } from "@/context/ActingAsContext";
import { stampBackFromHref } from "@/lib/artworkBack";
import { useT } from "@/lib/i18n/useT";
import { getArtworkImageUrl } from "@/lib/supabase/artworks";
import { supabase } from "@/lib/supabase/client";
import { SelectionArrangeList } from "@/components/board/SelectionArrangeList";
import { SelectionSortControl } from "@/components/board/SelectionSortControl";
import { pdfPrepLine, prepPriceText, SELECTION_FOOTER, selectionDisplayName } from "@/lib/selectionPdf/caption";
import { SELECTION_SCREEN_VARIANT } from "@/lib/selectionPdf/imageTargets";
import {
  sortKeyOf,
  stackSort,
  withoutSortKind,
  type SortCriterion,
  type SortKey,
  type SortKind,
} from "@/lib/selectionPdf/order";
import {
  orderSelectionItems,
  pdfArrangeCommit,
  pdfClickResult,
  pdfDisplayedOrder,
  pdfPageCount,
  pdfSections,
  sameIds,
  type Group,
} from "@/lib/shortlists/arrange";

type PlanWork = {
  id: string;
  selectionIndex: number;
  available: boolean;
  title: string;
  year: number | null;
  yearLabel: string;
  artistKo: string;
  artistEn: string;
  artistMissing: boolean;
  mediumKo: string;
  mediumEn: string;
  medium: string;
  mediumWarning: "conflict" | "sizeOnly" | "missing" | null;
  dimensions: string;
  dimensionRaw: string | null;
  dimensionUnclear: boolean;
  areaCm2: number | null;
  hasImage: boolean;
  themeId: string | null;
  shareable: "blank" | "usd" | "krw" | "unsupported";
  publicAmount: number | null;
  canSetIssuePrice: boolean;
};

type Plan = {
  revision: string;
  exhibitionCount: number;
  selectionTitle: string;
  issuer: { ko: string; en: string; website: string | null };
  themes?: { id: string; name: string; position: number }[];
  works: PlanWork[];
};

type PanelItem = {
  itemId: string;
  artworkId: string | null;
  title: string | null;
  imagePath: string | null;
  themeId: string | null;
  position: number;
  createdAt: string;
};

type CaptionDraft = {
  mediumKo: string;
  mediumEn: string;
  artistKo: string;
  artistEn: string;
  dimensions: string;
};

const PREP_META = "text-xs text-zinc-500";

const SORTS: SortKey[] = [
  "selection",
  "yearAsc",
  "yearDesc",
  "areaAsc",
  "areaDesc",
  "titleAsc",
  "titleDesc",
  "manual",
];

export function SelectionPdfPanel({
  shortlistId,
  items,
  themes = [],
  canEdit = false,
  onPersist,
  unthemedHidden = false,
  unthemedPinned = false,
}: {
  shortlistId: string;
  items: PanelItem[];
  themes?: { id: string; name: string; position: number }[];
  canEdit?: boolean;
  onPersist?: (groups: Group[], themeIds: string[]) => void;
  unthemedHidden?: boolean;
  unthemedPinned?: boolean;
}) {
  const { t, locale } = useT();
  const { actingAsProfileId } = useActingAs();
  const [open, setOpen] = useState(false);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [loading, setLoading] = useState(false);
  const [order, setOrder] = useState<string[]>([]);
  const [themeOf, setThemeOf] = useState<Record<string, string | null>>({});
  const [themeOrder, setThemeOrder] = useState<string[]>([]);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [sort, setSort] = useState<SortKey>("selection");
  const [sortStack, setSortStack] = useState<SortCriterion[]>([]);
  const sortRef = useRef(sort);
  sortRef.current = sort;
  const [paper, setPaper] = useState<"a4" | "letter">("a4");
  const [includeKrw, setIncludeKrw] = useState(false);
  const [showThemes, setShowThemes] = useState(false);
  const [selectionKo, setSelectionKo] = useState("");
  const [selectionEn, setSelectionEn] = useState("");
  const [issuerKo, setIssuerKo] = useState("");
  const [issuerEn, setIssuerEn] = useState("");
  const [footerText, setFooterText] = useState(SELECTION_FOOTER);
  const [captions, setCaptions] = useState<Record<string, CaptionDraft>>({});
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [enlarge, setEnlarge] = useState<Set<string>>(new Set());
  const [openCaption, setOpenCaption] = useState<string | null>(null);
  const [making, setMaking] = useState<{ done: number; total: number } | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [filename, setFilename] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pageNotes, setPageNotes] = useState<{ id: string; ppi: number; suggestEnlarge: boolean; tooTight: boolean }[]>([]);

  const thumbs = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const item of items) {
      if (item.artworkId) map.set(item.artworkId, item.imagePath);
    }
    return map;
  }, [items]);

  const loadPlan = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) {
      setLoading(false);
      setError(t("boards.pdf.failed"));
      return;
    }
    const res = await fetch(`/api/shortlists/${shortlistId}/artwork-pdf`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "plan", actingAsProfileId }),
    });
    const json = (await res.json()) as Plan & { ok?: boolean };
    setLoading(false);
    if (!res.ok || !json.revision) {
      setError(t("boards.pdf.failed"));
      return;
    }
    setPlan(json);
    setOrder(json.works.map((work) => work.id));
    setThemeOf(Object.fromEntries(json.works.map((work) => [work.id, work.themeId ?? null])));
    setThemeOrder([...(json.themes ?? [])].sort((a, b) => a.position - b.position).map((theme) => theme.id));
    setChecked(new Set(json.works.filter((work) => work.available && work.hasImage).map((work) => work.id)));
    const selectionTitle = selectionDisplayName(json.selectionTitle ?? "");
    setSelectionKo(/[가-힣]/.test(selectionTitle) ? selectionTitle : "");
    setSelectionEn(selectionTitle && !/[가-힣]/.test(selectionTitle) ? selectionTitle : "");
    setIssuerKo(selectionDisplayName(json.issuer.ko));
    setIssuerEn(selectionDisplayName(json.issuer.en));
    setSort("selection");
    setSortStack([]);
    setCaptions({});
    setPdfUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, [actingAsProfileId, shortlistId, t]);

  useEffect(() => {
    if (!open || plan) return;
    const frame = requestAnimationFrame(() => { void loadPlan(); });
    return () => cancelAnimationFrame(frame);
  }, [open, plan, loadPlan]);

  const byId = useMemo(() => new Map((plan?.works ?? []).map((work) => [work.id, work])), [plan]);
  const themeNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const theme of themes) names.set(theme.id, theme.name);
    for (const theme of plan?.themes ?? []) {
      if (!names.has(theme.id)) names.set(theme.id, theme.name);
    }
    return names;
  }, [plan, themes]);
  const savedKey = `${items.map((item) => `${item.itemId}:${item.themeId ?? ""}:${item.position}`).join("|")}#${themes
    .map((theme) => `${theme.id}:${theme.position}`)
    .join("|")}`;

  useEffect(() => {
    if (!plan) return;
    if (sortRef.current === "manual") {
      const incoming = [...themes].sort((a, b) => a.position - b.position).map((theme) => theme.id);
      setThemeOrder((prev) => {
        const kept = prev.filter((id) => incoming.includes(id));
        const extra = incoming.filter((id) => !kept.includes(id));
        const next = [...kept, ...extra];
        return sameIds(prev, next) ? prev : next;
      });
      return;
    }
    const allowed = new Set(plan.works.map((work) => work.id));
    const saved = savedArtworkState(items, themes, allowed);
    const displayed = pdfDisplayedOrder(saved, byId, sortStack);
    setOrder((prev) => (sameIds(prev, displayed.order) ? prev : displayed.order));
    setThemeOrder((prev) => (sameIds(prev, displayed.themeIds) ? prev : displayed.themeIds));
    setThemeOf((prev) => {
      const next = displayed.themeOf;
      const prevKeys = Object.keys(prev);
      const nextKeys = Object.keys(next);
      if (prevKeys.length === nextKeys.length && nextKeys.every((id) => prev[id] === next[id])) return prev;
      return next;
    });
  }, [byId, items, plan, savedKey, sort, sortStack, themes]);

  const selectedIds = order.filter((id) => checked.has(id));
  const themeList = themeOrder.flatMap((id) => {
    const name = themeNames.get(id);
    if (name == null) return [];
    const position = themes.find((theme) => theme.id === id)?.position
      ?? plan?.themes?.find((theme) => theme.id === id)?.position;
    return typeof position === "number" ? [{ id, name, position }] : [{ id, name }];
  });
  const themeMap = useMemo(() => new Map(Object.entries(themeOf)), [themeOf]);
  const sections = useMemo(
    () => pdfSections(selectedIds, themeMap, themeList),
    [selectedIds, themeList, themeMap],
  );
  const countLabel = t("boards.pdf.count")
    .replace("{n}", String(selectedIds.length))
    .replace("{pages}", String(pdfPageCount(sections)));

  const applySort = (next: SortKey) => {
    if (next === "selection" || next === "manual") {
      setSortStack([]);
      setSort(next);
      sortRef.current = next;
      return;
    }
    const nextStack = stackSort(sortStack, next);
    setSortStack(nextStack);
    setSort(next);
    sortRef.current = next;
  };

  const removePdfSort = (kind: SortKind) => {
    const nextStack = withoutSortKind(sortStack, kind);
    setSortStack(nextStack);
    if (nextStack.length === 0) {
      setSort("selection");
      sortRef.current = "selection";
      return;
    }
    const next = sortKeyOf(nextStack[nextStack.length - 1]);
    setSort(next);
    sortRef.current = next;
  };

  const arrangePdf = (nextGroups: Group[], nextThemeIds: string[]) => {
    const committed = pdfArrangeCommit(nextGroups, nextThemeIds, {
      showThemes,
      included: [...checked],
    });
    setSort(committed.sort);
    sortRef.current = committed.sort;
    setSortStack([]);
    setOrder(committed.order);
    setThemeOf(committed.themeOf);
    setThemeOrder(committed.themeIds);
    if (canEdit) onPersist?.(nextGroups, nextThemeIds);
  };

  const generate = async () => {
    if (!plan || selectedIds.length === 0) return;
    setMaking({ done: 0, total: selectedIds.length });
    setError(null);
    setPageNotes([]);
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) {
      setMaking(null);
      setError(t("boards.pdf.failed"));
      return;
    }
    const issuePrices: Record<string, number> = {};
    for (const [id, raw] of Object.entries(prices)) {
      const amount = Number(raw.replace(/,/g, ""));
      if (raw.trim() && Number.isFinite(amount)) issuePrices[id] = amount;
    }
    const captionBody: Record<string, CaptionDraft> = {};
    for (const [id, draft] of Object.entries(captions)) captionBody[id] = draft;
    const res = await fetch(`/api/shortlists/${shortlistId}/artwork-pdf`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "pdf",
        revision: plan.revision,
        artworkIds: sections.flatMap((section) => section.ids),
        sections: sections.map((section) => ({ title: section.title, ids: section.ids })),
        paper,
        includeKrw,
        showThemes,
        selectionTitleKo: selectionKo,
        selectionTitleEn: selectionEn,
        issuerNameKo: issuerKo,
        issuerNameEn: issuerEn,
        footerText,
        captions: captionBody,
        issuePrices,
        enlargeIds: [...enlarge],
        actingAsProfileId,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        locale,
      }),
    });
    if (res.status === 409) {
      setMaking(null);
      setPlan(null);
      setError(t("boards.pdf.stale"));
      void loadPlan();
      return;
    }
    if (!res.ok || !res.body) {
      setMaking(null);
      const json = (await res.json().catch(() => null)) as { error?: string; ids?: string[] } | null;
      setError(json?.error === "unavailable" ? t("boards.pdf.unavailable") : t("boards.pdf.failed"));
      return;
    }
    const reader = res.body.getReader();
    let buffer = new Uint8Array(0);
    let parsedTo = 0;
    let pdfAt = -1;
    const textOf = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
    while (true) {
      const step = await reader.read();
      if (step.value) {
        const next = new Uint8Array(buffer.length + step.value.length);
        next.set(buffer);
        next.set(step.value, buffer.length);
        buffer = next;
      }
      if (pdfAt < 0) {
        pdfAt = findPdf(buffer);
        const prefix = textOf(buffer.slice(0, pdfAt < 0 ? buffer.length : pdfAt));
        let cursor = parsedTo;
        while (true) {
          const nl = prefix.indexOf("\n", cursor);
          if (nl < 0) break;
          const line = prefix.slice(cursor, nl).trim();
          cursor = nl + 1;
          if (!line.startsWith("{")) continue;
          const event = JSON.parse(line) as {
            type?: string;
            done?: number;
            total?: number;
            code?: string;
            title?: string;
            filename?: string;
            pages?: { id: string; ppi: number; suggestEnlarge: boolean; tooTight: boolean }[];
          };
          if (event.type === "progress" && event.done != null && event.total != null) {
            setMaking({ done: event.done, total: event.total });
          }
          if (event.type === "error") {
            setError(event.code === "image"
              ? t("boards.pdf.imageFailed").replace("{title}", event.title || "")
              : t("boards.pdf.failed"));
          }
          if (event.type === "pdf") {
            setFilename(event.filename || "selection_A4.pdf");
            setPageNotes(event.pages ?? []);
          }
        }
        parsedTo = cursor;
      }
      if (step.done) break;
    }
    setMaking(null);
    if (pdfAt >= 0) {
      const bytes = buffer.slice(pdfAt);
      const blob = new Blob([bytes], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      setPdfUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
    }
  };

  const download = () => {
    if (!pdfUrl) return;
    const link = document.createElement("a");
    link.href = pdfUrl;
    link.download = filename || "selection_A4.pdf";
    link.click();
  };

  return (
    <div className="mb-6">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="rounded border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700 hover:bg-zinc-50"
      >
        {t("boards.pdf.open")}
      </button>
      {open && (
        <div className="mt-3 rounded-xl border border-zinc-200 bg-white p-4">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-zinc-900">{t("boards.pdf.title")}</p>
              <p className="mt-0.5 text-xs text-zinc-500">{t("boards.pdf.lead")}</p>
            </div>
            <button type="button" onClick={() => setOpen(false)} className="text-xs text-zinc-500 hover:text-zinc-800">
              {t("boards.pdf.close")}
            </button>
          </div>
          {loading || !plan ? (
            <p className="text-sm text-zinc-500">{t("common.loading")}</p>
          ) : (
            <>
              {plan.exhibitionCount > 0 && (
                <p className="mb-3 text-xs text-zinc-500">
                  {t("boards.pdf.exhibitions")
                    .replace("{artworks}", String(plan.works.length))
                    .replace("{exhibitions}", String(plan.exhibitionCount))}
                </p>
              )}
              <p className="mb-3 text-sm text-zinc-800">{selectedIds.length === 0 ? t("boards.pdf.empty") : countLabel}</p>
              <div className="mb-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setChecked(new Set(plan.works.filter((work) => work.available && work.hasImage).map((work) => work.id)))}
                  className="rounded border border-zinc-300 px-2 py-1 text-xs text-zinc-700"
                >
                  {t("boards.pdf.all")}
                </button>
                <button
                  type="button"
                  onClick={() => setChecked(new Set())}
                  className="rounded border border-zinc-300 px-2 py-1 text-xs text-zinc-700"
                >
                  {t("boards.pdf.pick")}
                </button>
                <SelectionSortControl
                  caption={t("boards.pdf.sort")}
                  criteria={sortStack.map((criterion) => ({
                    kind: criterion.kind,
                    label: t(`boards.pdf.sort.${sortKeyOf(criterion)}`),
                  }))}
                  emptyLabel={t(`boards.pdf.sort.${sort === "manual" ? "manual" : "selection"}`)}
                  addLabel={t("boards.pdf.sort.add")}
                  removeLabel={t("boards.pdf.sort.remove")}
                  options={SORTS.map((key) => ({
                    value: key,
                    label: t(`boards.pdf.sort.${key}`),
                  }))}
                  onChoose={(value) => applySort(value as SortKey)}
                  onRemove={(kind) => {
                    if (kind === "year" || kind === "area" || kind === "title") removePdfSort(kind);
                  }}
                  className="inline-flex flex-wrap items-center gap-1 text-xs text-zinc-600"
                  selectClassName="rounded border border-zinc-300 px-1 py-1"
                />
                <label className="flex items-center gap-1 text-xs text-zinc-600">
                  {t("boards.pdf.paper")}
                  <select value={paper} onChange={(event) => setPaper(event.target.value as "a4" | "letter")} className="rounded border border-zinc-300 px-1 py-1">
                    <option value="a4">{t("boards.pdf.paper.a4")}</option>
                    <option value="letter">{t("boards.pdf.paper.letter")}</option>
                  </select>
                </label>
                <label className="flex items-center gap-1 text-xs text-zinc-600">
                  <input type="checkbox" checked={includeKrw} onChange={(event) => setIncludeKrw(event.target.checked)} />
                  {t("boards.pdf.krw")}
                </label>
                <label className="flex items-center gap-1 text-xs text-zinc-600">
                  <input type="checkbox" checked={showThemes} onChange={(event) => setShowThemes(event.target.checked)} />
                  {t("boards.pdf.themes")}
                </label>
              </div>
              <div className="mb-3 grid gap-2 sm:grid-cols-2">
                <Field label={t("boards.pdf.selectionKo")} value={selectionKo} onChange={setSelectionKo} />
                <Field label={t("boards.pdf.selectionEn")} value={selectionEn} onChange={setSelectionEn} />
                <Field label={t("boards.pdf.issuerKo")} value={issuerKo} onChange={setIssuerKo} />
                <Field label={t("boards.pdf.issuerEn")} value={issuerEn} onChange={setIssuerEn} />
                <div className="sm:col-span-2">
                  <Field label={t("boards.pdf.footer")} value={footerText} onChange={setFooterText} />
                </div>
              </div>
              <div className="mb-3">
                <SelectionArrangeList
                  rows={order.flatMap((id) => {
                    const work = byId.get(id);
                    if (!work) return [];
                    const thumb = thumbs.get(id);
                    return [{
                      id,
                      title: work.title || t("boards.unavailableWork"),
                      imageUrl: thumb ? getArtworkImageUrl(thumb, SELECTION_SCREEN_VARIANT) : null,
                      themeId: themeOf[id] ?? null,
                    }];
                  })}
                  themes={themeList}
                  canEdit
                  countLabel={(count) => t("boards.theme.count").replace("{n}", String(count))}
                  noneLabel={t("boards.theme.none")}
                  unthemedHidden={unthemedHidden}
                  unthemedPinned={unthemedPinned}
                  deleteLabel={t("boards.theme.delete")}
                  collapseLabel={t("boards.theme.collapse")}
                  expandLabel={t("boards.theme.expand")}
                  upLabel={t("boards.pdf.up")}
                  downLabel={t("boards.pdf.down")}
                  onArrange={arrangePdf}
                  renderTitle={(row) => {
                    const view = pdfClickResult("view", {
                      included: [],
                      picked: [],
                      anchor: null,
                      flat: [],
                      id: row.id,
                    });
                    return (
                      <div className="flex min-w-0 items-center gap-2">
                        <p className="min-w-0 truncate text-sm text-zinc-900">{row.title}</p>
                        {view.href ? (
                          <Link
                            href={view.href}
                            draggable={false}
                            onPointerDown={(event) => event.stopPropagation()}
                            onClick={(event) => {
                              event.stopPropagation();
                              if (view.href) stampBackFromHref(view.href);
                            }}
                            className="shrink-0 text-xs text-zinc-400 hover:text-zinc-700"
                          >
                            {t("boards.arrange.view")}
                          </Link>
                        ) : null}
                      </div>
                    );
                  }}
                  renderLeading={(row) => {
                    const work = byId.get(row.id);
                    return (
                      <span
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={(event) => event.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          className="mt-1"
                          checked={checked.has(row.id)}
                          disabled={!work?.available || !work.hasImage}
                          onChange={(event) => {
                            const include = event.target.checked;
                            setChecked((prev) => new Set(pdfClickResult("inclusion", {
                              included: [...prev],
                              picked: [],
                              anchor: null,
                              flat: [],
                              id: row.id,
                              include,
                            }).included));
                          }}
                        />
                      </span>
                    );
                  }}
                  renderBody={(row) => {
                    const work = byId.get(row.id);
                    if (!work) return null;
                    const note = pageNotes.find((page) => page.id === row.id);
                    const draft = captions[row.id];
                    return (
                      <>
                        <p className={PREP_META}>
                          {pdfPrepLine({
                            year: work.yearLabel || t("boards.pdf.yearUnknown"),
                            size: prepSize(work, draft, t("boards.pdf.dimUnclear")),
                            medium: prepMedium(work, draft, locale),
                            price: prepPriceText({
                              shareable: work.shareable,
                              publicAmount: work.publicAmount,
                              typed: prices[row.id],
                              canType: work.canSetIssuePrice,
                            }),
                          })}
                        </p>
                        {!work.available || !work.hasImage ? <p className="text-xs text-red-600">{t("boards.pdf.unavailable")}</p> : null}
                        {work.mediumWarning === "conflict" ? <p className="text-xs text-amber-700">{t("boards.pdf.conflict")}</p> : null}
                        {work.shareable === "unsupported" ? <p className="text-xs text-zinc-400">{t("boards.pdf.gated")}</p> : null}
                        {note?.tooTight ? <p className="text-xs text-amber-700">{t("boards.pdf.longCaption")}</p> : null}
                        {note?.suggestEnlarge ? (
                          <label
                            className="mt-1 flex items-center gap-1 text-xs text-zinc-600"
                            onPointerDown={(event) => event.stopPropagation()}
                            onClick={(event) => event.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              checked={enlarge.has(row.id)}
                              onChange={(event) => {
                                setEnlarge((prev) => {
                                  const next = new Set(prev);
                                  if (event.target.checked) next.add(row.id);
                                  else next.delete(row.id);
                                  return next;
                                });
                              }}
                            />
                            {t("boards.pdf.lowRes").replace("{ppi}", String(note.ppi))}
                          </label>
                        ) : null}
                        {openCaption === row.id ? (
                          <div
                            className="mt-2 grid gap-1"
                            onPointerDown={(event) => event.stopPropagation()}
                            onClick={(event) => event.stopPropagation()}
                          >
                            <Field label={t("boards.pdf.mediumKo")} value={captions[row.id]?.mediumKo ?? work.mediumKo} onChange={(value) => setCaption(setCaptions, row.id, work, "mediumKo", value)} />
                            <Field label={t("boards.pdf.mediumEn")} value={captions[row.id]?.mediumEn ?? work.mediumEn} onChange={(value) => setCaption(setCaptions, row.id, work, "mediumEn", value)} />
                            <Field label={t("boards.pdf.dimensions")} value={captions[row.id]?.dimensions ?? work.dimensions} onChange={(value) => setCaption(setCaptions, row.id, work, "dimensions", value)} />
                            {work.canSetIssuePrice && work.shareable !== "usd" && work.shareable !== "krw" ? (
                              <Field
                                label={t("boards.pdf.issuePrice")}
                                value={prices[row.id] ?? ""}
                                onChange={(value) => setPrices((prev) => ({ ...prev, [row.id]: value }))}
                                inputClassName={`mt-0.5 w-full rounded border border-zinc-300 px-2 py-1 ${PREP_META}`}
                              />
                            ) : null}
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="mt-1 text-xs text-zinc-500 underline"
                            onPointerDown={(event) => event.stopPropagation()}
                            onClick={(event) => {
                              event.stopPropagation();
                              const effect = pdfClickResult("wording", {
                                included: [],
                                picked: [],
                                anchor: null,
                                flat: [],
                                id: row.id,
                              });
                              if (effect.wording) setOpenCaption(row.id);
                            }}
                          >
                            {t("boards.pdf.wording")}
                          </button>
                        )}
                      </>
                    );
                  }}
                />
              </div>
              {error ? <p className="mb-2 text-sm text-red-600">{error}</p> : null}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={selectedIds.length === 0 || making != null}
                  onClick={() => void generate()}
                  className="rounded bg-zinc-900 px-3 py-1.5 text-sm text-white disabled:bg-zinc-200 disabled:text-zinc-400"
                >
                  {making ? t("boards.pdf.making").replace("{done}", String(making.done)).replace("{total}", String(making.total)) : t("boards.pdf.generate")}
                </button>
                {pdfUrl ? (
                  <button type="button" onClick={download} className="rounded border border-zinc-300 px-3 py-1.5 text-sm text-zinc-800">
                    {t("boards.pdf.download")}
                  </button>
                ) : null}
              </div>
              {pdfUrl ? (
                <iframe title={t("boards.pdf.title")} src={pdfUrl} className="mt-3 h-[520px] w-full rounded border border-zinc-200" />
              ) : null}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function savedArtworkState(
  items: readonly PanelItem[],
  themes: readonly { id: string; position: number }[],
  allowed: ReadonlySet<string>,
) {
  const ordered = orderSelectionItems(
    items.flatMap((item) =>
      item.artworkId && allowed.has(item.artworkId)
        ? [{
          id: item.artworkId,
          position: item.position,
          createdAt: item.createdAt,
          themeId: item.themeId,
        }]
        : [],
    ),
    themes,
  );
  const ids = ordered.map((row) => row.id);
  const seen = new Set(ids);
  for (const id of allowed) {
    if (!seen.has(id)) ids.push(id);
  }
  const themeOf: Record<string, string | null> = {};
  for (const row of ordered) themeOf[row.id] = row.themeId ?? null;
  return {
    ids,
    themeOf,
    themeIds: [...themes].sort((a, b) => a.position - b.position).map((theme) => theme.id),
  };
}

function Field({
  label,
  value,
  onChange,
  inputClassName,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  inputClassName?: string;
}) {
  return (
    <label className="block text-xs text-zinc-500">
      {label}
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={inputClassName ?? "mt-0.5 w-full rounded border border-zinc-300 px-2 py-1 text-sm text-zinc-900"}
      />
    </label>
  );
}

function prepSize(work: PlanWork, draft: CaptionDraft | undefined, unclear: string): string {
  const size = (draft?.dimensions ?? work.dimensions).trim() || work.dimensions.trim();
  if (size) return size;
  return work.dimensionUnclear ? unclear : "";
}

function prepMedium(work: PlanWork, draft: CaptionDraft | undefined, locale: "en" | "ko"): string {
  const ko = (draft?.mediumKo ?? work.mediumKo).trim();
  const en = (draft?.mediumEn ?? work.mediumEn).trim();
  return locale === "en" ? en || ko : ko || en;
}

function setCaption(
  set: Dispatch<SetStateAction<Record<string, CaptionDraft>>>,
  id: string,
  work: PlanWork,
  key: keyof CaptionDraft,
  value: string,
) {
  set((prev) => ({
    ...prev,
    [id]: {
      mediumKo: prev[id]?.mediumKo ?? work.mediumKo,
      mediumEn: prev[id]?.mediumEn ?? work.mediumEn,
      artistKo: prev[id]?.artistKo ?? work.artistKo,
      artistEn: prev[id]?.artistEn ?? work.artistEn,
      dimensions: prev[id]?.dimensions ?? work.dimensions,
      [key]: value,
    },
  }));
}

function findPdf(bytes: Uint8Array): number {
  const sig = [0x0a, 0x25, 0x50, 0x44, 0x46, 0x2d];
  for (let i = 0; i <= bytes.length - sig.length; i++) {
    let match = true;
    for (let j = 0; j < sig.length; j++) {
      if (bytes[i + j] !== sig[j]) {
        match = false;
        break;
      }
    }
    if (match) return i + 1;
  }
  return -1;
}
