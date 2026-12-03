"use client";

import type { Model } from "@/lib/domain/model";
import type { Ops } from "./useBoard";

const dateFormat = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric" });

export function ArchiveView({ model, ops }: { model: Model; ops: Ops }) {
  return (
    <div className="absolute inset-0 overflow-y-auto">
      <div className="mx-auto max-w-2xl p-4">
        <h2 className="mb-1 text-lg font-semibold">Archives</h2>
        <p className="mb-4 text-sm text-ink-soft">
          Les tâches archivées (et leurs sous-tâches) ne sont plus sur le schéma. Restaurer les y remet.
        </p>
        {model.archived.length === 0 ? (
          <p className="text-ink-faint">Rien d&apos;archivé.</p>
        ) : (
          <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
            {model.archived.map((task) => (
              <li key={task.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className={`truncate font-medium ${task.doneAt ? "text-ink-soft line-through" : ""}`}>{task.title}</div>
                  <div className="text-xs text-ink-faint">archivée le {dateFormat.format(new Date(task.archivedAt!))}</div>
                </div>
                <button type="button" className="rounded-lg border border-line px-3 py-1.5 text-sm hover:bg-bg" onClick={() => ops.setArchived(task.id, false)}>
                  Restaurer
                </button>
                <button
                  type="button"
                  className="rounded-lg px-3 py-1.5 text-sm text-[#b42318] hover:bg-[#fdecea]"
                  onClick={() => {
                    if (confirm(`Supprimer définitivement « ${task.title} » et ses sous-tâches ?`)) void ops.deleteTask(task.id);
                  }}
                >
                  Supprimer
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
