import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import * as schema from "./schema";

// Pas de validation au chargement du module : l'étape de build Next.js importe ce fichier sans
// .env réel (build de l'image Docker). mysql2 échoue à la première requête si l'URL manque.
// timezone "Z" : les DATETIME sont écrits et relus en UTC. Sans ce réglage, mysql2 utilise l'heure
// locale du serveur et décale silencieusement les dates (piège rencontré sur `budget`).
const pool = mysql.createPool({ uri: process.env.DATABASE_URL ?? "", timezone: "Z" });

export const db = drizzle(pool, { schema, mode: "default" });
