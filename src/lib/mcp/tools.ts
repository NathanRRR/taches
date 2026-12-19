import "server-only";
import * as ops from "@/lib/board/operations";
import { loadBoard } from "@/lib/data/board";
import type { Board, DurationUnit } from "@/lib/domain/types";
import { type ServerInfo, type Tool, ToolError } from "./protocol";
import { categoriesOverview, findTask, listTasks, parseListFilters, resolveCategory, taskDetail } from "./views";

// Outils exposés à Claude par /api/mcp. Mêmes opérations et mêmes validations que l'interface
// (lib/board/operations.ts). Pas d'outil de suppression : archiver suffit et reste réversible.

export const SERVER_INFO: ServerInfo = {
  name: "taches",
  version: "1.0.0",
  instructions:
    "Gestionnaire de tâches personnel de l'utilisateur (taches.rivierenathan.fr). Les tâches ont des sous-tâches " +
    "sur plusieurs niveaux ; catégorie et échéance s'héritent de la tâche racine. L'urgence (0-100) combine la " +
    "priorité, l'ancienneté et la proximité de l'échéance. Commencer par list_tasks ; utiliser les id renvoyés " +
    "pour get_task, update_task, complete_task, archive_task. Dates au format AAAA-MM-JJ.",
};

const ID = { type: "string", description: "Identifiant de la tâche (UUID renvoyé par list_tasks)" };

const TASK_FIELDS = {
  description: { type: "string", description: "Notes libres (texte, 20 000 caractères max.)" },
  dueDate: { type: ["string", "null"], description: "Échéance AAAA-MM-JJ, null pour l'enlever" },
  priority: { type: "integer", minimum: 0, maximum: 100, description: "Priorité de 0 à 100 (défaut 30)" },
  durationMinutes: { type: ["integer", "null"], minimum: 1, description: "Durée estimée en minutes (1 jour = 480 min), null pour l'enlever" },
  durationUnit: { type: "string", enum: ["min", "h", "d"], description: "Unité d'affichage de la durée (déduite si absente)" },
  category: {
    type: ["string", "null"],
    description: "Nom (ou id) d'une catégorie existante, null pour aucune. Ignorée pour une sous-tâche (héritée de la racine).",
  },
  parentId: { type: ["string", "null"], description: "Id de la tâche parente (sous-tâche), null pour le premier niveau" },
  tags: { type: "array", items: { type: "string" }, description: "Liste complète des tags (remplace les tags actuels)" },
};

function defaultUnit(minutes: number): DurationUnit {
  if (minutes < 60) return "min";
  if (minutes < 480) return "h";
  return "d";
}

/** Champs MCP → entrée des opérations (mêmes noms, sauf la catégorie désignée par son nom). */
function toTaskInput(args: Record<string, unknown>, board: Board): Record<string, unknown> {
  const input: Record<string, unknown> = {};
  for (const key of ["title", "description", "dueDate", "priority", "durationMinutes", "durationUnit", "parentId"]) {
    if (key in args) input[key] = args[key];
  }
  if ("category" in args) input.categoryId = resolveCategory(board, args.category);
  if (typeof args.durationMinutes === "number" && !("durationUnit" in args)) {
    input.durationUnit = defaultUnit(args.durationMinutes);
  }
  return input;
}

async function detail(id: string) {
  return taskDetail(await loadBoard(), new Date(), id);
}

