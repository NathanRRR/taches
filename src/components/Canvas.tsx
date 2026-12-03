"use client";

import { useEffect, useImperativeHandle, useMemo, useRef, useState, type PointerEvent, type Ref } from "react";
import { DONE_COLORS, urgencyColors } from "@/lib/domain/color";
import { formatDuration } from "@/lib/domain/effort";
import { CHILD, layoutBoard, layoutChildren, type LayoutItem, type Zone } from "@/lib/domain/layout";
import type { Model, TaskView } from "@/lib/domain/model";
import { rootId } from "@/lib/domain/tree";
import type { Category, Link, LinkType, Tag } from "@/lib/domain/types";
import { formatDue } from "@/lib/domain/urgency";

// Le schéma : un canvas maison (plutôt que React Flow) parce que les sous-tâches sont dessinées
// *dans* leur carte parente, réduites d'un facteur — ce que React Flow ne sait pas faire (ses nœuds
// imbriqués ne sont pas mis à l'échelle). Chaque carte est rendue à sa taille naturelle puis réduite
// par `transform: scale(k)` ; le monde entier est déplacé et zoomé par une seule transformation.
//
// Zoom sémantique : les sous-tâches d'une carte n'apparaissent que lorsque la carte fait au moins
// EXPAND_SCREEN_W pixels de large à l'écran.

export interface CanvasHandle {
  focusTask(id: string): void;
}

interface Rect {
  x: number;
  y: number;
  /** Échelle cumulée (1 au premier niveau). Taille à l'écran = w × k × zoom. */
  k: number;
  w: number;
  h: number;
  root: string;
  parent: string | null;
  depth: number;
}

interface Viewport {
  x: number;
  y: number;
  z: number;
}

const EXPAND_SCREEN_W = 420;
const MIN_Z = 0.08;
const MAX_Z = 24;
const VIEWPORT_KEY = "taches.viewport";
const DRAG_THRESHOLD = 4;
/** Largeur du panneau d'édition sur grand écran (TaskPanel, md:w-[420px]). */
const PANEL_W = 420;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

function computeScene(model: Model, links: Link[], categoryOrder: string[]) {
  const items: LayoutItem[] = model.roots.map((t) => {
    const v = model.views.get(t.id)!;
    return {
      id: t.id,
      w: v.size.w,
      h: v.size.h,
      categoryId: v.categoryId,
      urgency: t.doneAt ? -1 : v.urgency.score, // terminées en fin de zone
      order: Date.parse(t.createdAt),
      pinned: t.pinned,
      posX: t.posX,
      posY: t.posY,
    };
  });
  // Pour le placement, un lien entre deux sous-tâches rapproche leurs tâches de premier niveau.
  const rootLinks: Array<[string, string]> = links
    .filter((l) => model.views.has(l.fromTaskId) && model.views.has(l.toTaskId))
    .map((l) => [rootId(l.fromTaskId, model.byId), rootId(l.toTaskId, model.byId)]);
  const { positions, zones } = layoutBoard(items, rootLinks, categoryOrder);

  const rects = new Map<string, Rect>();
  const order: string[] = []; // parents avant enfants : ordre de dessin
  const place = (id: string, x: number, y: number, k: number, root: string, parent: string | null, depth: number) => {
    const v = model.views.get(id)!;
    rects.set(id, { x, y, k, w: v.size.w, h: v.size.h, root, parent, depth });
    order.push(id);
    const kids = v.shownChildren;
    if (!kids.length) return;
    const inner = layoutChildren(v.size, kids.map((c) => model.views.get(c.id)!.size));
    kids.forEach((c, i) => {
      place(c.id, x + inner.positions[i].x * k, y + inner.positions[i].y * k, k * inner.scale, root, id, depth + 1);
    });
  };
  for (const r of model.roots) {
    const p = positions.get(r.id)!;
    place(r.id, p.x, p.y, 1, r.id, null, 0);
  }
  return { rects, order, zones };
}

type Scene = ReturnType<typeof computeScene>;

function fitViewport(scene: Scene, width: number, height: number): Viewport {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const extend = (x: number, y: number, w: number, h: number) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + w);
    maxY = Math.max(maxY, y + h);
  };
  for (const r of scene.rects.values()) if (r.depth === 0) extend(r.x, r.y, r.w, r.h);
  for (const z of scene.zones) extend(z.x, z.y, z.w, z.h);
  if (!Number.isFinite(minX)) return { x: width / 2, y: height / 2, z: 1 };
  const pad = 60;
  const z = clamp(Math.min((width - 2 * pad) / (maxX - minX), (height - 2 * pad) / (maxY - minY)), MIN_Z, 1.2);
  return { z, x: (width - (maxX - minX) * z) / 2 - minX * z, y: (height - (maxY - minY) * z) / 2 - minY * z };
}

