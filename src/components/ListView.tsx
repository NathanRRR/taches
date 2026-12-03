"use client";

import { useState } from "react";
import { DONE_COLORS, urgencyColors } from "@/lib/domain/color";
import { formatDuration } from "@/lib/domain/effort";
import type { Model } from "@/lib/domain/model";
import type { Category, Task } from "@/lib/domain/types";
import { formatDue } from "@/lib/domain/urgency";
import type { Ops } from "./useBoard";

// Vue liste, pensée pour le téléphone : tâches triées par urgence (mêmes couleurs que le schéma),
// sous-tâches dépliables, ajout rapide en haut.

interface Props {
  model: Model;
  categories: Category[];
  now: Date;
  ops: Ops;
  selectedId: string | null;
  isDimmed: (id: string) => boolean;
  onSelect: (id: string) => void;
}

export function ListView({ model, categories, now, ops, selectedId, isDimmed, onSelect }: Props) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [title, setTitle] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [priority, setPriority] = useState(30);
  const [categoryId, setCategoryId] = useState("");
  const categoryById = new Map(categories.map((c) => [c.id, c]));

  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const row = (task: Task, depth: number): React.ReactNode => {
    const view = model.views.get(task.id)!;
    const done = Boolean(task.doneAt);
    const colors = done ? DONE_COLORS : urgencyColors(view.urgency.score);
    const category = view.categoryId ? categoryById.get(view.categoryId) : undefined;
    const isOpen = open.has(task.id);
    return (
      <li key={task.id}>
        <div
          className={`flex items-center gap-2 border-b border-line py-2.5 pr-3 ${selectedId === task.id ? "bg-[#e8eefc]" : ""}`}
          style={{ paddingLeft: 12 + depth * 22, opacity: isDimmed(task.id) ? 0.3 : 1 }}
        >
          <span className="h-9 w-2 shrink-0 rounded-full" style={{ background: colors.bg, boxShadow: `inset 0 0 0 1.5px ${colors.border}` }} />
          <button
            type="button"
            aria-label={done ? "Rouvrir" : "Terminer"}
            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold ${done ? "border-ink-soft bg-ink-soft text-white" : "border-ink/40"}`}
            onClick={() => ops.setDone(task.id, !done)}
          >
            {done ? "✓" : ""}
          </button>
          <button type="button" className="min-w-0 flex-1 text-left" onClick={() => onSelect(task.id)}>
            <div className={`truncate font-medium ${done ? "text-ink-faint line-through" : ""}`}>{task.title}</div>
            <div className="flex flex-wrap gap-x-2 text-xs text-ink-soft">
              {view.dueDate && (
                <span className={view.urgency.overdue && !done ? "font-bold text-[#b42318]" : ""}>{formatDue(view.dueDate, now)}</span>
              )}
              {view.duration !== null && <span>{formatDuration(view.duration)}</span>}
              {category && depth === 0 && <span style={{ color: category.color }}>{category.name}</span>}
              {view.blockedBy.length > 0 && !done && <span className="font-bold text-[#b42318]">⛔ bloquée</span>}
            </div>
          </button>
          {view.children.length > 0 && (
            <button type="button" className="shrink-0 rounded-lg px-2 py-1 text-xs text-ink-soft hover:bg-bg" onClick={() => toggle(task.id)}>
              {view.doneChildren}/{view.children.length} {isOpen ? "▴" : "▾"}
            </button>
          )}
        </div>
        {isOpen && view.children.length > 0 && <ul>{view.children.map((c) => row(c, depth + 1))}</ul>}
      </li>
    );
  };

  return (
    <div className="absolute inset-0 overflow-y-auto">
      <form
        className="sticky top-0 z-10 flex flex-wrap gap-2 border-b border-line bg-surface p-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!title.trim()) return;
          const input = { title, dueDate: dueDate || null, priority, categoryId: categoryId || null };
          setTitle("");
          setDueDate("");
          await ops.createTask(input);
        }}
      >
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Nouvelle tâche…"
          className="min-w-0 flex-1 basis-full rounded-lg border border-line bg-bg px-3 py-2 sm:basis-auto"
        />
        <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="rounded-lg border border-line bg-bg px-2 py-2 text-sm" aria-label="Échéance" />
        <label className="flex items-center gap-1 text-xs text-ink-soft">
          Priorité
          <input type="range" min={0} max={100} value={priority} onChange={(e) => setPriority(Number(e.target.value))} className="w-20 accent-[#2f5bd3]" />
        </label>
        <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="rounded-lg border border-line bg-bg px-2 py-2 text-sm" aria-label="Catégorie">
          <option value="">Sans catégorie</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <button type="submit" className="rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-white">
          Ajouter
        </button>
      </form>
      {model.roots.length === 0 ? (
        <p className="p-6 text-center text-ink-faint">Aucune tâche pour l&apos;instant.</p>
      ) : (
        <ul className="pb-24">{model.roots.map((t) => row(t, 0))}</ul>
      )}
    </div>
  );
}
