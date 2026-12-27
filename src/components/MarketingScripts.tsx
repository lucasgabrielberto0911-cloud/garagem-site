"use client";

import { useEffect, useState } from "react";
import { GoogleAnalytics } from "@/components/GoogleAnalytics";
import { MetaPixel } from "@/components/MetaPixel";
import {
  CONSENT_EVENT,
  hasMarketingConsent,
  readStoredConsent,
  rememberAdVisit,
  shouldLoadMetaPixel,
  type ConsentChoice,
} from "@/lib/consent";

/**
 * GA só com aceite. Se o visitante escolher "só o essencial", o Meta Pixel não
 * sobe nem dispara (mesmo em visitas de anúncio). Antes da escolha, visita de
 * anúncio mantém atribuição até o visitante decidir. O fbevents entra afterInteractive.
 */
export function MarketingScripts() {
  const [analytics, setAnalytics] = useState(false);
  const [pixel, setPixel] = useState(false);

  useEffect(() => {
    function sync(next?: ConsentChoice | null) {
      const choice = next ?? readStoredConsent();
      const search = window.location.search;
      setAnalytics(hasMarketingConsent(choice));
      setPixel(shouldLoadMetaPixel(choice, search, rememberAdVisit(search)));
    }
    sync();
    function onConsent(event: Event) {
      sync((event as CustomEvent<ConsentChoice>).detail);
    }
    window.addEventListener(CONSENT_EVENT, onConsent);
    return () => window.removeEventListener(CONSENT_EVENT, onConsent);
  }, []);

  if (!pixel && !analytics) return null;
  return (
    <>
      {pixel ? <MetaPixel /> : null}
      {analytics ? <GoogleAnalytics /> : null}
    </>
  );
}
