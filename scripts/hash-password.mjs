// Génère la valeur de AUTH_PASSWORD_HASH_B64 : hash bcrypt du mot de passe, encodé en base64.
// Usage : npm run hash-password   (le mot de passe est demandé, il n'apparaît pas dans l'historique)
import bcrypt from "bcryptjs";
import { createInterface } from "node:readline/promises";

const rl = createInterface({ input: process.stdin, output: process.stdout });
const password = await rl.question("Mot de passe : ");
rl.close();

if (password.length < 8) {
  console.error("Mot de passe trop court (8 caractères minimum).");
  process.exit(1);
}

const hash = await bcrypt.hash(password, 12);
console.log(`\nAUTH_PASSWORD_HASH_B64=${Buffer.from(hash, "utf-8").toString("base64")}`);
