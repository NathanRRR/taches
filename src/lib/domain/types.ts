// Types partagés client/serveur. Les dates voyagent en chaînes ISO (sérialisables par les server
// actions) ; l'échéance est une date calendaire `YYYY-MM-DD`, sans heure ni fuseau.

export type DurationUnit = "min" | "h" | "d";
export type LinkType = "blocks" | "related";

export interface Task {
  id: string;
  parentId: string | null;
  title: string;
  description: string;
  dueDate: string | null; // YYYY-MM-DD
  priority: number; // 0–100
  /** Durée saisie, en minutes. Pour une tâche parente, ignorée sauf si durationOverride. */
  durationMinutes: number | null;
  /** Unité choisie à la saisie, pour réafficher « 2 j » plutôt que « 960 min ». */
  durationUnit: DurationUnit;
  durationOverride: boolean;
  /** Utilisée seulement au premier niveau : les sous-tâches héritent de leur racine. */
  categoryId: string | null;
  doneAt: string | null;
  archivedAt: string | null;
  posX: number | null;
  posY: number | null;
  pinned: boolean;
  createdAt: string;
  tagIds: string[];
}

export interface Link {
  id: string;
  fromTaskId: string;
  toTaskId: string;
  type: LinkType;
}

export interface Category {
  id: string;
  name: string;
  color: string;
}

export interface Tag {
  id: string;
  name: string;
}

export interface Board {
  tasks: Task[];
  links: Link[];
  categories: Category[];
  tags: Tag[];
}
