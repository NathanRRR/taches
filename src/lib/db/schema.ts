import {
  boolean,
  date,
  datetime,
  double,
  index,
  int,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  text,
  uniqueIndex,
  varchar,
  type AnyMySqlColumn,
} from "drizzle-orm/mysql-core";

// Identifiants : UUID générés côté application (crypto.randomUUID), comme dans `budget`.
// Dates : DATETIME en UTC (le pool mysql2 est en timezone "Z", voir client.ts) ; l'échéance est
// une date calendaire sans heure (DATE, lue en chaîne `YYYY-MM-DD`).

export const categories = mysqlTable(
  "categories",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    name: varchar("name", { length: 80 }).notNull(),
    color: varchar("color", { length: 7 }).notNull(),
    sortOrder: int("sort_order").notNull().default(0),
    createdAt: datetime("created_at").notNull(),
  },
  (t) => [uniqueIndex("categories_name_uq").on(t.name)],
);

export const tasks = mysqlTable(
  "tasks",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    // Supprimer une tâche supprime ses sous-tâches (le code les supprime aussi explicitement, voir
    // actions/board.ts : InnoDB limite la cascade à 15 niveaux).
    parentId: varchar("parent_id", { length: 36 }).references((): AnyMySqlColumn => tasks.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 300 }).notNull(),
    description: text("description").notNull(),
    dueDate: date("due_date", { mode: "string" }),
    priority: int("priority").notNull().default(30),
    durationMinutes: int("duration_minutes"),
    durationUnit: mysqlEnum("duration_unit", ["min", "h", "d"]).notNull().default("h"),
    durationOverride: boolean("duration_override").notNull().default(false),
    categoryId: varchar("category_id", { length: 36 }).references(() => categories.id, { onDelete: "set null" }),
    doneAt: datetime("done_at"),
    archivedAt: datetime("archived_at"),
    posX: double("pos_x"),
    posY: double("pos_y"),
    pinned: boolean("pinned").notNull().default(false),
    createdAt: datetime("created_at").notNull(),
    updatedAt: datetime("updated_at").notNull(),
  },
  (t) => [index("tasks_parent_idx").on(t.parentId)],
);

export const links = mysqlTable(
  "links",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    fromTaskId: varchar("from_task_id", { length: 36 })
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    toTaskId: varchar("to_task_id", { length: 36 })
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    type: mysqlEnum("type", ["blocks", "related"]).notNull(),
    createdAt: datetime("created_at").notNull(),
  },
  (t) => [uniqueIndex("links_pair_uq").on(t.fromTaskId, t.toTaskId)],
);

export const tags = mysqlTable(
  "tags",
  {
    id: varchar("id", { length: 36 }).primaryKey(),
    name: varchar("name", { length: 60 }).notNull(),
  },
  (t) => [uniqueIndex("tags_name_uq").on(t.name)],
);

export const taskTags = mysqlTable(
  "task_tags",
  {
    taskId: varchar("task_id", { length: 36 })
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    tagId: varchar("tag_id", { length: 36 })
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.tagId] })],
);
