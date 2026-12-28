"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

export function VideosLoginForm() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setReady(true);
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const response = await fetch("/api/videos/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          password,
        }),
      });

      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
      };

      if (!response.ok) {
        setError(data.error || "Não foi possível entrar.");
        return;
      }

      router.replace("/");
      router.refresh();
    } catch {
      setError("Sem conexão no momento. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="relative flex min-h-dvh flex-col items-center justify-center bg-asphalt px-[max(1rem,env(safe-area-inset-left))] py-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
      <div
        className="pointer-events-none fixed inset-x-0 top-0 h-1 bg-brand"
        aria-hidden="true"
      />

      <div className="w-full max-w-md">
        <div className="mb-8 flex flex-col items-center text-center">
          {/* eslint-disable-next-line @next/next/no-img-element -- logo estático, sem /_next/image */}
          <img
            src="/branding/logo-wordmark.webp"
            alt="Garagem"
            width={220}
            height={40}
            decoding="async"
            className="h-10 w-auto"
          />
          <span className="mt-3 inline-flex items-center gap-1.5 rounded bg-brand px-3 py-1 font-display text-xs font-bold uppercase tracking-widest text-cream">
            Vídeos
          </span>
          <h1 className="mt-5 font-display text-2xl font-bold tracking-tight text-cream">
            Acesso ao envio de vídeos
          </h1>
          <p className="mt-2 text-sm text-muted">
            Use seu e-mail e senha de administrador da Garagem.
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          autoComplete="on"
          className="rounded-xl border border-white/10 bg-ink p-6"
        >
          <div className="space-y-5">
            <div>
              <label
                htmlFor="videos-email"
                className="mb-2 block text-xs font-semibold uppercase tracking-wider text-muted"
              >
                E-mail
              </label>
              <input
                id="videos-email"
                name="email"
                type="email"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="seu@email.com"
                className="min-h-[48px] w-full rounded-lg border border-white/15 bg-asphalt px-4 py-3 text-base text-cream outline-none transition touch-manipulation focus:border-brand"
              />
            </div>

            <div>
              <label
                htmlFor="videos-password"
                className="mb-2 block text-xs font-semibold uppercase tracking-wider text-muted"
              >
                Senha
              </label>
              <div className="relative">
                <input
                  id="videos-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Sua senha"
                  className="min-h-[48px] w-full rounded-lg border border-white/15 bg-asphalt px-4 py-3 pr-14 text-base text-cream outline-none transition touch-manipulation focus:border-brand"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                  className="absolute right-1 top-1/2 flex h-11 min-w-[44px] -translate-y-1/2 items-center justify-center rounded-md text-xs font-medium text-muted transition touch-manipulation hover:text-cream"
                >
                  {showPassword ? "Ocultar" : "Ver"}
                </button>
              </div>
            </div>
          </div>

          {error ? (
            <p
              role="alert"
              className="mt-4 rounded-lg border border-brand/50 bg-brand/15 px-3.5 py-2.5 text-sm text-cream"
            >
              {error}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={loading || !ready}
            className="mt-6 min-h-[52px] w-full rounded-lg bg-brand px-4 py-3.5 font-display text-base font-bold uppercase tracking-wide text-cream transition touch-manipulation hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? "Entrando…" : "Entrar"}
          </button>
        </form>
      </div>
    </main>
  );
}
