"use client";

import { useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { useActingAs } from "@/context/ActingAsContext";
import { useT } from "@/lib/i18n/useT";
import { getArtworkImageUrl } from "@/lib/supabase/artworks";
import { supabase } from "@/lib/supabase/client";
import { selectionDisplayName } from "@/lib/selectionPdf/caption";
import { SELECTION_SCREEN_VARIANT } from "@/lib/selectionPdf/imageTargets";
import { sortWorks, type SortKey } from "@/lib/selectionPdf/order";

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
  shareable: "blank" | "usd" | "krw" | "unsupported";
  publicAmount: number | null;
  canSetIssuePrice: boolean;
};

type Plan = {
  revision: string;
  exhibitionCount: number;
  selectionTitle: string;
  issuer: { ko: string; en: string; website: string | null };
  works: PlanWork[];
};

type CaptionDraft = {
  mediumKo: string;
  mediumEn: string;
  artistKo: string;
  artistEn: string;
  dimensions: string;
};

const SORTS: SortKey[] = ["selection", "yearAsc", "yearDesc", "areaAsc", "areaDesc", "manual"];

export function SelectionPdfPanel({
  shortlistId,
  items,
}: {
  shortlistId: string;
  items: { artworkId: string | null; title: string | null; imagePath: string | null }[];
}) {
  const { t, locale } = useT();
  const { actingAsProfileId } = useActingAs();
  const [open, setOpen] = useState(false);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [loading, setLoading] = useState(false);
  const [order, setOrder] = useState<string[]>([]);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [sort, setSort] = useState<SortKey>("selection");
  const [paper, setPaper] = useState<"a4" | "letter">("a4");
  const [includeKrw, setIncludeKrw] = useState(false);
  const [selectionKo, setSelectionKo] = useState("");
  const [selectionEn, setSelectionEn] = useState("");
  const [issuerKo, setIssuerKo] = useState("");
  const [issuerEn, setIssuerEn] = useState("");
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
    setChecked(new Set(json.works.filter((work) => work.available && work.hasImage).map((work) => work.id)));
    const selectionTitle = selectionDisplayName(json.selectionTitle ?? "");
    setSelectionKo(/[가-힣]/.test(selectionTitle) ? selectionTitle : "");
    setSelectionEn(selectionTitle && !/[가-힣]/.test(selectionTitle) ? selectionTitle : "");
    setIssuerKo(selectionDisplayName(json.issuer.ko));
    setIssuerEn(selectionDisplayName(json.issuer.en));
    setSort("selection");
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
  const selectedIds = order.filter((id) => checked.has(id));
  const countLabel = t("boards.pdf.count")
    .replace("{n}", String(selectedIds.length))
    .replace("{pages}", String(selectedIds.length));

  const applySort = (next: SortKey) => {
    setSort(next);
    if (!plan || next === "manual") return;
    const sorted = sortWorks(
      plan.works.map((work) => ({
        ...work,
        year: work.year,
        areaCm2: work.areaCm2,
        selectionIndex: work.selectionIndex,
      })),
      next,
    );
    setOrder(sorted.map((work) => work.id));
  };

  const move = (id: string, dir: -1 | 1) => {
    setSort("manual");
    setOrder((prev) => {
      const index = prev.indexOf(id);
      const target = index + dir;
      if (index < 0 || target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [row] = copy.splice(index, 1);
      copy.splice(target, 0, row);
      return copy;
    });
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
        artworkIds: selectedIds,
        paper,
        includeKrw,
        selectionTitleKo: selectionKo,
        selectionTitleEn: selectionEn,
        issuerNameKo: issuerKo,
        issuerNameEn: issuerEn,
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
                <label className="flex items-center gap-1 text-xs text-zinc-600">
                  {t("boards.pdf.sort")}
                  <select
                    value={sort}
                    onChange={(event) => applySort(event.target.value as SortKey)}
                    className="rounded border border-zinc-300 px-1 py-1"
                  >
                    {SORTS.map((key) => (
                      <option key={key} value={key}>{t(`boards.pdf.sort.${key}`)}</option>
                    ))}
                  </select>
                </label>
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
              </div>
              <div className="mb-3 grid gap-2 sm:grid-cols-2">
                <Field label={t("boards.pdf.selectionKo")} value={selectionKo} onChange={setSelectionKo} />
                <Field label={t("boards.pdf.selectionEn")} value={selectionEn} onChange={setSelectionEn} />
                <Field label={t("boards.pdf.issuerKo")} value={issuerKo} onChange={setIssuerKo} />
                <Field label={t("boards.pdf.issuerEn")} value={issuerEn} onChange={setIssuerEn} />
              </div>
              <ul className="mb-3 divide-y divide-zinc-100 border-y border-zinc-100">
                {order.map((id) => {
                  const work = byId.get(id);
                  if (!work) return null;
                  const thumb = thumbs.get(id);
                  const note = pageNotes.find((page) => page.id === id);
                  return (
                    <li key={id} className="flex gap-2 py-2">
                      <input
                        type="checkbox"
                        className="mt-1"
                        checked={checked.has(id)}
                        disabled={!work.available || !work.hasImage}
                        onChange={(event) => {
                          setChecked((prev) => {
                            const next = new Set(prev);
                            if (event.target.checked) next.add(id);
                            else next.delete(id);
                            return next;
                          });
                        }}
                      />
                      <div className="h-12 w-12 shrink-0 overflow-hidden rounded bg-zinc-100">
                        {thumb ? <img src={getArtworkImageUrl(thumb, SELECTION_SCREEN_VARIANT)} alt="" className="h-full w-full object-cover" /> : null}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm text-zinc-900">{work.title || t("boards.unavailableWork")}</p>
                        <p className="text-xs text-zinc-500">
                          {work.yearLabel || t("boards.pdf.yearUnknown")}
                          {work.dimensions ? ` · ${work.dimensions}` : work.dimensionUnclear ? ` · ${t("boards.pdf.dimUnclear")}` : ""}
                        </p>
                        {!work.available || !work.hasImage ? <p className="text-xs text-red-600">{t("boards.pdf.unavailable")}</p> : null}
                        {work.mediumWarning === "conflict" ? <p className="text-xs text-amber-700">{t("boards.pdf.conflict")}</p> : null}
                        {work.shareable === "usd" || work.shareable === "krw" ? (
                          <p className="text-xs text-zinc-500">
                            {(work.shareable === "usd" ? t("boards.pdf.publicUsd") : t("boards.pdf.publicKrw")).replace("{amount}", String(work.publicAmount ?? ""))}
                          </p>
                        ) : (
                          <p className="text-xs text-zinc-400">{work.shareable === "blank" ? t("boards.pdf.noPrice") : t("boards.pdf.gated")}</p>
                        )}
                        {note?.tooTight ? <p className="text-xs text-amber-700">{t("boards.pdf.longCaption")}</p> : null}
                        {note?.suggestEnlarge ? (
                          <label className="mt-1 flex items-center gap-1 text-xs text-zinc-600">
                            <input
                              type="checkbox"
                              checked={enlarge.has(id)}
                              onChange={(event) => {
                                setEnlarge((prev) => {
                                  const next = new Set(prev);
                                  if (event.target.checked) next.add(id);
                                  else next.delete(id);
                                  return next;
                                });
                              }}
                            />
                            {t("boards.pdf.lowRes").replace("{ppi}", String(note.ppi))}
                          </label>
                        ) : null}
                        {openCaption === id ? (
                          <div className="mt-2 grid gap-1">
                            <Field label={t("boards.pdf.mediumKo")} value={captions[id]?.mediumKo ?? work.mediumKo} onChange={(value) => setCaption(setCaptions, id, work, "mediumKo", value)} />
                            <Field label={t("boards.pdf.mediumEn")} value={captions[id]?.mediumEn ?? work.mediumEn} onChange={(value) => setCaption(setCaptions, id, work, "mediumEn", value)} />
                            <Field label={t("boards.pdf.dimensions")} value={captions[id]?.dimensions ?? work.dimensions} onChange={(value) => setCaption(setCaptions, id, work, "dimensions", value)} />
                            {work.canSetIssuePrice && work.shareable !== "usd" && work.shareable !== "krw" ? (
                              <Field label={t("boards.pdf.issuePrice")} value={prices[id] ?? ""} onChange={(value) => setPrices((prev) => ({ ...prev, [id]: value }))} />
                            ) : null}
                          </div>
                        ) : (
                          <button type="button" className="mt-1 text-xs text-zinc-500 underline" onClick={() => setOpenCaption(id)}>
                            {t("boards.pdf.wording")}
                          </button>
                        )}
                      </div>
                      <div className="flex flex-col gap-1">
                        <button type="button" className="text-xs text-zinc-500" onClick={() => move(id, -1)}>{t("boards.pdf.up")}</button>
                        <button type="button" className="text-xs text-zinc-500" onClick={() => move(id, 1)}>{t("boards.pdf.down")}</button>
                      </div>
                    </li>
                  );
                })}
              </ul>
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

function Field({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="block text-xs text-zinc-500">
      {label}
      <input value={value} onChange={(event) => onChange(event.target.value)} className="mt-0.5 w-full rounded border border-zinc-300 px-2 py-1 text-sm text-zinc-900" />
    </label>
  );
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
