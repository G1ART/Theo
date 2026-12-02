"use client";

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import {
  dismissUnthemed,
  dropIntoTheme,
  moveBlockToGroup,
  moveThemeGroup,
  sameIds,
  selectionAfterMove,
  showUnthemedBand,
  stepItem,
  themeNameDecision,
  visualGroups,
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
  /** Smaller than the unthemed rank when this theme sits above that band. */
  position?: number;
};

type DropTarget = { id: string; edge: "before" | "after" };

const HOLD_MS = 220;
const HOLD_SLOP = 10;
const DRAG_SLOP = 6;
const STACK_LIMIT = 3;
const STACK_STEP = 28;
const THUMB_STYLE = { WebkitUserDrag: "none" } as CSSProperties;

function preventNativeSelect(event: Event) {
  event.preventDefault();
}

function interactiveTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest("button, a, input, textarea, select, label"));
}

function groupsEqual(a: readonly Group[], b: readonly Group[]): boolean {
  if (a.length !== b.length) return false;
  return a.every(
    (group, index) => group.themeId === b[index]?.themeId && sameIds(group.ids, b[index]?.ids ?? []),
  );
}

function themeIdsOf(groups: readonly Group[]): string[] {
  return groups.flatMap((group) => (group.themeId ? [group.themeId] : []));
}

function bandKey(groups: readonly Group[], overId: string): string | null {
  if (overId === "group:none") return "none";
  if (overId.startsWith("theme:")) return overId.slice("theme:".length);
  for (const group of groups) {
    if (group.ids.includes(overId)) return group.themeId ?? "none";
  }
  return null;
}

function sourceKey(groups: readonly Group[], ids: readonly string[]): string | undefined {
  const wanted = new Set(ids);
  let key: string | undefined;
  let seen = false;
  for (const group of groups) {
    for (const id of group.ids) {
      if (!wanted.has(id)) continue;
      const next = group.themeId ?? "none";
      if (!seen) {
        key = next;
        seen = true;
      } else if (key !== next) return undefined;
    }
  }
  return seen ? key : undefined;
}

function folderHit(overId: string): boolean {
  return overId === "group:none" || overId.startsWith("theme:");
}

