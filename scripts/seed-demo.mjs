// Jeu de données de démonstration pour la base de DÉVELOPPEMENT LOCAL.
// Usage : node scripts/seed-demo.mjs — REMPLACE tout le contenu de la base.
// Refuse de tourner ailleurs que sur localhost : ne jamais l'utiliser en prod.
import "dotenv/config";
import mysql from "mysql2/promise";
import { randomUUID as id } from "node:crypto";

const url = new URL(process.env.DATABASE_URL ?? "mysql://invalid");
if (!["localhost", "127.0.0.1"].includes(url.hostname)) {
  console.error(`Refusé : DATABASE_URL pointe vers « ${url.hostname} », pas vers une base locale.`);
  process.exit(1);
}

const db = await mysql.createConnection({ uri: process.env.DATABASE_URL, timezone: "Z" });
const now = new Date();
const day = (n) => {
  const d = new Date(now);
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};
const ago = (n) => new Date(now.getTime() - n * 86_400_000);

for (const table of ["task_tags", "tags", "links", "tasks", "categories"]) await db.query(`DELETE FROM ${table}`);

const cat = {};
for (const [i, [name, color]] of [["Pro", "#2563eb"], ["Perso", "#db2777"], ["VPS", "#0d9488"]].entries()) {
  cat[name] = id();
  await db.query("INSERT INTO categories (id, name, color, sort_order, created_at) VALUES (?,?,?,?,?)", [cat[name], name, color, i, now]);
}

const T = {};
async function task(key, { parent, title, due = null, prio = 30, dur = null, unit = "h", cat: c = null, done = false, age = 1 }) {
  T[key] = id();
  await db.query(
    `INSERT INTO tasks (id, parent_id, title, description, due_date, priority, duration_minutes, duration_unit,
       duration_override, category_id, done_at, pinned, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,0,?,?,0,?,?)`,
    [T[key], parent ? T[parent] : null, title, "", due, prio, dur, unit, c ? cat[c] : null, done ? now : null, ago(age), now],
  );
}

await task("site", { title: "Refonte du site perso", cat: "Pro", prio: 50, due: day(12), age: 10 });
await task("maquette", { parent: "site", title: "Maquette des pages", dur: 240 });
await task("contenu", { parent: "site", title: "Rédiger le contenu", prio: 40 });
await task("c1", { parent: "contenu", title: "Page d'accueil", dur: 90 });
await task("c2", { parent: "contenu", title: "Page projets", dur: 120, done: true });
await task("c3", { parent: "contenu", title: "Page contact", dur: 30, unit: "min" });
await task("mel", { parent: "site", title: "Mise en ligne", dur: 60, due: day(14) });
await task("factures", { title: "Envoyer les factures de novembre", cat: "Pro", prio: 70, due: day(1), dur: 45, unit: "min" });
await task("bilan", { title: "Bilan annuel client", cat: "Pro", prio: 35, due: day(25), dur: 960, unit: "d", age: 3 });
await task("impots", { title: "Déclaration de revenus", cat: "Perso", prio: 60, due: day(-2), dur: 120 });
await task("courses", { title: "Courses de la semaine", cat: "Perso", prio: 20, dur: 60 });
await task("velo", { title: "Réparer le vélo", cat: "Perso", prio: 10, age: 60, dur: 90 });
await task("cadeaux", { title: "Cadeaux de Noël", cat: "Perso", prio: 45, due: day(18) });
await task("k1", { parent: "cadeaux", title: "Liste des idées", dur: 30, unit: "min", done: true });
await task("k2", { parent: "cadeaux", title: "Commander en ligne", dur: 60 });
await task("backup", { title: "Copie des sauvegardes hors VPS", cat: "VPS", prio: 55, dur: 180 });
await task("maj", { title: "Mettre à jour Nextcloud", cat: "VPS", prio: 40, due: day(5), dur: 60 });
await task("deploy", { title: "Déployer l'app Tâches", cat: "VPS", prio: 65, due: day(3) });
await task("d1", { parent: "deploy", title: "DNS taches", dur: 15, unit: "min" });
await task("d2", { parent: "deploy", title: "nginx + certbot", dur: 30, unit: "min" });
await task("d3", { parent: "deploy", title: "Cron de sauvegarde", dur: 20, unit: "min" });
await task("idee", { title: "Lire sur l'auto-hébergement", prio: 5, age: 2 });

const link = (a, b, type) =>
  db.query("INSERT INTO links (id, from_task_id, to_task_id, type, created_at) VALUES (?,?,?,?,?)", [id(), T[a], T[b], type, now]);
await link("maquette", "c1", "blocks");
await link("d1", "d2", "blocks");
await link("backup", "deploy", "related");
await link("factures", "bilan", "related");

const tag = id();
await db.query("INSERT INTO tags (id, name) VALUES (?,?)", [tag, "admin"]);
for (const k of ["factures", "impots"]) await db.query("INSERT INTO task_tags (task_id, tag_id) VALUES (?,?)", [T[k], tag]);

console.log(`Démo chargée : ${Object.keys(T).length} tâches.`);
await db.end();
