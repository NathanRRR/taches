"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { urgencyColors } from "@/lib/domain/color";
import { formatDuration, fromMinutes, toMinutes } from "@/lib/domain/effort";
import type { Model } from "@/lib/domain/model";
import { ancestorIds, descendantIds } from "@/lib/domain/tree";
import type { Board, DurationUnit, LinkType, Task } from "@/lib/domain/types";
import { formatDate } from "@/lib/domain/urgency";
import type { Ops } from "./useBoard";

// Panneau d'édition d'une tâche. Enregistrement automatique : chaque champ modifié part au serveur
// après une courte pause de frappe (et au plus tard à la fermeture du panneau). Le brouillon local
// n'est initialisé qu'à l'ouverture (le parent remonte le composant via key={task.id}) pour que
// les réponses du serveur n'écrasent pas une saisie en cours.

interface Props {
  task: Task;
  model: Model;
  board: Board;
  ops: Ops;
  autoFocusTitle: boolean;
  onClose: () => void;
  onSelect: (id: string) => void;
}

const UNIT_LABELS: Record<DurationUnit, string> = { min: "min", h: "heures", d: "jours (8 h)" };

function durationText(task: Task): string {
  return task.durationMinutes === null ? "" : String(fromMinutes(task.durationMinutes, task.durationUnit)).replace(".", ",");
}