/** Screen thumbs already on the rows. A few overlapping cards, not the original file. */
function clusterOf(
  groups: readonly Group[],
  rowById: ReadonlyMap<string, ArrangeRow>,
  activeId: string,
  selected: ReadonlySet<string>,
): { urls: (string | null)[]; total: number } | null {
  const block = selected.has(activeId) && selected.size > 1
    ? groups.flatMap((group) => group.ids).filter((id) => selected.has(id))
    : [activeId];
  if (block.length < 2) return null;
  const shown = block.slice(0, STACK_LIMIT);
  if (!shown.includes(activeId)) shown[shown.length - 1] = activeId;
  return {
    urls: shown.map((id) => rowById.get(id)?.imageUrl ?? null),
    total: block.length,
  };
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
  deleteLabel,
  collapseLabel,
  expandLabel,
  upLabel,
  downLabel,
  onArrange,
  onRenameTheme,
  onDeleteTheme,
  unthemedHidden = false,
  unthemedPinned = false,
  freshThemeName,
  onRenameUnthemed,
  onDismissUnthemed,
  duplicateLabel,
  unthemedBlockedLabel,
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
  deleteLabel: string;
  collapseLabel: string;
  expandLabel: string;
  upLabel: string;
  downLabel: string;
  onArrange: (groups: Group[], themeIds: string[]) => void;
  onRenameTheme?: (id: string, name: string) => void;
  onDeleteTheme?: (id: string) => void;
  /** Empty unthemed header stays off after the selection dismisses it. */
  unthemedHidden?: boolean;
  /** Selection has used a theme, so the unthemed header can stand alone. */
  unthemedPinned?: boolean;
  /** Default title of a theme just added from the theme button. Opens the name field. */
  freshThemeName?: string;
  onRenameUnthemed?: (name: string) => void;
  onDismissUnthemed?: () => void;
  duplicateLabel?: string;
  unthemedBlockedLabel?: string;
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
  const [stack, setStack] = useState<{ urls: (string | null)[]; total: number } | null>(null);
  const [receiveId, setReceiveId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const cancelEdit = useRef(false);

  rowsRef.current = rows;
  themesRef.current = themes;
  selectedRef.current = selected;

  const groups = visualGroups(rows, themes);
  const themeIds = themeIdsOf(groups);
  const rowById = new Map(rows.map((row) => [row.id, row]));
  const themeById = new Map(themes.map((theme) => [theme.id, theme]));

  useEffect(() => {
    if (!onRenameTheme) {
      seenThemes.current = new Set(themes.map((theme) => theme.id));
      return;
    }
    if (seenThemes.current == null) {
      seenThemes.current = new Set(themes.map((theme) => theme.id));
      return;
    }
    const unseen = themes.filter((theme) => !seenThemes.current?.has(theme.id));
    seenThemes.current = new Set(themes.map((theme) => theme.id));
    unseen.sort((a, b) => (a.position ?? Number.POSITIVE_INFINITY) - (b.position ?? Number.POSITIVE_INFINITY) || a.id.localeCompare(b.id));
    const added = unseen[0];
    if (!added) return;
    if (freshThemeName != null && added.name !== freshThemeName) return;
    setEditingId(added.id);
    setDraft(added.name);
  }, [freshThemeName, onRenameTheme, themes]);

  useEffect(() => {
    const move = stableMove.current;
    const up = stableUp.current;
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      document.removeEventListener("selectstart", preventNativeSelect);
      if (dragRef.current?.timer != null) window.clearTimeout(dragRef.current.timer);
      dragRef.current = null;
    };
  }, []);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const block = (event: Event) => {
      const target = event.target;
      if (target instanceof Element && target.closest("input, textarea")) return;
      event.preventDefault();
    };
    list.addEventListener("selectstart", block);
    return () => list.removeEventListener("selectstart", block);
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
      follow(pointerRef.current.x, pointerRef.current.y);
      scrollRef.current = requestAnimationFrame(tick);
    };
    scrollRef.current = requestAnimationFrame(tick);
  };

  const releaseSelection = (movedIds: readonly string[]) => {
    const current = [...selectedRef.current];
    const next = selectionAfterMove(current, movedIds, true);
    if (sameIds(current, next)) return;
    anchor.current = null;
    setSelected(new Set(next));
  };

  const commit = (active: string, overId: string, edge: "before" | "after") => {
    const currentGroups = visualGroups(rowsRef.current, themesRef.current);
    if (active.startsWith("theme:")) {
      if (!overId.startsWith("theme:")) return;
      const themeId = active.slice("theme:".length);
      const overTheme = overId.slice("theme:".length);
      const next = moveThemeGroup(currentGroups, themeId, overTheme, edge);
      if (groupsEqual(currentGroups, next)) return;
      onArrange(next, themeIdsOf(next));
      return;
    }
    const picked = selectedRef.current;
    const block = picked.has(active) && picked.size > 1 ? [...picked] : [active];
    const next = folderHit(overId)
      ? dropIntoTheme(currentGroups, block, overId === "group:none" ? null : overId.slice("theme:".length))
      : (() => {
          const target = dropTarget(currentGroups, overId, edge);
          return target ? moveBlockToGroup(currentGroups, block, target.themeId, target.gap) : null;
        })();
    if (!next || groupsEqual(currentGroups, next)) return;
    onArrange(next, themeIdsOf(next));
    releaseSelection(block);
  };

  const markReceive = (key: string | null) => {
    setReceiveId((prev) => (prev === key ? prev : key));
    if (!key) return;
    setCollapsed((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
  };

  const follow = (x: number, y: number) => {
    const drag = dragRef.current;
    if (!drag?.active) return;
    const hit = hitTest(x, y);
    const draggingTheme = drag.id.startsWith("theme:");
    if (!hit || (draggingTheme && !hit.id.startsWith("theme:"))) {
      hideLine();
      markReceive(null);
      return;
    }
    if (draggingTheme) {
      markReceive(null);
      placeLine(hit.id, hit.edge);
      return;
    }
    const currentGroups = visualGroups(rowsRef.current, themesRef.current);
    const key = bandKey(currentGroups, hit.id);
    if (folderHit(hit.id)) {
      hideLine();
      markReceive(key);
      return;
    }
    placeLine(hit.id, hit.edge);
    const picked = selectedRef.current;
    const block = picked.has(drag.id) && picked.size > 1 ? [...picked] : [drag.id];
    const home = sourceKey(currentGroups, block);
    markReceive(home !== undefined && key === home ? null : key);
  };

  const stopTracking = () => {
    const drag = dragRef.current;
    if (drag?.timer != null) window.clearTimeout(drag.timer);
    dragRef.current = null;
    stopScroll();
    window.removeEventListener("pointermove", stableMove.current);
    window.removeEventListener("pointerup", stableUp.current);
    window.removeEventListener("pointercancel", stableUp.current);
    document.removeEventListener("selectstart", preventNativeSelect);
    hideLine();
    const preview = previewRef.current;
    if (preview) preview.style.opacity = "0";
    setActiveId(null);
    setStack(null);
    setReceiveId(null);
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
      window.getSelection()?.removeAllRanges();
      const currentGroups = visualGroups(rowsRef.current, themesRef.current);
      const currentRows = new Map(rowsRef.current.map((row) => [row.id, row]));
      setStack(drag.id.startsWith("theme:") ? null : clusterOf(currentGroups, currentRows, drag.id, selectedRef.current));
      setActiveId(drag.id);
      try {
        listRef.current?.setPointerCapture?.(event.pointerId);
      } catch {
        // The pointer may already have been released.
      }
    }
    if (event.cancelable) event.preventDefault();
    placePreview(event.clientX, event.clientY);
    follow(event.clientX, event.clientY);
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
    document.addEventListener("selectstart", preventNativeSelect);
    window.addEventListener("pointermove", stableMove.current);
    window.addEventListener("pointerup", stableUp.current);
    window.addEventListener("pointercancel", stableUp.current);
  };
  moveListener.current = onPointerMove;
  upListener.current = onPointerUp;

  const toggle = (id: string, shift: boolean) => {
    const flat = visualGroups(rowsRef.current, themesRef.current).flatMap((group) => group.ids);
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
    releaseSelection([id]);
  };

  const saveName = (theme: ArrangeTheme) => {
    if (cancelEdit.current) {
      cancelEdit.current = false;
      setEditingId(null);
      return;
    }
    const name = draft.trim();
    setEditingId(null);
    if (!name || name === theme.name) return;
    onRenameTheme?.(theme.id, name);
  };

  const saveUnthemedName = () => {
    if (cancelEdit.current) {
      cancelEdit.current = false;
      setEditingId(null);
      return;
    }
    const name = draft.trim().slice(0, 80);
    setEditingId(null);
    if (!name || name === noneLabel.trim()) {
      setNotice(null);
      return;
    }
    if (themeNameDecision(name, themes.map((theme) => theme.name)) === "duplicate") {
      if (duplicateLabel) setNotice(duplicateLabel);
      return;
    }
    setNotice(null);
    onRenameUnthemed?.(name);
  };

  const dismissUnthemedHeader = () => {
    const verdict = dismissUnthemed(groups);
    if (!verdict.ok) {
      if (unthemedBlockedLabel) setNotice(unthemedBlockedLabel);
      return;
    }
    setNotice(null);
    onDismissUnthemed?.();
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

  const header = (key: string, label: ReactNode, count: number, theme: ArrangeTheme | null, receiving: boolean) => {
    const open = !collapsed.has(key);
    const draggable = Boolean(theme) && canEdit;
    const editing = theme ? editingId === theme.id : editingId === "none";
    const canRename = theme ? Boolean(onRenameTheme) : Boolean(onRenameUnthemed);
    const showDelete = theme ? Boolean(onDeleteTheme) && count === 0 : Boolean(onDismissUnthemed);
    return (
      <div
        data-arrange-id={theme ? `theme:${theme.id}` : "group:none"}
        data-drag-handle={draggable ? "" : undefined}
        className={draggable ? "cursor-grab touch-none" : undefined}
        style={draggable ? { touchAction: "none" } : undefined}
        onPointerDown={theme ? (event) => begin(event, `theme:${theme.id}`) : undefined}
      >
        <div
          className={`flex items-center gap-2 py-1.5 ${draggable ? "cursor-grab touch-none" : ""}`}
          style={draggable ? { touchAction: "none" } : undefined}
        >
          <button
            type="button"
            className="flex h-8 w-8 shrink-0 items-center justify-center text-[22px] leading-none text-zinc-400"
            aria-expanded={open}
            aria-label={open ? collapseLabel : expandLabel}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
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
          {editing ? (
            <input
              autoFocus
              value={draft}
              aria-label={theme ? theme.name : noneLabel}
              onChange={(event) => setDraft(event.target.value)}
              onBlur={() => (theme ? saveName(theme) : saveUnthemedName())}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
                if (event.key === "Escape") {
                  cancelEdit.current = true;
                  setDraft(theme ? theme.name : noneLabel);
                  setEditingId(null);
                }
              }}
              onFocus={(event) => event.currentTarget.scrollIntoView({ block: "nearest" })}
              className="w-40 select-text border-0 border-b border-zinc-300 bg-transparent px-0 py-0 text-sm text-zinc-800 outline-none"
            />
          ) : canRename ? (
            <button
              type="button"
              className={`truncate text-sm ${receiving ? "text-zinc-900" : "text-zinc-700"}`}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                cancelEdit.current = false;
                setNotice(null);
                setEditingId(theme ? theme.id : "none");
                setDraft(theme ? theme.name : noneLabel);
              }}
            >
              {theme ? theme.name : noneLabel}
            </button>
          ) : (
            <span className={`truncate text-sm ${receiving ? "text-zinc-800" : "text-zinc-500"}`}>{label}</span>
          )}
          <span className="text-xs text-zinc-400">{countLabel(count)}</span>
          {showDelete ? (
            <button
              type="button"
              className="text-xs text-zinc-400 hover:text-zinc-700"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                if (theme) onDeleteTheme?.(theme.id);
                else dismissUnthemedHeader();
              }}
            >
              {deleteLabel}
            </button>
          ) : null}
        </div>
        {!theme && notice ? (
          <p role="status" className="pb-1 pl-10 text-xs text-zinc-500">{notice}</p>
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
            {row.imageUrl ? <img src={row.imageUrl} alt="" draggable={false} style={THUMB_STYLE} className="h-full w-full object-cover" /> : null}
          </div>
          <div className="min-w-0 flex-1">
            {renderTitle ? renderTitle(row) : <p className="truncate text-sm text-zinc-900">{row.title}</p>}
            {renderBody?.(row)}
          </div>
          {renderTrailing?.(row)}
          {canEdit ? (
            <div className="flex shrink-0 flex-col justify-center">
              <button
                type="button"
                className="px-1 text-[11px] leading-4 text-zinc-400 hover:text-zinc-700"
                aria-label={upLabel}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  step(id, -1);
                }}
              >
                ↑
              </button>
              <button
                type="button"
                className="px-1 text-[11px] leading-4 text-zinc-400 hover:text-zinc-700"
                aria-label={downLabel}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  step(id, 1);
                }}
              >
                ↓
              </button>
            </div>
          ) : null}
        </div>
      );
    });

  const unthemedCount = groups.find((group) => group.themeId == null)?.ids.length ?? 0;
  const showUnthemed = showUnthemedBand(themes.length, unthemedCount, unthemedHidden, unthemedPinned);
  const showBands = themes.length > 0 || showUnthemed;

  return (
    <div>
      <div
        ref={listRef}
        className="relative select-none"
        style={{ touchAction: "pan-y", userSelect: "none", WebkitUserSelect: "none" }}
        onDragStart={(event) => event.preventDefault()}
      >
        <div ref={lineRef} className="pointer-events-none absolute left-0 right-0 top-0 z-10 h-px bg-zinc-900 opacity-0" />
        {showBands ? (
          groups.map((band) => {
            if (band.themeId == null && !showUnthemed) return null;
            const key = band.themeId ?? "none";
            const theme = band.themeId ? themeById.get(band.themeId) ?? null : null;
            const open = !collapsed.has(key);
            const receiving = receiveId === key;
            const folderId = band.themeId ? `theme:${band.themeId}` : "group:none";
            return (
              <div key={key} className={receiving ? "bg-zinc-50" : undefined}>
                {header(key, theme ? theme.name : noneLabel, band.ids.length, theme, receiving)}
                {open ? <div className="divide-y divide-zinc-100">{renderRows(band.ids)}</div> : null}
                {receiving && band.ids.length === 0 ? <div data-arrange-id={folderId} className="h-6" /> : null}
              </div>
            );
          })
        ) : (
          <div className="divide-y divide-zinc-100 border-y border-zinc-100">{renderRows(groups[0]?.ids ?? [])}</div>
        )}
      </div>
      <div
        ref={previewRef}
        className={
          stack
            ? "pointer-events-none fixed left-0 top-0 z-50 opacity-0"
            : "pointer-events-none fixed left-0 top-0 z-50 flex max-w-xs items-center gap-2 rounded bg-white px-2 py-1 opacity-0 shadow-sm ring-1 ring-zinc-200"
        }
      >
        {stack ? (
          <DragCluster urls={stack.urls} total={stack.total} countLabel={countLabel} />
        ) : activeTheme ? (
          <span className="truncate text-xs text-zinc-700">{activeTheme.name}</span>
        ) : activeRow ? (
          <>
            <span className="h-8 w-8 shrink-0 overflow-hidden rounded bg-zinc-100">
              {activeRow.imageUrl ? <img src={activeRow.imageUrl} alt="" draggable={false} style={THUMB_STYLE} className="h-full w-full object-cover" /> : null}
            </span>
            <span className="truncate text-sm text-zinc-900">{activeRow.title}</span>
          </>
        ) : null}
      </div>
    </div>
  );
}

function DragCluster({
  urls,
  total,
  countLabel,
}: {
  urls: (string | null)[];
  total: number;
  countLabel: (count: number) => string;
}) {
  const width = 40 + Math.max(0, urls.length - 1) * STACK_STEP;
  return (
    <span className="relative block h-10" style={{ width }}>
      {urls.map((url, index) => (
        <span
          key={index}
          className="absolute top-0 h-10 w-10 overflow-hidden rounded bg-zinc-100 ring-1 ring-white"
          style={{ left: index * STACK_STEP, zIndex: index + 1 }}
        >
          {url ? <img src={url} alt="" draggable={false} style={THUMB_STYLE} className="h-full w-full object-cover" /> : null}
        </span>
      ))}
      {total > urls.length ? (
        <span className="absolute right-0 top-0.5 z-10 rounded bg-white/90 px-1 text-[11px] leading-4 text-zinc-500">
          {countLabel(total)}
        </span>
      ) : null}
    </span>
  );
}