/** Point du bord du rectangle sur la droite qui va de son centre vers (tx, ty). */
function borderPoint(cx: number, cy: number, hw: number, hh: number, tx: number, ty: number) {
  const dx = tx - cx;
  const dy = ty - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy };
  const s = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity);
  return { x: cx + dx * s, y: cy + dy * s };
}

type Gesture =
  | { type: "pan"; sx: number; sy: number; vx: number; vy: number; moved: boolean }
  | { type: "card"; id: string; draggable: boolean; sx: number; sy: number; moved: boolean }
  | { type: "link"; from: string };

type Menu =
  | { kind: "newLink"; from: string; to: string; sx: number; sy: number }
  | { kind: "link"; link: Link; sx: number; sy: number };

interface Props {
  ref?: Ref<CanvasHandle>;
  model: Model;
  links: Link[];
  categories: Category[];
  tagsById: Map<string, Tag>;
  now: Date;
  selectedId: string | null;
  isDimmed: (id: string) => boolean;
  onSelect: (id: string | null) => void;
  onMove: (id: string, x: number, y: number) => void;
  onCreateAt: (x: number, y: number) => void;
  onToggleDone: (id: string, done: boolean) => void;
  onCreateLink: (from: string, to: string, type: LinkType) => void;
  onUpdateLinkType: (id: string, type: LinkType) => void;
  onDeleteLink: (id: string) => void;
  onUnpinAll: () => void;
}

