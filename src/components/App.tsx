"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { logout } from "@/lib/actions/auth";
import { CATEGORY_PALETTE } from "@/lib/domain/color";
import { computeModel } from "@/lib/domain/model";
import type { Board, Category } from "@/lib/domain/types";
import { ArchiveView } from "./ArchiveView";
import { Canvas, type CanvasHandle } from "./Canvas";
import { ListView } from "./ListView";
import { TaskPanel } from "./TaskPanel";
import { useBoard, useOps, type Ops } from "./useBoard";

type View = "canvas" | "list" | "archives";

const WIDE_QUERY = "(min-width: 768px)";
const noopSubscribe = () => () => {};

function subscribeWide(callback: () => void) {
  const mq = window.matchMedia(WIDE_QUERY);
  mq.addEventListener("change", callback);
  return () => mq.removeEventListener("change", callback);
}

/** « Heure courante » rafraîchie chaque minute : les couleurs d'urgence évoluent toutes seules. */
function useNow(intervalMs: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

export function App({ initialBoard }: { initialBoard: Board }) {
  const { board, run, error, clearError } = useBoard(initialBoard);
  const ops = useOps(run);
  const now = useNow(60_000);
  const model = useMemo(() => computeModel(board, now), [board, now]);

  // La zone principale n'est rendue que dans le navigateur : le schéma lit la taille de la
  // fenêtre et le localStorage dès son premier rendu.
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const isWide = useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE_QUERY).matches, () => true);
  const [chosenView, setChosenView] = useState<View | null>(null);
  // Pas de schéma sur téléphone (cahier des charges) : liste par défaut, schéma non proposé.
  const view: View = chosenView === "canvas" && !isWide ? "list" : (chosenView ?? (isWide ? "canvas" : "list"));

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [freshId, setFreshId] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState("");
  const [tagFilter, setTagFilter] = useState("");
  const [query, setQuery] = useState("");
  const [showCategories, setShowCategories] = useState(false);
  const canvasRef = useRef<CanvasHandle>(null);

  const tagsById = useMemo(() => new Map(board.tags.map((t) => [t.id, t])), [board.tags]);
  const selected = selectedId ? model.byId.get(selectedId) : undefined;

  // Filtres : les cartes qui ne correspondent pas sont estompées, pas retirées (le schéma ne bouge pas).
  const isDimmed = (id: string) => {
    const v = model.views.get(id);
    if (!v) return false;
    if (categoryFilter && (categoryFilter === "none" ? v.categoryId !== null : v.categoryId !== categoryFilter)) return true;
    if (tagFilter && !v.task.tagIds.includes(tagFilter)) return true;
    return false;
  };

  const results = query.trim()
    ? model.visible.filter((t) => normalize(t.title).includes(normalize(query.trim()))).slice(0, 8)
    : [];

  const select = (id: string | null) => {
    setSelectedId(id);
    setFreshId(null);
  };

  const createAndOpen = async (input: Record<string, unknown>) => {
    const id = await ops.createTask({ title: "Nouvelle tâche", ...input });
    if (id) {
      setSelectedId(id);
      setFreshId(id);
    }
  };

  // Raccourcis clavier : N = nouvelle tâche, Échap = fermer le panneau.
  const createRef = useRef(createAndOpen);
  useEffect(() => {
    createRef.current = createAndOpen;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest("input, textarea, select, [contenteditable]")) return;
      if (e.key === "Escape") setSelectedId(null);
      if ((e.key === "n" || e.key === "N") && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        void createRef.current({});
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const tabs: Array<{ id: View; label: string; wideOnly?: boolean }> = [
    { id: "canvas", label: "Schéma", wideOnly: true },
    { id: "list", label: "Liste" },
    { id: "archives", label: `Archives${model.archived.length ? ` (${model.archived.length})` : ""}` },
  ];

  return (
    <div className="flex h-dvh flex-col">
      <header className="relative z-40 flex flex-wrap items-center gap-2 border-b border-line bg-surface px-3 py-2">
        <span className="mr-1 font-bold">Tâches</span>
        <nav className="flex rounded-lg bg-bg p-0.5 text-sm">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`${tab.wideOnly ? "hidden md:block" : ""} rounded-md px-2.5 py-1 ${view === tab.id ? "bg-surface font-semibold shadow-sm" : "text-ink-soft"}`}
              onClick={() => setChosenView(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        <div className="relative order-last w-full md:order-none md:w-64">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher…"
            className="w-full rounded-lg border border-line bg-bg px-3 py-1.5 text-sm"
            onKeyDown={(e) => {
              if (e.key === "Escape") setQuery("");
            }}
          />
          {results.length > 0 && (
            <ul className="absolute top-full right-0 left-0 mt-1 overflow-hidden rounded-xl border border-line bg-surface text-sm shadow-lg">
              {results.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    className="w-full truncate px-3 py-2 text-left hover:bg-bg"
                    onClick={() => {
                      setQuery("");
                      select(t.id);
                      if (view === "canvas") canvasRef.current?.focusTask(t.id);
                    }}
                  >
                    {t.title}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="hidden rounded-lg border border-line bg-bg px-2 py-1.5 text-sm md:block"
          aria-label="Filtrer par catégorie"
        >
          <option value="">Toutes catégories</option>
          {board.categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
          <option value="none">Sans catégorie</option>
        </select>
        {board.tags.length > 0 && (
          <select
            value={tagFilter}
            onChange={(e) => setTagFilter(e.target.value)}
            className="hidden rounded-lg border border-line bg-bg px-2 py-1.5 text-sm md:block"
            aria-label="Filtrer par tag"
          >
            <option value="">Tous tags</option>
            {board.tags.map((t) => (
              <option key={t.id} value={t.id}>
                #{t.name}
              </option>
            ))}
          </select>
        )}

        <div className="ml-auto flex items-center gap-1 text-sm">
          <button type="button" title="Nouvelle tâche (N)" className="rounded-lg bg-ink px-3 py-1.5 font-semibold text-white" onClick={() => createAndOpen({})}>
            + Tâche
          </button>
          <button type="button" className="rounded-lg px-2 py-1.5 text-ink-soft hover:bg-bg" onClick={() => setShowCategories(true)}>
            Catégories
          </button>
          <form action={logout}>
            <button type="submit" className="rounded-lg px-2 py-1.5 text-ink-soft hover:bg-bg" title="Se déconnecter" aria-label="Se déconnecter">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="block">
                <path d="M12 3v9" />
                <path d="M6.3 6.3a8 8 0 1 0 11.4 0" />
              </svg>
            </button>
          </form>
        </div>
      </header>

      <main className="relative flex-1 overflow-hidden">
        {mounted && view === "canvas" && (
          <Canvas
            ref={canvasRef}
            model={model}
            links={board.links}
            categories={board.categories}
            tagsById={tagsById}
            now={now}
            selectedId={selectedId}
            isDimmed={isDimmed}
            onSelect={select}
            onMove={ops.moveTask}
            onCreateAt={(x, y) => createAndOpen({ posX: x, posY: y })}
            onToggleDone={ops.setDone}
            onCreateLink={ops.createLink}
            onUpdateLinkType={ops.updateLinkType}
            onDeleteLink={ops.deleteLink}
            onUnpinAll={ops.unpinAll}
          />
        )}
        {mounted && view === "list" && (
          <ListView model={model} categories={board.categories} now={now} ops={ops} selectedId={selectedId} isDimmed={isDimmed} onSelect={select} />
        )}
        {view === "archives" && <ArchiveView model={model} ops={ops} />}

        {selected && model.views.has(selected.id) && (
          <TaskPanel
            key={selected.id}
            task={selected}
            model={model}
            board={board}
            ops={ops}
            autoFocusTitle={freshId === selected.id}
            onClose={() => select(null)}
            onSelect={(id) => {
              select(id);
              if (view === "canvas") canvasRef.current?.focusTask(id);
            }}
          />
        )}

        {showCategories && <CategoryDialog categories={board.categories} ops={ops} onClose={() => setShowCategories(false)} />}

        {error && (
          <div className="absolute bottom-16 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-xl bg-[#b42318] px-4 py-2.5 text-sm text-white shadow-lg">
            {error}
            <button type="button" onClick={clearError} aria-label="Fermer">
              ✕
            </button>
          </div>
        )}
      </main>
    </div>
  );
}

function CategoryDialog({ categories, ops, onClose }: { categories: Category[]; ops: Ops; onClose: () => void }) {
  const [name, setName] = useState("");
  const [color, setColor] = useState(() => CATEGORY_PALETTE[categories.length % CATEGORY_PALETTE.length]);

  return (
    <div className="absolute inset-0 z-50 flex items-start justify-center bg-black/20 p-4 pt-16" onPointerDown={onClose}>
      <div className="w-full max-w-md rounded-2xl bg-surface p-4 shadow-2xl" onPointerDown={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center">
          <h2 className="text-lg font-semibold">Catégories</h2>
          <button type="button" className="ml-auto rounded-lg px-2 py-1 text-ink-soft hover:bg-bg" onClick={onClose} aria-label="Fermer">
            ✕
          </button>
        </div>
        <ul className="mb-4 space-y-2">
          {categories.map((c) => (
            <CategoryRow key={c.id} category={c} ops={ops} />
          ))}
          {categories.length === 0 && <li className="text-sm text-ink-faint">Aucune catégorie pour l&apos;instant.</li>}
        </ul>
        <form
          className="flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!name.trim()) return;
            const result = await ops.createCategory(name, color);
            if (result?.ok) {
              setName("");
              setColor(CATEGORY_PALETTE[(categories.length + 1) % CATEGORY_PALETTE.length]);
            }
          }}
        >
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-9 w-10 rounded" aria-label="Couleur" />
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nouvelle catégorie" className="min-w-0 flex-1 rounded-lg border border-line px-2" />
          <button type="submit" className="rounded-lg bg-ink px-3 text-sm font-semibold text-white">
            Ajouter
          </button>
        </form>
      </div>
    </div>
  );
}

function CategoryRow({ category, ops }: { category: Category; ops: Ops }) {
  const [name, setName] = useState(category.name);
  const [color, setColor] = useState(category.color);
  const save = () => {
    if (name.trim() && (name !== category.name || color !== category.color)) void ops.updateCategory(category.id, name, color);
  };
  return (
    <li className="flex items-center gap-2">
      <input type="color" value={color} onChange={(e) => setColor(e.target.value)} onBlur={save} className="h-9 w-10 rounded" aria-label="Couleur" />
      <input value={name} onChange={(e) => setName(e.target.value)} onBlur={save} className="min-w-0 flex-1 rounded-lg border border-line px-2 py-1.5" />
      <button
        type="button"
        className="rounded-lg px-2 py-1.5 text-sm text-[#b42318] hover:bg-[#fdecea]"
        onClick={() => {
          if (confirm(`Supprimer la catégorie « ${category.name} » ? Ses tâches passeront « sans catégorie ».`)) void ops.deleteCategory(category.id);
        }}
      >
        Supprimer
      </button>
    </li>
  );
}
