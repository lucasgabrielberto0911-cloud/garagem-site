import { adminStatGrid } from "@/components/admin/ui";

export default function Loading() {
  return (
    <div
      className="space-y-5"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <span className="sr-only">Carregando vendas…</span>

      {/* Cabeçalho */}
      <div aria-hidden="true">
        <div className="h-1 w-16 bg-brand-gradient" />
        <div className="skeleton mt-3 h-8 w-40" />
        <div className="skeleton mt-2.5 h-3 w-80 max-w-full" />
      </div>

      {/* 4 KPI cards */}
      <div className="space-y-2.5" aria-hidden="true">
        <div className="skeleton h-3 w-72 max-w-full" />
        <div className={adminStatGrid}>
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="border border-white/10 px-4 py-3.5">
              <div className="skeleton h-2.5 w-24" />
              <div className="skeleton mt-3 h-7 w-24" />
            </div>
          ))}
        </div>
      </div>

      {/* Meta & Placar */}
      <div className="border border-white/10 bg-ink p-4 sm:p-5" aria-hidden="true">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div className="space-y-2">
            <div className="skeleton h-5 w-56 max-w-full" />
            <div className="skeleton h-3 w-64 max-w-full" />
          </div>
          <div className="skeleton h-6 w-28" />
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-7">
            <div className="space-y-2">
              <div className="skeleton h-3 w-28" />
              <div className="skeleton h-2 w-full rounded-full" />
              <div className="skeleton h-3 w-36" />
            </div>
            <div className="space-y-2">
              <div className="skeleton h-3 w-28" />
              <div className="skeleton h-2 w-full rounded-full" />
              <div className="skeleton h-3 w-40" />
            </div>
          </div>
          <div className="border border-white/10 p-3.5 lg:col-span-5">
            <div className="skeleton h-3 w-28" />
            <div className="mt-3 space-y-2">
              <div className="skeleton h-4 w-full" />
              <div className="skeleton h-4 w-4/5" />
            </div>
          </div>
        </div>
      </div>

      {/* Barra de ações e filtros */}
      <div className="space-y-3 border border-white/10 bg-ink/60 p-4" aria-hidden="true">
        <div className="flex flex-col gap-2 lg:flex-row">
          <div className="skeleton h-11 flex-1" />
          <div className="skeleton h-11 w-full lg:w-36" />
          <div className="skeleton h-11 w-full lg:w-48" />
        </div>
        <div className="hidden grid-cols-3 gap-2.5 border-t border-white/10 pt-3 md:grid">
          <div className="skeleton h-11" />
          <div className="skeleton h-11" />
          <div className="skeleton h-11" />
        </div>
      </div>

      {/* Lista / tabela */}
      <div className="space-y-3" aria-hidden="true">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="border border-white/10 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-2">
                <div className="skeleton h-4 w-44" />
                <div className="skeleton h-3 w-32" />
              </div>
              <div className="skeleton h-6 w-28" />
              <div className="skeleton h-5 w-24" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
