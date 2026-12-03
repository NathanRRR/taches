import "dotenv/config";
import { defineConfig } from "drizzle-kit";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL absent (copier .env.example en .env)");
}

export default defineConfig({
  schema: "./src/lib/db/schema.ts",
  out: "./db/migrations",
  dialect: "mysql",
  dbCredentials: { url: process.env.DATABASE_URL },
});