export function Canvas({
  ref,
  model,
  links,
  categories,
  tagsById,
  now,
  selectedId,
  isDimmed,
  onSelect,
  onMove,
  onCreateAt,
  onToggleDone,
  onCreateLink,
  onUpdateLinkType,
  onDeleteLink,
  onUnpinAll,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);

  const categoryById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const scene = useMemo(() => computeScene(model, links, categories.map((c) => c.id)), [model, links, categories]);

  const [vp, setVp] = useState<Viewport>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(VIEWPORT_KEY) ?? "null") as Viewport | null;
      if (saved && [saved.x, saved.y, saved.z].every(Number.isFinite)) return saved;
    } catch {
      // valeur illisible : on recadre
    }
    return fitViewport(scene, window.innerWidth, window.innerHeight - 56);
  });
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number } | null>(null);
  const [linkDraft, setLinkDraft] = useState<{ from: string; x: number; y: number } | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);

  useEffect(() => {
    localStorage.setItem(VIEWPORT_KEY, JSON.stringify(vp));
  }, [vp]);

  // Molette = zoom centré sur le curseur. Écouteur natif non passif : React n'autorise pas
  // preventDefault() sur l'événement wheel, et sans lui la page défilerait.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const box = el.getBoundingClientRect();
      const cx = e.clientX - box.left;
      const cy = e.clientY - box.top;
      // Pavé tactile : ctrl+molette = pincement (zoom), molette seule = défilement (déplacement).
      if (!e.ctrlKey && e.deltaMode === 0 && Math.abs(e.deltaX) > 0) {
        setVp((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
        return;
      }
      const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
      setVp((v) => {
        const z = clamp(v.z * factor, MIN_Z, MAX_Z);
        return { z, x: cx - ((cx - v.x) * z) / v.z, y: cy - ((cy - v.y) * z) / v.z };
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      focusTask(id: string) {
        const r = scene.rects.get(id);
        const el = containerRef.current;
        if (!r || !el) return;
        const box = el.getBoundingClientRect();
        // Le panneau d'édition (420 px à droite sur grand écran) s'ouvre en même temps : on centre
        // la carte dans la partie restée visible.
        const width = box.width >= 768 ? box.width - PANEL_W : box.width;
        // Assez grand pour être lisible et déplier ses sous-tâches.
        const z = clamp((width * 0.5) / (r.w * r.k), MIN_Z, MAX_Z);
        const cx = r.x + (r.w * r.k) / 2;
        const cy = r.y + (r.h * r.k) / 2;
        setVp({ z, x: width / 2 - cx * z, y: box.height / 2 - cy * z });
      },
    }),
    [scene],
  );

  // --- Ce qui est dessiné à ce niveau de zoom --------------------------------------------------
  const visible: string[] = [];
  const visibleSet = new Set<string>();
  const expanded = new Set<string>();
  for (const id of scene.order) {
    const r = scene.rects.get(id)!;
    if (r.parent && !expanded.has(r.parent)) continue;
    visible.push(id);
    visibleSet.add(id);
    if (model.views.get(id)!.shownChildren.length && r.w * r.k * vp.z >= EXPAND_SCREEN_W) expanded.add(id);
  }

  const rectOf = (id: string) => {
    const r = scene.rects.get(id)!;
    return drag && r.root === drag.id ? { ...r, x: r.x + drag.dx, y: r.y + drag.dy } : r;
  };
  /** La tâche elle-même si elle est dessinée, sinon son ancêtre dessiné le plus proche. */
  const shownAncestor = (id: string): string | null => {
    let current: string | null = id;
    while (current && !visibleSet.has(current)) current = scene.rects.get(current)?.parent ?? null;
    return current;
  };

  const toWorld = (clientX: number, clientY: number) => {
    const box = containerRef.current!.getBoundingClientRect();
    return { x: (clientX - box.left - vp.x) / vp.z, y: (clientY - box.top - vp.y) / vp.z };
  };

  // --- Gestes -----------------------------------------------------------------------------------
  const capture = (e: PointerEvent) => containerRef.current?.setPointerCapture(e.pointerId);

  const onBackgroundDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    setMenu(null);
    gesture.current = { type: "pan", sx: e.clientX, sy: e.clientY, vx: vp.x, vy: vp.y, moved: false };
    capture(e);
  };

  const onCardDown = (e: PointerEvent, id: string) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setMenu(null);
    // Seules les cartes de premier niveau se déplacent : les sous-tâches sont rangées dans leur parent.
    gesture.current = { type: "card", id, draggable: scene.rects.get(id)!.depth === 0, sx: e.clientX, sy: e.clientY, moved: false };
    capture(e);
  };

  const onHandleDown = (e: PointerEvent, id: string) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setMenu(null);
    gesture.current = { type: "link", from: id };
    setLinkDraft({ from: id, ...toWorld(e.clientX, e.clientY) });
    capture(e);
  };

  const onPointerMove = (e: PointerEvent) => {
    const g = gesture.current;
    if (!g) return;
    if (g.type === "pan") {
      const dx = e.clientX - g.sx;
      const dy = e.clientY - g.sy;
      if (Math.hypot(dx, dy) > DRAG_THRESHOLD) g.moved = true;
      if (g.moved) setVp((v) => ({ ...v, x: g.vx + dx, y: g.vy + dy }));
    } else if (g.type === "card") {
      const dx = e.clientX - g.sx;
      const dy = e.clientY - g.sy;
      if (Math.hypot(dx, dy) > DRAG_THRESHOLD) g.moved = true;
      if (g.moved && g.draggable) setDrag({ id: g.id, dx: dx / vp.z, dy: dy / vp.z });
    } else {
      setLinkDraft({ from: g.from, ...toWorld(e.clientX, e.clientY) });
    }
  };

  const onPointerUp = (e: PointerEvent) => {
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    if (g.type === "pan") {
      if (!g.moved) onSelect(null);
    } else if (g.type === "card") {
      if (!g.moved) onSelect(g.id);
      else if (g.draggable && drag) {
        const r = scene.rects.get(g.id)!;
        onMove(g.id, Math.round(r.x + drag.dx), Math.round(r.y + drag.dy));
      }
      setDrag(null);
    } else {
      setLinkDraft(null);
      const target = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-task-id]");
      const to = target?.dataset.taskId;
      if (to && to !== g.from) {
        const box = containerRef.current!.getBoundingClientRect();
        setMenu({ kind: "newLink", from: g.from, to, sx: e.clientX - box.left, sy: e.clientY - box.top });
      }
    }
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    const { x, y } = toWorld(e.clientX, e.clientY);
    onCreateAt(Math.round(x), Math.round(y));
  };

  const zoomBy = (factor: number) => {
    const el = containerRef.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setVp((v) => {
      const z = clamp(v.z * factor, MIN_Z, MAX_Z);
      return { z, x: width / 2 - ((width / 2 - v.x) * z) / v.z, y: height / 2 - ((height / 2 - v.y) * z) / v.z };
    });
  };

  const fit = () => {
    const el = containerRef.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setVp(fitViewport(scene, width, height));
  };

  // --- Liens ------------------------------------------------------------------------------------
  const edges = links.flatMap((link) => {
    if (!scene.rects.has(link.fromTaskId) || !scene.rects.has(link.toTaskId)) return [];
    const a = shownAncestor(link.fromTaskId);
    const b = shownAncestor(link.toTaskId);
    if (!a || !b || a === b) return [];
    const ra = rectOf(a);
    const rb = rectOf(b);
    const ca = { x: ra.x + (ra.w * ra.k) / 2, y: ra.y + (ra.h * ra.k) / 2 };
    const cb = { x: rb.x + (rb.w * rb.k) / 2, y: rb.y + (rb.h * rb.k) / 2 };
    const p1 = borderPoint(ca.x, ca.y, (ra.w * ra.k) / 2, (ra.h * ra.k) / 2, cb.x, cb.y);
    const p2 = borderPoint(cb.x, cb.y, (rb.w * rb.k) / 2, (rb.h * rb.k) / 2, ca.x, ca.y);
    // Lien rattaché à un ancêtre (sous-tâche pas encore dépliée) : plus discret.
    const proxied = a !== link.fromTaskId || b !== link.toTaskId;
    return [{ link, p1, p2, proxied }];
  });

  const arrow = (p1: { x: number; y: number }, p2: { x: number; y: number }) => {
    const len = 12 / vp.z;
    const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x);
    const left = { x: p2.x - len * Math.cos(angle - 0.4), y: p2.y - len * Math.sin(angle - 0.4) };
    const right = { x: p2.x - len * Math.cos(angle + 0.4), y: p2.y - len * Math.sin(angle + 0.4) };
    return `${p2.x},${p2.y} ${left.x},${left.y} ${right.x},${right.y}`;
  };

  const titleOf = (id: string) => model.byId.get(id)?.title ?? "?";

  return (
    <div
      ref={containerRef}
      className="canvas-grid absolute inset-0 touch-none overflow-hidden select-none"
      style={{ backgroundSize: `${24 * vp.z}px ${24 * vp.z}px`, backgroundPosition: `${vp.x}px ${vp.y}px` }}
      onPointerDown={onBackgroundDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        gesture.current = null;
        setDrag(null);
        setLinkDraft(null);
      }}
      onDoubleClick={onDoubleClick}
    >
      <div className="absolute top-0 left-0" style={{ transform: `translate(${vp.x}px, ${vp.y}px) scale(${vp.z})`, transformOrigin: "0 0" }}>
        {scene.zones.map((zone) => (
          <ZoneBox key={zone.categoryId ?? "none"} zone={zone} category={zone.categoryId ? categoryById.get(zone.categoryId) : undefined} z={vp.z} />
        ))}

        {visible.map((id) => {
          const view = model.views.get(id)!;
          const r = rectOf(id);
          return (
            <Card
              key={id}
              rect={r}
              view={view}
              now={now}
              category={view.categoryId ? categoryById.get(view.categoryId) : undefined}
              tagNames={view.task.tagIds.map((t) => tagsById.get(t)?.name).filter((n): n is string => Boolean(n))}
              expanded={expanded.has(id)}
              selected={selectedId === id}
              dimmed={isDimmed(id)}
              dragging={drag?.id === r.root}
              onPointerDown={(e) => onCardDown(e, id)}
              onHandleDown={(e) => onHandleDown(e, id)}
              onToggleDone={() => onToggleDone(id, !view.task.doneAt)}
            />
          );
        })}

        <svg className="pointer-events-none absolute top-0 left-0 overflow-visible" width={1} height={1}>
          {edges.map(({ link, p1, p2, proxied }) => {
            const blocks = link.type === "blocks";
            const color = blocks ? "#3f3a33" : "#7a7268";
            return (
              <g key={link.id} opacity={proxied ? 0.45 : 0.9}>
                <line
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke={color}
                  strokeWidth={(blocks ? 2 : 1.6) / vp.z}
                  strokeDasharray={blocks ? undefined : `${6 / vp.z} ${5 / vp.z}`}
                />
                {blocks && <polygon points={arrow(p1, p2)} fill={color} />}
                {/* Zone de clic plus large que le trait. */}
                <line
                  x1={p1.x}
                  y1={p1.y}
                  x2={p2.x}
                  y2={p2.y}
                  stroke="transparent"
                  strokeWidth={14 / vp.z}
                  className="pointer-events-auto cursor-pointer"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    const box = containerRef.current!.getBoundingClientRect();
                    setMenu({ kind: "link", link, sx: e.clientX - box.left, sy: e.clientY - box.top });
                  }}
                />
              </g>
            );
          })}
          {linkDraft &&
            (() => {
              const r = rectOf(linkDraft.from);
              return (
                <line
                  x1={r.x + r.w * r.k}
                  y1={r.y + (r.h * r.k) / 2}
                  x2={linkDraft.x}
                  y2={linkDraft.y}
                  stroke="#2f5bd3"
                  strokeWidth={2 / vp.z}
                  strokeDasharray={`${4 / vp.z} ${4 / vp.z}`}
                />
              );
            })()}
        </svg>
      </div>

      {menu && (
        <div
          className="absolute z-20 flex min-w-52 flex-col gap-1 rounded-xl border border-line bg-surface p-2 text-sm shadow-lg"
          style={{ left: menu.sx + 8, top: menu.sy + 8 }}
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          {menu.kind === "newLink" ? (
            <>
              <p className="px-2 pb-1 text-xs text-ink-faint">
                « {titleOf(menu.from)} » → « {titleOf(menu.to)} »
              </p>
              <MenuButton
                onClick={() => {
                  onCreateLink(menu.from, menu.to, "blocks");
                  setMenu(null);
                }}
              >
                Bloque (doit être finie avant)
              </MenuButton>
              <MenuButton
                onClick={() => {
                  onCreateLink(menu.from, menu.to, "related");
                  setMenu(null);
                }}
              >
                Lié à
              </MenuButton>
              <MenuButton onClick={() => setMenu(null)}>Annuler</MenuButton>
            </>
          ) : (
            <>
              <p className="px-2 pb-1 text-xs text-ink-faint">
                « {titleOf(menu.link.fromTaskId)} » {menu.link.type === "blocks" ? "bloque" : "est liée à"} « {titleOf(menu.link.toTaskId)} »
              </p>
              <MenuButton
                onClick={() => {
                  onUpdateLinkType(menu.link.id, menu.link.type === "blocks" ? "related" : "blocks");
                  setMenu(null);
                }}
              >
                {menu.link.type === "blocks" ? "Changer en « lié à »" : "Changer en « bloque »"}
              </MenuButton>
              <MenuButton
                danger
                onClick={() => {
                  onDeleteLink(menu.link.id);
                  setMenu(null);
                }}
              >
                Supprimer le lien
              </MenuButton>
            </>
          )}
        </div>
      )}

      <div
        className="absolute right-3 bottom-3 flex items-center gap-1 rounded-xl border border-line bg-surface/95 p-1 text-sm shadow"
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <ToolButton title="Dézoomer" onClick={() => zoomBy(1 / 1.3)}>
          −
        </ToolButton>
        <span className="w-12 text-center text-xs text-ink-soft tabular-nums">{Math.round(vp.z * 100)} %</span>
        <ToolButton title="Zoomer" onClick={() => zoomBy(1.3)}>
          +
        </ToolButton>
        <ToolButton title="Tout afficher" onClick={fit}>
          Tout voir
        </ToolButton>
        <ToolButton
          title="Retirer toutes les épingles et revenir au placement automatique"
          onClick={() => {
            if (confirm("Retirer toutes les épingles et replacer automatiquement toutes les cartes ?")) onUnpinAll();
          }}
        >
          Réorganiser
        </ToolButton>
      </div>

      {model.roots.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-ink-faint">
          Double-clique n&apos;importe où pour créer une première tâche.
        </div>
      )}
    </div>
  );
}

