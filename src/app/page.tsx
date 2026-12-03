import { App } from "@/components/App";
import { requireAuth } from "@/lib/auth/require-auth";
import { loadBoard } from "@/lib/data/board";

// Données personnelles, toujours fraîches : jamais pré-rendu au build.
export const dynamic = "force-dynamic";

export default async function Home() {
  await requireAuth();
  const board = await loadBoard();
  return <App initialBoard={board} />;
}
