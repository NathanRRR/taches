import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // Voir src/test/server-only.ts.
      "server-only": fileURLToPath(new URL("./src/test/server-only.ts", import.meta.url)),
    },
  },
  test: {
    include: ["src/**/*.test.ts"],
    // Les tests de dates raisonnent en heure locale : on fixe le fuseau pour qu'ils donnent le même
    // résultat sur le PC, en CI et sur le VPS.
    env: { TZ: "Europe/Paris" },
  },
});
