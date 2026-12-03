import { login } from "@/lib/actions/auth";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <div className="flex min-h-dvh items-center justify-center px-6">
      <form action={login} className="flex w-full max-w-xs flex-col gap-4">
        <h1 className="text-center text-2xl font-bold">Tâches</h1>
        <input
          type="password"
          name="password"
          required
          autoFocus
          autoComplete="current-password"
          placeholder="Mot de passe"
          aria-label="Mot de passe"
          className="rounded-xl border border-line bg-surface px-4 py-3"
        />
        {error && <p className="text-sm text-[#b42318]">Mot de passe incorrect.</p>}
        <button type="submit" className="rounded-xl bg-ink py-3 font-semibold text-white">
          Se connecter
        </button>
      </form>
    </div>
  );
}
