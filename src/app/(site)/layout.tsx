import { Suspense } from "react";
import { preconnect } from "react-dom";
import { CookieConsent } from "@/components/CookieConsent";
import { DeferredMarketing } from "@/components/DeferredMarketing";
import { MarketingScripts } from "@/components/MarketingScripts";
import { JsonLd } from "@/components/JsonLd";
import { MobileBottomNav } from "@/components/site/MobileBottomNav";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteHeader } from "@/components/site/SiteHeader";
import { OfflineLeadFlush } from "@/components/site/OfflineLeadFlush";
import { DeferredSiteChat } from "@/components/site/DeferredSiteChat";
import { FavoritesProvider } from "@/lib/favorites";
import { publicPhotoR2Origin } from "@/lib/public-photo-url";
import { localBusinessJsonLd } from "@/lib/seo";
import { getGoogleReviews } from "@/lib/site-content";
import { getPublicSite } from "@/lib/site-settings";
import { getPublicStockBrands } from "@/lib/vehicles";

async function SiteJsonLd() {
  const [publicSite, google, offeredBrands] = await Promise.all([
    getPublicSite(),
    getGoogleReviews(),
    getPublicStockBrands(),
  ]);
  return (
    <JsonLd
      data={localBusinessJsonLd(publicSite, undefined, google, offeredBrands)}
    />
  );
}

export default function SiteLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  // Imagens do estoque vêm no-cors do R2; preconnect antecipa DNS+TLS (web.dev/articles/optimize-lcp).
  preconnect(publicPhotoR2Origin());

  return (
    <FavoritesProvider>
      <div className="site-shell flex min-h-app-screen flex-col" data-stock-scroll="">
        <a
          href="#conteudo"
          className="fixed left-4 top-0 z-[80] inline-flex min-h-11 -translate-y-full items-center bg-brand px-4 py-3 font-display text-sm font-semibold text-cream outline-none transition focus:translate-y-[calc(1rem+env(safe-area-inset-top,0px))] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cream"
        >
          Pular para o conteúdo
        </a>
        <MarketingScripts />
        <DeferredMarketing />
        <Suspense fallback={null}>
          <SiteJsonLd />
        </Suspense>
        <SiteHeader />
        <main id="conteudo" tabIndex={-1} className="flex-1 pt-site-header outline-none">
          {children}
          <CookieConsent />
        </main>
        <SiteFooter />
        <div className="pb-site-nav lg:hidden" aria-hidden="true" />
        <MobileBottomNav />
        <DeferredSiteChat />
        <OfflineLeadFlush />
      </div>
    </FavoritesProvider>
  );
}
