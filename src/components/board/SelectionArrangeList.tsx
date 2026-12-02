"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import {
  groupsFrom,
  moveBlockToGroup,
  moveTheme,
  sameIds,
  stepItem,
  type Group,
} from "@/lib/shortlists/arrange";

export type ArrangeRow = {
  id: string;
  title: string;
  imageUrl: string | null;
  themeId: string | null;
};

export type ArrangeTheme = {
  id: string;
  name: string;
};

type DropTarget = { id: string; edge: "before" | "after" };

const HOLD_MS = 220;
const HOLD_SLOP = 10;
const DRAG_SLOP = 6;

function interactiveTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest("button, a, input, textarea, select, label"));
}

function groupsEqual(a: readonly Group[], b: readonly Group[]): boolean {
  if (a.length !== b.length) return false;
  return a.every(
    (group, index) => group.themeId === b[index]?.themeId && sameIds(group.ids, b[index]?.ids ?? []),
  );
}

function dropTarget(groups: readonly Group[], overId: string, edge: "before" | "after"): { themeId: string | null; gap: number } | null {
  if (overId === "group:none") {
    const band = groups[0];
    return { themeId: null, gap: edge === "before" ? 0 : band?.ids.length ?? 0 };
  }
  if (overId.startsWith("theme:")) {
    const themeId = overId.slice("theme:".length);
    const band = groups.find((group) => group.themeId === themeId);
    if (!band) return null;
    return { themeId, gap: edge === "before" ? 0 : band.ids.length };
  }
  for (const band of groups) {
    const index = band.ids.indexOf(overId);
    if (index >= 0) return { themeId: band.themeId, gap: index + (edge === "after" ? 1 : 0) };
  }
  return null;
}

