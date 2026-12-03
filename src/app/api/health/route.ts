import { readFile } from "fs/promises";
import path from "path";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db/client";

// Jamais pré-rendue au build (pas de base à ce moment-là).
export const dynamic = "force-dynamic";

/**
 * Vérification après déploiement (dernière étape de .github/workflows/deploy.yml), publique.
 * 200 seulement si la base répond et que toutes les migrations embarquées sont appliquées ; renvoie
 * le commit de l'image (GIT_SHA, passé au build par deploy.sh) que la CI compare au commit poussé.
 * Même principe que /api/health de `budget`. Ne divulgue que des compteurs.
 */
export async function GET() {
  const commit = process.env.GIT_SHA || null;
  try {
    const journal = JSON.parse(
      await readFile(path.join(process.cwd(), "db/migrations/meta/_journal.json"), "utf-8"),
    ) as { entries: unknown[] };
    const expected = journal.entries.length;
    const [rows] = (await db.execute(sql`SELECT COUNT(*) AS n FROM __drizzle_migrations`)) as unknown as [
      Array<{ n: number | string }>,
    ];
    const applied = Number(rows[0]?.n ?? 0);
    const ok = applied >= expected;
    return Response.json(
      { status: ok ? "ok" : "migrations-pending", commit, migrations: { applied, expected } },
      { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json({ status: "database-unavailable", commit }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