export function TaskPanel({ task, model, board, ops, autoFocusTitle, onClose, onSelect }: Props) {
  const view = model.views.get(task.id);
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description);
  const [priority, setPriority] = useState(task.priority);
  const [durationValue, setDurationValue] = useState(() => durationText(task));
  const [durationUnit, setDurationUnit] = useState<DurationUnit>(task.durationUnit);
  const [tagsText, setTagsText] = useState(() =>
    task.tagIds.map((id) => board.tags.find((t) => t.id === id)?.name).filter(Boolean).join(", "),
  );
  const [newSubtask, setNewSubtask] = useState("");
  const [linkTarget, setLinkTarget] = useState("");
  const [linkType, setLinkType] = useState<LinkType>("blocks");

  // --- Enregistrement différé ------------------------------------------------------------------
  const pending = useRef<Partial<Task>>({});
  const timer = useRef<number | undefined>(undefined);
  const flush = useCallback(() => {
    window.clearTimeout(timer.current);
    const patch = pending.current;
    pending.current = {};
    if (Object.keys(patch).length) void ops.updateTask(task.id, patch);
  }, [ops, task.id]);
  const queue = (patch: Partial<Task>, delay = 600) => {
    Object.assign(pending.current, patch);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, delay);
  };
  useEffect(() => () => flush(), [flush]);

  const titleRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (autoFocusTitle) titleRef.current?.select();
  }, [autoFocusTitle]);

  if (!view) {
    // Tâche archivée ou supprimée entre-temps.
    return null;
  }

  const hasChildren = view.children.length > 0;
  const isRoot = task.parentId === null || !model.views.has(task.parentId);
  const colors = urgencyColors(view.urgency.score);
  const agePoints = Math.round(view.urgency.effectivePriority - task.priority);

  const setDuration = (value: string, unit: DurationUnit) => {
    setDurationValue(value);
    setDurationUnit(unit);
    const n = Number(value.replace(",", "."));
    if (value.trim() === "") queue({ durationMinutes: null, durationUnit: unit });
    else if (Number.isFinite(n) && n > 0) queue({ durationMinutes: toMinutes(n, unit), durationUnit: unit });
  };

  // Tâches proposées comme parent : toutes sauf elle-même et ses descendants (pas de cycle).
  const children = new Map<string | null, Task[]>();
  for (const t of model.visible) {
    const list = children.get(t.parentId);
    if (list) list.push(t);
    else children.set(t.parentId, [t]);
  }
  const excluded = new Set([task.id, ...descendantIds(task.id, children)]);
  const parentOptions = model.visible
    .filter((t) => !excluded.has(t.id))
    .map((t) => ({ id: t.id, label: `${"  ".repeat(ancestorIds(t.id, model.byId).length)}${t.title}` }));

  const taskLinks = board.links.filter((l) => l.fromTaskId === task.id || l.toTaskId === task.id);
  const linkLabel = (l: (typeof taskLinks)[number]) => {
    const other = l.fromTaskId === task.id ? l.toTaskId : l.fromTaskId;
    const prefix = l.type === "related" ? "Lié à" : l.fromTaskId === task.id ? "Bloque" : "Bloquée par";
    return { prefix, other, title: model.byId.get(other)?.title ?? "?" };
  };

  const descendantsCount = descendantIds(task.id, children).length;

  return (
    <aside
      className="absolute inset-0 z-30 flex flex-col overflow-hidden bg-surface shadow-2xl md:inset-y-0 md:right-0 md:left-auto md:w-[420px] md:border-l md:border-line"
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      <div className="h-2 shrink-0" style={{ background: task.doneAt ? "#c9c4bc" : colors.bg }} />
      <div className="flex items-center gap-2 border-b border-line px-4 py-2 text-sm">
        {!isRoot && task.parentId && (
          <button type="button" className="truncate text-ink-soft hover:text-ink" onClick={() => onSelect(task.parentId!)}>
            ↑ {model.byId.get(task.parentId)?.title}
          </button>
        )}
        <button type="button" className="ml-auto rounded-lg px-2 py-1 text-ink-soft hover:bg-bg" onClick={onClose} aria-label="Fermer">
          ✕
        </button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
        <div className="flex items-start gap-3">
          <button
            type="button"
            aria-label={task.doneAt ? "Rouvrir" : "Terminer"}
            className={`mt-1.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold ${task.doneAt ? "border-ink-soft bg-ink-soft text-white" : "border-ink/40 hover:border-ink"}`}
            onClick={() => ops.setDone(task.id, !task.doneAt)}
          >
            {task.doneAt ? "✓" : ""}
          </button>
          <input
            ref={titleRef}
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              if (e.target.value.trim()) queue({ title: e.target.value });
            }}
            className="w-full rounded-lg bg-transparent px-1 py-1 text-xl font-semibold outline-none focus:bg-bg"
            aria-label="Titre"
          />
        </div>

        {!task.doneAt && (
          <div>
            <div className="mb-1 flex justify-between text-xs text-ink-soft">
              <span>Urgence</span>
              <span className="tabular-nums">{Math.round(view.urgency.score * 100)} %</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-bg">
              <div className="h-full rounded-full" style={{ width: `${Math.max(3, view.urgency.score * 100)}%`, background: colors.border }} />
            </div>
          </div>
        )}

        <Field label="Échéance">
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={task.dueDate ?? ""}
              onChange={(e) => queue({ dueDate: e.target.value || null }, 0)}
              className="rounded-lg border border-line bg-surface px-2 py-1.5"
            />
            {task.dueDate && (
              <button type="button" className="text-sm text-ink-soft hover:text-ink" onClick={() => queue({ dueDate: null }, 0)}>
                Retirer
              </button>
            )}
            {!task.dueDate && view.dueInherited && view.dueDate && (
              <span className="text-xs text-ink-faint">hérite du parent : {formatDate(view.dueDate)}</span>
            )}
          </div>
        </Field>

        <Field label={`Priorité : ${priority}`}>
          <input
            type="range"
            min={0}
            max={100}
            value={priority}
            onChange={(e) => {
              setPriority(Number(e.target.value));
              queue({ priority: Number(e.target.value) }, 400);
            }}
            className="w-full accent-[#2f5bd3]"
          />
          {agePoints > 0 && (
            <p className="text-xs text-ink-faint">
              Priorité effective {Math.round(view.urgency.effectivePriority)} (+{agePoints} d&apos;ancienneté)
            </p>
          )}
        </Field>

        <Field label="Durée estimée">
          {hasChildren && (
            <label className="mb-2 flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={task.durationOverride}
                onChange={(e) => {
                  const override = e.target.checked;
                  const patch: Partial<Task> = { durationOverride: override };
                  // On part de la somme actuelle, plus simple à ajuster qu'un champ vide.
                  if (override && task.durationMinutes === null && view.duration !== null) {
                    patch.durationMinutes = view.duration;
                    setDurationValue(String(fromMinutes(view.duration, durationUnit)).replace(".", ","));
                  }
                  queue(patch, 0);
                }}
              />
              Remplacer la somme des sous-tâches ({formatDuration(sumOfChildren(view, model))})
            </label>
          )}
          {(!hasChildren || task.durationOverride) && (
            <div className="flex gap-2">
              <input
                inputMode="decimal"
                value={durationValue}
                placeholder="—"
                onChange={(e) => setDuration(e.target.value, durationUnit)}
                className="w-24 rounded-lg border border-line bg-surface px-2 py-1.5"
                aria-label="Durée"
              />
              <select
                value={durationUnit}
                onChange={(e) => setDuration(durationValue, e.target.value as DurationUnit)}
                className="rounded-lg border border-line bg-surface px-2 py-1.5"
                aria-label="Unité"
              >
                {(Object.keys(UNIT_LABELS) as DurationUnit[]).map((u) => (
                  <option key={u} value={u}>
                    {UNIT_LABELS[u]}
                  </option>
                ))}
              </select>
            </div>
          )}
        </Field>

        {isRoot ? (
          <Field label="Catégorie">
            <select
              value={task.categoryId ?? ""}
              onChange={(e) => queue({ categoryId: e.target.value || null }, 0)}
              className="w-full rounded-lg border border-line bg-surface px-2 py-1.5"
            >
              <option value="">Sans catégorie</option>
              {board.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <p className="text-sm text-ink-soft">
            Catégorie : {board.categories.find((c) => c.id === view.categoryId)?.name ?? "aucune"} (héritée de la tâche principale)
          </p>
        )}

        <Field label="Tags (séparés par des virgules)">
          <input
            value={tagsText}
            list="all-tags"
            onChange={(e) => setTagsText(e.target.value)}
            onBlur={() => ops.setTags(task.id, tagsText.split(","))}
            onKeyDown={(e) => {
              if (e.key === "Enter") ops.setTags(task.id, tagsText.split(","));
            }}
            placeholder="ex. vps, admin"
            className="w-full rounded-lg border border-line bg-surface px-2 py-1.5"
          />
          <datalist id="all-tags">
            {board.tags.map((t) => (
              <option key={t.id} value={t.name} />
            ))}
          </datalist>
        </Field>

        <Field label="Description">
          <textarea
            value={description}
            onChange={(e) => {
              setDescription(e.target.value);
              queue({ description: e.target.value }, 900);
            }}
            rows={4}
            className="w-full rounded-lg border border-line bg-surface px-2 py-1.5"
          />
        </Field>

        <Field label={`Sous-tâches${hasChildren ? ` (${view.doneChildren}/${view.children.length})` : ""}`}>
          <ul className="space-y-1">
            {view.children.map((child) => (
              <li key={child.id} className="flex items-center gap-2">
                <input type="checkbox" checked={Boolean(child.doneAt)} onChange={(e) => ops.setDone(child.id, e.target.checked)} />
                <button
                  type="button"
                  className={`truncate text-left text-sm hover:underline ${child.doneAt ? "text-ink-faint line-through" : ""}`}
                  onClick={() => onSelect(child.id)}
                >
                  {child.title}
                </button>
              </li>
            ))}
          </ul>
          <form
            className="mt-2 flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newSubtask.trim()) return;
              setNewSubtask("");
              await ops.createTask({ title: newSubtask, parentId: task.id });
            }}
          >
            <input
              value={newSubtask}
              onChange={(e) => setNewSubtask(e.target.value)}
              placeholder="Nouvelle sous-tâche…"
              className="w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm"
            />
            <button type="submit" className="rounded-lg bg-ink px-3 text-sm font-semibold text-white">
              +
            </button>
          </form>
        </Field>

        <Field label="Liens">
          <ul className="space-y-1">
            {taskLinks.map((l) => {
              const { prefix, other, title: otherTitle } = linkLabel(l);
              return (
                <li key={l.id} className="flex items-center gap-2 text-sm">
                  <span className="shrink-0 text-ink-soft">{prefix}</span>
                  <button type="button" className="truncate hover:underline" onClick={() => onSelect(other)}>
                    {otherTitle}
                  </button>
                  <button type="button" className="ml-auto text-ink-faint hover:text-[#b42318]" onClick={() => ops.deleteLink(l.id)} aria-label="Supprimer le lien">
                    ✕
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="mt-2 flex gap-2">
            <select value={linkType} onChange={(e) => setLinkType(e.target.value as LinkType)} className="rounded-lg border border-line bg-surface px-1 py-1.5 text-sm">
              <option value="blocks">Bloque</option>
              <option value="related">Lié à</option>
            </select>
            <select value={linkTarget} onChange={(e) => setLinkTarget(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-1 py-1.5 text-sm">
              <option value="">Choisir une tâche…</option>
              {parentOptions
                .filter((o) => o.id !== task.id)
                .map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
            </select>
            <button
              type="button"
              disabled={!linkTarget}
              className="rounded-lg bg-ink px-3 text-sm font-semibold text-white disabled:opacity-30"
              onClick={() => {
                void ops.createLink(task.id, linkTarget, linkType);
                setLinkTarget("");
              }}
            >
              +
            </button>
          </div>
        </Field>

        <Field label="Tâche parente">
          <select
            value={isRoot ? "" : (task.parentId ?? "")}
            onChange={(e) => queue({ parentId: e.target.value || null }, 0)}
            className="w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-sm"
          >
            <option value="">Aucune (premier niveau)</option>
            {parentOptions.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div className="flex gap-2 border-t border-line px-4 py-3 text-sm">
        <button type="button" className="rounded-lg border border-line px-3 py-1.5 hover:bg-bg" onClick={() => ops.setDone(task.id, !task.doneAt)}>
          {task.doneAt ? "Rouvrir" : "Terminer"}
        </button>
        <button
          type="button"
          className="rounded-lg border border-line px-3 py-1.5 hover:bg-bg"
          onClick={() => {
            flush();
            void ops.setArchived(task.id, true);
            onClose();
          }}
        >
          Archiver
        </button>
        <button
          type="button"
          className="ml-auto rounded-lg px-3 py-1.5 text-[#b42318] hover:bg-[#fdecea]"
          onClick={() => {
            const extra = descendantsCount ? ` et ses ${descendantsCount} sous-tâche(s)` : "";
            if (!confirm(`Supprimer définitivement « ${task.title} »${extra} ? (L'archivage, lui, est réversible.)`)) return;
            pending.current = {};
            void ops.deleteTask(task.id);
            onClose();
          }}
        >
          Supprimer
        </button>
      </div>
    </aside>
  );
}

/** Somme des sous-tâches, même quand la tâche a une durée saisie à la main. */
function sumOfChildren(view: NonNullable<ReturnType<Model["views"]["get"]>>, model: Model): number | null {
  const known = view.children.map((c) => model.views.get(c.id)?.duration ?? null).filter((d): d is number => d !== null);
  return known.length ? known.reduce((a, b) => a + b, 0) : null;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 text-xs font-semibold tracking-wide text-ink-soft uppercase">{label}</div>
      {children}
    </div>
  );
}