export function SelectionArrangeList({
  rows,
  themes,
  canEdit,
  countLabel,
  noneLabel,
  addLabel,
  deleteLabel,
  collapseLabel,
  expandLabel,
  upLabel,
  downLabel,
  onArrange,
  onAddTheme,
  onRenameTheme,
  onDeleteTheme,
  renderLeading,
  renderBody,
  renderTitle,
  renderTrailing,
}: {
  rows: ArrangeRow[];
  themes: ArrangeTheme[];
  canEdit: boolean;
  countLabel: (count: number) => string;
  noneLabel: string;
  addLabel: string;
  deleteLabel: string;
  collapseLabel: string;
  expandLabel: string;
  upLabel: string;
  downLabel: string;
  onArrange: (groups: Group[], themeIds: string[]) => void;
  onAddTheme?: () => void;
  onRenameTheme?: (id: string, name: string) => void;
  onDeleteTheme?: (id: string) => void;
  renderLeading?: (row: ArrangeRow) => ReactNode;
  renderBody?: (row: ArrangeRow) => ReactNode;
  renderTitle?: (row: ArrangeRow) => ReactNode;
  renderTrailing?: (row: ArrangeRow) => ReactNode;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const lineRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const rowsRef = useRef(rows);
  const themesRef = useRef(themes);
  const selectedRef = useRef<Set<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const skipClick = useRef(false);
  const seenThemes = useRef<Set<string> | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    mode: "hold" | "distance";
    id: string;
    x: number;
    y: number;
    holding: boolean;
    active: boolean;
    timer: number | null;
  } | null>(null);
  const moveListener = useRef<(event: PointerEvent) => void>(() => {});
  const upListener = useRef<(event: PointerEvent) => void>(() => {});
  const stableMove = useRef((event: PointerEvent) => moveListener.current(event));
  const stableUp = useRef((event: PointerEvent) => upListener.current(event));
  const scrollRef = useRef<number | null>(null);
  const pointerRef = useRef({ x: 0, y: 0 });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [previewCount, setPreviewCount] = useState(1);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  rowsRef.current = rows;
  themesRef.current = themes;
  selectedRef.current = selected;

  const themeIds = themes.map((theme) => theme.id);
  const groups = groupsFrom(rows, themeIds);
  const rowById = new Map(rows.map((row) => [row.id, row]));

  useEffect(() => {
    if (!onRenameTheme) {
      seenThemes.current = new Set(themes.map((theme) => theme.id));
      return;
    }
    if (seenThemes.current == null) {
      seenThemes.current = new Set(themes.map((theme) => theme.id));
      return;
    }
    const added = themes.find((theme) => !seenThemes.current?.has(theme.id));
    seenThemes.current = new Set(themes.map((theme) => theme.id));
    if (!added) return;
    setEditingId(added.id);
    setDraft(added.name);
  }, [onRenameTheme, themes]);

  useEffect(() => {
    const move = stableMove.current;
    const up = stableUp.current;
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      if (dragRef.current?.timer != null) window.clearTimeout(dragRef.current.timer);
      dragRef.current = null;
    };
  }, []);

  const hideLine = () => {
    const line = lineRef.current;
    if (!line) return;
    line.style.opacity = "0";
  };

  const placeLine = (overId: string | null, edge: "before" | "after") => {
    const line = lineRef.current;
    const list = listRef.current;
    if (!line || !list || !overId) {
      hideLine();
      return;
    }
    const node = list.querySelector(`[data-arrange-id="${CSS.escape(overId)}"]`);
    if (!(node instanceof HTMLElement)) {
      hideLine();
      return;
    }
    const top = (edge === "after" ? node.offsetTop + node.offsetHeight : node.offsetTop);
    line.style.opacity = "1";
    line.style.transform = `translateY(${top}px)`;
  };

  const hitTest = (x: number, y: number): DropTarget | null => {
    const list = listRef.current;
    if (!list) return null;
    const nodes = list.querySelectorAll<HTMLElement>("[data-arrange-id]");
    for (const node of nodes) {
      const rect = node.getBoundingClientRect();
      if (y < rect.top || y > rect.bottom) continue;
      if (x < rect.left - 32 || x > rect.right + 32) continue;
      const id = node.dataset.arrangeId;
      if (!id) continue;
      return { id, edge: y > rect.top + rect.height / 2 ? "after" : "before" };
    }
    return null;
  };

  const placePreview = (x: number, y: number) => {
    const preview = previewRef.current;
    if (!preview) return;
    preview.style.opacity = "1";
    preview.style.transform = `translate(${Math.round(x + 12)}px, ${Math.round(y + 12)}px)`;
  };

  const stopScroll = () => {
    if (scrollRef.current != null) cancelAnimationFrame(scrollRef.current);
    scrollRef.current = null;
  };

  const edgeScroll = () => {
    stopScroll();
    const tick = () => {
      const y = pointerRef.current.y;
      const margin = 64;
      const speed = y < margin ? -14 : y > window.innerHeight - margin ? 14 : 0;
      if (!speed || !dragRef.current?.active) {
        scrollRef.current = null;
        return;
      }
      window.scrollBy(0, speed);
      const hit = hitTest(pointerRef.current.x, pointerRef.current.y);
      if (hit) placeLine(hit.id, hit.edge);
      scrollRef.current = requestAnimationFrame(tick);
    };
    scrollRef.current = requestAnimationFrame(tick);
  };

  const commit = (active: string, overId: string, edge: "before" | "after") => {
    const currentThemes = themesRef.current.map((theme) => theme.id);
    const currentGroups = groupsFrom(rowsRef.current, currentThemes);
    if (active.startsWith("theme:")) {
      if (!overId.startsWith("theme:")) return;
      const themeId = active.slice("theme:".length);
      const overTheme = overId.slice("theme:".length);
      let gap = currentThemes.indexOf(overTheme);
      if (gap < 0) return;
      if (edge === "after") gap += 1;
      const nextThemes = moveTheme(currentThemes, themeId, gap);
      if (sameIds(nextThemes, currentThemes)) return;
      onArrange(currentGroups, nextThemes);
      return;
    }
    const picked = selectedRef.current;
    const block = picked.has(active) && picked.size > 1 ? [...picked] : [active];
    const target = dropTarget(currentGroups, overId, edge);
    if (!target) return;
    const next = moveBlockToGroup(currentGroups, block, target.themeId, target.gap);
    if (groupsEqual(currentGroups, next)) return;
    onArrange(next, currentThemes);
  };

  const stopTracking = () => {
    const drag = dragRef.current;
    if (drag?.timer != null) window.clearTimeout(drag.timer);
    dragRef.current = null;
    stopScroll();
    window.removeEventListener("pointermove", stableMove.current);
    window.removeEventListener("pointerup", stableUp.current);
    window.removeEventListener("pointercancel", stableUp.current);
    hideLine();
    const preview = previewRef.current;
    if (preview) preview.style.opacity = "0";
    setActiveId(null);
  };

  const onPointerMove = (event: PointerEvent) => {
    const drag = dragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    pointerRef.current = { x: event.clientX, y: event.clientY };
    const dist = Math.hypot(event.clientX - drag.x, event.clientY - drag.y);
    if (!drag.active) {
      if (drag.mode === "hold" && !drag.holding) {
        if (dist > HOLD_SLOP) {
          skipClick.current = true;
          stopTracking();
        }
        return;
      }
      if (dist < DRAG_SLOP) return;
      drag.active = true;
      skipClick.current = true;
      const count = drag.id.startsWith("theme:")
        ? 1
        : selectedRef.current.has(drag.id) && selectedRef.current.size > 1
          ? selectedRef.current.size
          : 1;
      setPreviewCount(count);
      setActiveId(drag.id);
      try {
        listRef.current?.setPointerCapture?.(event.pointerId);
      } catch {
        // The pointer may already have been released.
      }
    }
    if (event.cancelable) event.preventDefault();
    placePreview(event.clientX, event.clientY);
    const hit = hitTest(event.clientX, event.clientY);
    if (!hit || (drag.id.startsWith("theme:") && !hit.id.startsWith("theme:"))) hideLine();
    else placeLine(hit.id, hit.edge);
    edgeScroll();
  };

  const onPointerUp = (event: PointerEvent) => {
    const drag = dragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    const wasActive = drag.active;
    const hit = hitTest(event.clientX, event.clientY);
    stopTracking();
    if (wasActive && hit) commit(drag.id, hit.id, hit.edge);
    if (wasActive) window.setTimeout(() => { skipClick.current = false; }, 0);
  };

  const begin = (event: ReactPointerEvent, id: string) => {
    if (!canEdit || event.button !== 0) return;
    if (interactiveTarget(event.target)) return;
    if (dragRef.current) stopTracking();
    const touch = event.pointerType === "touch";
    const handle = event.target instanceof Element && Boolean(event.target.closest("[data-drag-handle]"));
    const mode: "hold" | "distance" = touch && !handle ? "hold" : "distance";
    const drag = {
      pointerId: event.pointerId,
      mode,
      id,
      x: event.clientX,
      y: event.clientY,
      holding: mode === "distance",
      active: false,
      timer: null as number | null,
    };
    if (mode === "hold") {
      drag.timer = window.setTimeout(() => {
        if (dragRef.current === drag) drag.holding = true;
      }, HOLD_MS);
    }
    dragRef.current = drag;
    pointerRef.current = { x: event.clientX, y: event.clientY };
    window.addEventListener("pointermove", stableMove.current);
    window.addEventListener("pointerup", stableUp.current);
    window.addEventListener("pointercancel", stableUp.current);
  };
  moveListener.current = onPointerMove;
  upListener.current = onPointerUp;

  const toggle = (id: string, shift: boolean) => {
    const flat = groupsFrom(rowsRef.current, themesRef.current.map((theme) => theme.id)).flatMap((group) => group.ids);
    if (shift && anchor.current) {
      const start = flat.indexOf(anchor.current);
      const end = flat.indexOf(id);
      if (start >= 0 && end >= 0) {
        const lo = Math.min(start, end);
        const hi = Math.max(start, end);
        setSelected(new Set(flat.slice(lo, hi + 1)));
        return;
      }
    }
    anchor.current = id;
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const step = (id: string, dir: -1 | 1) => {
    const next = stepItem(groups, id, dir);
    if (groupsEqual(groups, next)) return;
    onArrange(next, themeIds);
  };

  const saveName = (theme: ArrangeTheme) => {
    const name = draft.trim();
    setEditingId(null);
    if (!name || name === theme.name) return;
    onRenameTheme?.(theme.id, name);
  };

  const moving = new Set<string>();
  if (activeId && !activeId.startsWith("theme:")) {
    if (selected.has(activeId) && selected.size > 1) {
      for (const id of selected) moving.add(id);
    } else moving.add(activeId);
  }

  const activeRow = activeId && !activeId.startsWith("theme:") ? rowById.get(activeId) : null;
  const activeTheme = activeId?.startsWith("theme:")
    ? themes.find((theme) => theme.id === activeId.slice("theme:".length))
    : null;

  const header = (key: string, label: ReactNode, count: number, theme: ArrangeTheme | null) => {
    const open = !collapsed.has(key);
    const draggable = Boolean(theme) && canEdit;
    return (
      <div
        data-arrange-id={theme ? `theme:${theme.id}` : "group:none"}
        data-drag-handle={draggable ? "" : undefined}
        className={`flex items-center gap-2 py-1.5 ${draggable ? "cursor-grab touch-none" : ""}`}
        style={draggable ? { touchAction: "none" } : undefined}
        onPointerDown={theme ? (event) => begin(event, `theme:${theme.id}`) : undefined}
      >
        <button
          type="button"
          className="w-4 text-left text-[11px] text-zinc-400"
          aria-expanded={open}
          aria-label={open ? collapseLabel : expandLabel}
          onClick={() => {
            setCollapsed((prev) => {
              const next = new Set(prev);
              if (next.has(key)) next.delete(key);
              else next.add(key);
              return next;
            });
          }}
        >
          {open ? "▾" : "▸"}
        </button>
        {theme && editingId === theme.id ? (
          <input
            autoFocus
            value={draft}
            aria-label={labelText(theme.name)}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => saveName(theme)}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "Escape") {
                setDraft(theme.name);
                setEditingId(null);
              }
            }}
            className="w-40 border-0 border-b border-zinc-300 bg-transparent px-0 py-0 text-xs text-zinc-800 outline-none"
          />
        ) : theme && onRenameTheme ? (
          <button
            type="button"
            className="truncate text-xs text-zinc-700"
            onClick={() => {
              setEditingId(theme.id);
              setDraft(theme.name);
            }}
          >
            {theme.name}
          </button>
        ) : (
          <span className="truncate text-xs text-zinc-500">{label}</span>
        )}
        <span className="text-xs text-zinc-400">{countLabel(count)}</span>
        {theme && onDeleteTheme && count === 0 ? (
          <button type="button" className="text-xs text-zinc-400 hover:text-zinc-700" onClick={() => onDeleteTheme(theme.id)}>
            {deleteLabel}
          </button>
        ) : null}
      </div>
    );
  };

  const renderRows = (ids: string[]) =>
    ids.map((id) => {
      const row = rowById.get(id);
      if (!row) return null;
      const isSelected = selected.has(id);
      return (
        <div
          key={id}
          data-arrange-id={id}
          aria-selected={isSelected}
          className={`flex select-none gap-2 py-2 ${isSelected ? "bg-zinc-50" : ""} ${moving.has(id) ? "opacity-40" : ""} ${canEdit ? "cursor-grab" : ""}`}
          onPointerDown={canEdit ? (event) => begin(event, id) : undefined}
          onClick={canEdit ? (event) => {
            if (skipClick.current) {
              skipClick.current = false;
              return;
            }
            if (interactiveTarget(event.target)) return;
            toggle(id, event.shiftKey);
          } : undefined}
        >
          {renderLeading?.(row)}
          <div data-drag-handle="" className="h-12 w-12 shrink-0 overflow-hidden rounded bg-zinc-100" style={{ touchAction: "none" }}>
            {row.imageUrl ? <img src={row.imageUrl} alt="" draggable={false} className="h-full w-full object-cover" /> : null}
          </div>
          <div className="min-w-0 flex-1">
            {renderTitle ? renderTitle(row) : <p className="truncate text-sm text-zinc-900">{row.title}</p>}
            {renderBody?.(row)}
          </div>
          {renderTrailing?.(row)}
          {canEdit ? (
            <div className="flex shrink-0 flex-col justify-center">
              <button type="button" className="px-1 text-[11px] leading-4 text-zinc-400 hover:text-zinc-700" aria-label={upLabel} onClick={() => step(id, -1)}>
                ↑
              </button>
              <button type="button" className="px-1 text-[11px] leading-4 text-zinc-400 hover:text-zinc-700" aria-label={downLabel} onClick={() => step(id, 1)}>
                ↓
              </button>
            </div>
          ) : null}
        </div>
      );
    });

  const showBands = themes.length > 0;

  return (
    <div>
      {onAddTheme && canEdit ? (
        <button type="button" onClick={onAddTheme} className="mb-2 text-sm text-zinc-500 hover:text-zinc-800">
          {addLabel}
        </button>
      ) : null}
      <div ref={listRef} className="relative" style={{ touchAction: "pan-y" }}>
        <div ref={lineRef} className="pointer-events-none absolute left-0 right-0 top-0 z-10 h-px bg-zinc-900 opacity-0" />
        {showBands ? (
          <>
            {header("none", noneLabel, groups[0]?.ids.length ?? 0, null)}
            {collapsed.has("none") ? null : <div className="divide-y divide-zinc-100">{renderRows(groups[0]?.ids ?? [])}</div>}
            {themes.map((theme) => {
              const band = groups.find((group) => group.themeId === theme.id);
              const ids = band?.ids ?? [];
              return (
                <div key={theme.id}>
                  {header(theme.id, theme.name, ids.length, theme)}
                  {collapsed.has(theme.id) ? null : <div className="divide-y divide-zinc-100">{renderRows(ids)}</div>}
                </div>
              );
            })}
          </>
        ) : (
          <div className="divide-y divide-zinc-100 border-y border-zinc-100">{renderRows(groups[0]?.ids ?? [])}</div>
        )}
      </div>
      <div
        ref={previewRef}
        className="pointer-events-none fixed left-0 top-0 z-50 flex max-w-xs items-center gap-2 rounded bg-white px-2 py-1 opacity-0 shadow-sm ring-1 ring-zinc-200"
      >
        {activeTheme ? (
          <span className="truncate text-xs text-zinc-700">{activeTheme.name}</span>
        ) : activeRow ? (
          <>
            <span className="h-8 w-8 shrink-0 overflow-hidden rounded bg-zinc-100">
              {activeRow.imageUrl ? <img src={activeRow.imageUrl} alt="" draggable={false} className="h-full w-full object-cover" /> : null}
            </span>
            <span className="truncate text-sm text-zinc-900">{activeRow.title}</span>
            {previewCount > 1 ? <span className="shrink-0 text-xs text-zinc-500">{countLabel(previewCount)}</span> : null}
          </>
        ) : null}
      </div>
    </div>
  );
}

function labelText(value: ReactNode): string {
  return typeof value === "string" ? value : "";
}