export const TOOLS: Tool[] = [
  {
    name: "list_tasks",
    description:
      "Liste les tâches, triées par urgence décroissante (comme dans l'appli). Par défaut : les tâches ouvertes, " +
      "sous-tâches comprises (le champ path donne leurs parents).",
    annotations: { title: "Lister les tâches", readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["open", "done", "all", "archived"], description: "Défaut : open" },
        category: { type: "string", description: "Nom de catégorie" },
        tag: { type: "string", description: "Nom de tag" },
        dueBefore: { type: "string", description: "Échéance (héritée comprise) au plus tard ce jour, AAAA-MM-JJ" },
        query: { type: "string", description: "Texte cherché dans le titre et la description" },
        parentId: { type: "string", description: "Seulement les sous-tâches directes de cette tâche" },
        limit: { type: "integer", minimum: 1, maximum: 200, description: "Défaut : 50" },
      },
    },
    handler: async (args) => listTasks(await loadBoard(), new Date(), parseListFilters(args)),
  },
  {
    name: "get_task",
    description: "Détail d'une tâche : description, sous-tâches, liens (bloque / lié à), dates.",
    annotations: { title: "Voir une tâche", readOnlyHint: true },
    inputSchema: { type: "object", properties: { id: ID }, required: ["id"] },
    handler: async (args) => detail(findTask(await loadBoard(), args.id).id),
  },
  {
    name: "list_categories",
    description: "Catégories (avec leur nombre de tâches ouvertes) et tags existants.",
    annotations: { title: "Catégories et tags", readOnlyHint: true },
    inputSchema: { type: "object", properties: {} },
    handler: async () => categoriesOverview(await loadBoard(), new Date()),
  },
  {
    name: "create_task",
    description: "Crée une tâche, ou une sous-tâche avec parentId. Renvoie la tâche créée.",
    annotations: { title: "Créer une tâche", readOnlyHint: false, destructiveHint: false },
    inputSchema: {
      type: "object",
      properties: { title: { type: "string", description: "Titre (300 caractères max.)" }, ...TASK_FIELDS },
      required: ["title"],
    },
    handler: async (args) => {
      const board = await loadBoard();
      const id = await ops.createTask(toTaskInput(args, board));
      if (args.tags !== undefined) await ops.setTaskTags(id, args.tags);
      return detail(id);
    },
  },
  {
    name: "update_task",
    description:
      "Modifie une tâche : seuls les champs fournis changent. Pour la terminer ou l'archiver, utiliser complete_task " +
      "ou archive_task. Renvoie la tâche à jour.",
    annotations: { title: "Modifier une tâche", readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: "object",
      properties: { id: ID, title: { type: "string" }, ...TASK_FIELDS },
      required: ["id"],
    },
    handler: async (args) => {
      const board = await loadBoard();
      const task = findTask(board, args.id);
      const input = toTaskInput(args, board);
      if (Object.keys(input).length) await ops.updateTask(task.id, input);
      if (args.tags !== undefined) await ops.setTaskTags(task.id, args.tags);
      return detail(task.id);
    },
  },
  {
    name: "complete_task",
    description: "Marque une tâche comme terminée (ou la rouvre avec done=false). Ne termine pas ses sous-tâches.",
    annotations: { title: "Terminer une tâche", readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: "object",
      properties: { id: ID, done: { type: "boolean", description: "Défaut : true" } },
      required: ["id"],
    },
    handler: async (args) => {
      const task = findTask(await loadBoard(), args.id);
      if (args.done !== undefined && typeof args.done !== "boolean") throw new ToolError("« done » doit être un booléen");
      await ops.setDone(task.id, args.done !== false);
      return detail(task.id);
    },
  },
  {
    name: "archive_task",
    description:
      "Archive une tâche et ses sous-tâches (elles disparaissent du schéma, restent consultables avec status=archived), " +
      "ou la désarchive avec archived=false.",
    annotations: { title: "Archiver une tâche", readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: "object",
      properties: { id: ID, archived: { type: "boolean", description: "Défaut : true" } },
      required: ["id"],
    },
    handler: async (args) => {
      const task = findTask(await loadBoard(), args.id);
      if (args.archived !== undefined && typeof args.archived !== "boolean") throw new ToolError("« archived » doit être un booléen");
      await ops.setArchived(task.id, args.archived !== false);
      return detail(task.id);
    },
  },
  {
    name: "link_tasks",
    description:
      "Relie deux tâches : type « blocks » (fromId doit être faite avant toId) ou « related ». Remplace un lien " +
      "existant entre les deux.",
    annotations: { title: "Relier deux tâches", readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    inputSchema: {
      type: "object",
      properties: { fromId: ID, toId: ID, type: { type: "string", enum: ["blocks", "related"] } },
      required: ["fromId", "toId", "type"],
    },
    handler: async (args) => {
      const board = await loadBoard();
      const from = findTask(board, args.fromId);
      const to = findTask(board, args.toId);
      await ops.createLink(from.id, to.id, args.type);
      return detail(to.id);
    },
  },
];