function ZoneBox({ zone, category, z }: { zone: Zone; category?: Category; z: number }) {
  const color = category?.color ?? "#8a8174";
  return (
    <div
      className="absolute rounded-3xl border-2 border-dashed"
      style={{ left: zone.x, top: zone.y, width: zone.w, height: zone.h, borderColor: `${color}55`, background: `${color}0d` }}
    >
      <span
        className="absolute top-2 left-5 font-semibold whitespace-nowrap"
        // Libellé lisible même de très loin : sa taille compense en partie le dézoom.
        style={{ color, fontSize: clamp(14 / z, 22, 90) }}
      >
        {category?.name ?? "Sans catégorie"}
      </span>
    </div>
  );
}

interface CardProps {
  rect: Rect;
  view: TaskView;
  now: Date;
  category?: Category;
  tagNames: string[];
  expanded: boolean;
  selected: boolean;
  dimmed: boolean;
  dragging: boolean;
  onPointerDown: (e: PointerEvent) => void;
  onHandleDown: (e: PointerEvent) => void;
  onToggleDone: () => void;
}

function Card({ rect, view, now, category, tagNames, expanded, selected, dimmed, dragging, onPointerDown, onHandleDown, onToggleDone }: CardProps) {
  const { task, urgency } = view;
  const done = Boolean(task.doneAt);
  const colors = done ? DONE_COLORS : urgencyColors(urgency.score);
  // Texte proportionnel à la carte : une grosse tâche a aussi un gros titre.
  const t = (rect.w - 170) / 260;
  const titleSize = 15 + 7 * t;
  const metaSize = 12 + 2 * t;

  const meta: Array<{ text: string; strong?: boolean }> = [];
  if (view.dueDate) meta.push({ text: (view.dueInherited ? "↑ " : "") + formatDue(view.dueDate, now), strong: urgency.overdue && !done });
  if (view.duration !== null) meta.push({ text: formatDuration(view.duration) });
  if (view.children.length) meta.push({ text: `${view.doneChildren}/${view.children.length} sous-tâches` });
  if (view.blockedBy.length && !done) meta.push({ text: "⛔ bloquée", strong: true });

  return (
    <div
      data-task-id={task.id}
      className={`group absolute cursor-pointer rounded-2xl border-2 ${dragging ? "shadow-xl" : "shadow-sm"}`}
      style={{
        left: rect.x,
        top: rect.y,
        width: rect.w,
        height: rect.h,
        transform: `scale(${rect.k})`,
        transformOrigin: "0 0",
        background: colors.bg,
        borderColor: urgency.overdue && !done ? "#b42318" : colors.border,
        opacity: dimmed ? 0.25 : 1,
        outline: selected ? "4px solid #2f5bd3" : undefined,
        outlineOffset: 3,
      }}
      onPointerDown={onPointerDown}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {category && <div className="absolute top-3 bottom-3 left-0 w-[6px] rounded-r-full" style={{ background: category.color }} />}
      {task.pinned && rect.depth === 0 && (
        <span className="absolute top-1.5 right-2.5 text-xs opacity-50" title="Épinglée (déplacée à la main)">
          📌
        </span>
      )}

      <div className={`flex h-full flex-col gap-1.5 px-4 ${expanded ? "pt-2.5" : "py-3"}`}>
        <div className="flex items-start gap-2">
          <button
            type="button"
            aria-label={done ? "Rouvrir" : "Terminer"}
            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 text-[11px] font-bold ${done ? "border-ink-soft bg-ink-soft text-white" : "border-ink/40 bg-white/70 hover:border-ink"}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={onToggleDone}
          >
            {done ? "✓" : ""}
          </button>
          <div
            className={`font-semibold leading-snug ${done ? "text-ink-faint line-through" : "text-ink"} ${expanded ? "line-clamp-1" : "line-clamp-3"}`}
            style={{ fontSize: titleSize }}
          >
            {task.title}
          </div>
        </div>
        <div
          className={`flex flex-wrap gap-x-2.5 gap-y-0.5 text-ink-soft ${expanded ? "" : "mt-auto"}`}
          style={{ fontSize: metaSize, maxHeight: expanded ? CHILD.HEADER - 36 : undefined, overflow: "hidden" }}
        >
          {meta.map((m) => (
            <span key={m.text} className={m.strong ? "font-bold text-[#b42318]" : ""}>
              {m.text}
            </span>
          ))}
          {!expanded && tagNames.map((name) => <span key={name}>#{name}</span>)}
        </div>
      </div>

      <div
        title="Tirer pour relier à une autre tâche"
        className="absolute top-1/2 -right-3.5 hidden h-7 w-7 -translate-y-1/2 cursor-crosshair items-center justify-center rounded-full border-2 border-[#2f5bd3] bg-white text-sm font-bold text-[#2f5bd3] shadow group-hover:flex"
        onPointerDown={onHandleDown}
      >
        +
      </div>
    </div>
  );
}

function MenuButton({ children, onClick, danger }: { children: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" className={`rounded-lg px-2 py-1.5 text-left hover:bg-bg ${danger ? "text-[#b42318]" : ""}`} onClick={onClick}>
      {children}
    </button>
  );
}

function ToolButton({ children, onClick, title }: { children: React.ReactNode; onClick: () => void; title: string }) {
  return (
    <button type="button" title={title} className="rounded-lg px-2.5 py-1 hover:bg-bg" onClick={onClick}>
      {children}
    </button>
  );
}
