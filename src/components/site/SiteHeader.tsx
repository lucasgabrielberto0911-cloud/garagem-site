"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  IconClose,
  IconMenu,
  IconPhone,
  IconWhatsApp,
} from "@/components/site/icons";
import { FavoritesLink } from "@/components/site/FavoritesLink";
import { ChatOpenButton } from "@/components/site/ChatOpenButton";
import { InstallAppHeaderButton, InstallAppMenuItem } from "@/components/site/InstallAppButton";
import { SiteWordmark } from "@/components/site/SiteWordmark";
import { usePageWhatsAppTarget } from "@/components/site/usePageWhatsAppHref";
import { handleFocusTrap } from "@/lib/focus-trap";
import { trackCatalogWhatsAppClick, trackWhatsAppClick } from "@/lib/meta-pixel";
import {
  DESKTOP_NAV_LINKS,
  NAV_LINKS,
  PHONES,
  SECONDARY_LINKS,
  site,
  headerWordmarkPriority,
  telUrl,
} from "@/lib/site";
import { whatsappPreconnectHandlers } from "@/lib/whatsapp-preconnect";

export function SiteHeader() {
  const pathname = usePathname();
  const whatsapp = usePageWhatsAppTarget();
  const whatsappHref = whatsapp.href;
  const whatsappRef = {
    vehicleId: whatsapp.vehicleId,
    slug: whatsapp.slug,
  };
  const [open, setOpen] = useState(false);
  // Entrada extra no histórico enquanto o menu está aberto: o "voltar" do
  // celular fecha o menu em vez de sair da página (ex.: ficha do veículo).
  const menuHistoryEntry = useRef(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const onVehiclePage = /^\/estoque\/[^/]+/.test(pathname);

  const openMenu = useCallback(() => {
    window.history.pushState({ siteNavMenu: true }, "");
    menuHistoryEntry.current = true;
    setOpen(true);
  }, []);

  const closeMenu = useCallback(() => {
    setOpen(false);
    if (menuHistoryEntry.current) {
      menuHistoryEntry.current = false;
      window.history.back();
    }
  }, []);

  // Links do menu usam `replace`, que substitui a entrada extra do histórico.
  const closeMenuForNavigation = useCallback(() => {
    menuHistoryEntry.current = false;
    setOpen(false);
  }, []);

  useEffect(() => {
    menuHistoryEntry.current = false;
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    function onPopState() {
      menuHistoryEntry.current = false;
      setOpen(false);
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [open]);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    if (open) {
      document.body.setAttribute("data-nav-open", "");
    } else {
      document.body.removeAttribute("data-nav-open");
    }
    return () => {
      document.body.style.overflow = "";
      document.body.removeAttribute("data-nav-open");
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      closeButtonRef.current?.focus();
    });
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu();
        return;
      }
      if (menuRef.current) {
        handleFocusTrap(event, menuRef.current);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, closeMenu]);

  return (
    <>
      {/* Asfalto sólido. Com 98% a foto da ficha vazava no zoom, sem o desfoque. */}
      <header className="fixed inset-x-0 top-0 z-50 border-b border-white/15 bg-asphalt pt-safe pl-safe pr-safe">
        <div
          data-site-container=""
          className="mx-auto flex h-[72px] w-full max-w-[90rem] items-center gap-3 px-4 sm:gap-5 sm:px-6 lg:h-[76px] lg:gap-8 lg:px-8 xl:gap-10"
        >
          <Link
            href="/"
            prefetch={false}
            className="site-header-brand flex shrink-0 items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-offset-4"
            aria-label={`${site.name} — página inicial`}
          >
            <SiteWordmark
              size="header"
              priority={
                pathname === "/estoque" || pathname.startsWith("/seminovos")
                  ? false
                  : headerWordmarkPriority(pathname)
              }
            />
          </Link>

          <nav
            className="hidden flex-1 items-center justify-center gap-x-1 lg:flex xl:gap-x-2"
            aria-label="Menu principal"
          >
            {DESKTOP_NAV_LINKS.map((link) => {
              const active = pathname.startsWith(link.href);
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  prefetch={false}
                  aria-current={active ? "page" : undefined}
                  className={`group relative shrink-0 whitespace-nowrap px-2.5 py-2.5 font-display text-[13px] font-semibold tracking-wide transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand xl:px-3.5 xl:text-[14px] ${
                    active ? "text-cream" : "text-cream/80 hover:text-cream"
                  }`}
                >
                  {link.label}
                  <span
                    className={`absolute inset-x-2.5 -bottom-0.5 h-0.5 transition xl:inset-x-3.5 ${
                      active
                        ? "bg-brand-gradient"
                        : "bg-white/0 group-hover:bg-white/35 group-focus-visible:bg-white/35"
                    }`}
                    aria-hidden="true"
                  />
                </Link>
              );
            })}
          </nav>

          <div className="ml-auto flex shrink-0 items-center justify-end gap-2 sm:gap-2.5 lg:ml-0 xl:gap-3">
            <a
              href={telUrl()}
              className="hidden items-center gap-2 whitespace-nowrap px-1.5 py-2 text-sm text-cream/80 transition hover:text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand xl:flex"
            >
              <IconPhone className="h-4 w-4" />
              <span className="font-medium">{site.phoneLabel}</span>
            </a>

            <FavoritesLink />

            <div className="hidden sm:contents"><InstallAppHeaderButton /></div>

            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              {...whatsappPreconnectHandlers(whatsappHref)}
              onClick={() => {
                trackWhatsAppClick("header", whatsappRef);
                trackCatalogWhatsAppClick(whatsapp.catalogParams);
              }}
              className="hidden h-11 shrink-0 items-center gap-2 bg-brand px-3.5 font-display text-xs font-semibold uppercase tracking-wide text-cream transition hover:bg-brand-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cream focus-visible:ring-offset-2 focus-visible:ring-offset-asphalt sm:inline-flex xl:px-4 xl:text-sm"
            >
              <IconWhatsApp className="h-4 w-4" />
              WhatsApp
            </a>

            <button
              type="button"
              onClick={() => (open ? closeMenu() : openMenu())}
              aria-expanded={open}
              aria-controls="menu-mobile"
              aria-label={open ? "Fechar menu" : "Abrir menu"}
              className="inline-flex h-11 w-11 items-center justify-center border border-white/20 text-cream transition hover:border-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand touch-manipulation lg:hidden"
            >
              {open ? (
                <IconClose className="h-5 w-5" />
              ) : (
                <IconMenu className="h-5 w-5" />
              )}
            </button>
            <ChatOpenButton
              source="header-mobile"
              size="compact"
              variant="solid"
              className="mobile-header-help h-11 w-11 shrink-0 gap-1.5 rounded-full px-0 min-[400px]:w-auto min-[400px]:px-3 [&_svg]:h-5 [&_svg]:w-5"
            >
              <span className="max-[399px]:sr-only">Ajuda</span>
            </ChatOpenButton>
          </div>
        </div>
      </header>

      {open ? (
        <div
          ref={menuRef}
          role="dialog"
          aria-modal="true"
          aria-label="Menu principal"
          className="fixed inset-0 z-[70] lg:hidden"
          id="menu-mobile"
        >
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            onClick={closeMenu}
            aria-hidden="true"
          />
          <div className="relative mt-[calc(4.5rem+1px+env(safe-area-inset-top,0px))] h-[calc(100dvh-4.5rem-1px-env(safe-area-inset-top,0px))] max-h-[calc(100dvh-4.5rem-1px-env(safe-area-inset-top,0px))] overflow-y-auto overscroll-contain border-t border-white/15 bg-asphalt pl-safe pr-safe animate-slide-up pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))]">
            <nav className="px-5 py-4" aria-label="Menu mobile">
              <button
                ref={closeButtonRef}
                type="button"
                onClick={closeMenu}
                className="mb-3 flex min-h-[52px] w-full items-center justify-center gap-2.5 border border-white/25 px-4 py-3 font-display text-base font-semibold text-cream transition hover:border-brand active:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand touch-manipulation"
              >
                <IconClose className="h-5 w-5" />
                {onVehiclePage ? "Fechar e voltar ao anúncio" : "Fechar"}
              </button>
              <ul className="space-y-1">
                {NAV_LINKS.map((link) => {
                  const active =
                    link.href === "/"
                      ? pathname === "/"
                      : pathname.startsWith(link.href);
                  return (
                    <li key={link.href}>
                      <Link
                        href={link.href}
                        prefetch={false}
                        replace
                        onClick={closeMenuForNavigation}
                        aria-current={active ? "page" : undefined}
                        className={`flex min-h-[52px] items-center justify-center px-4 py-4 font-display text-base font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand touch-manipulation ${
                          active
                            ? "bg-brand/10 text-cream"
                            : "text-cream active:bg-white/5"
                        }`}
                      >
                        {link.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>

              <ul className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-2 border-t border-white/15 px-4 pt-4">
                {SECONDARY_LINKS.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      prefetch={false}
                      replace
                      onClick={closeMenuForNavigation}
                      className="inline-flex min-h-11 items-center px-2 text-sm text-cream/85 transition hover:text-cream active:text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand touch-manipulation"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>

              <InstallAppMenuItem onClose={closeMenu} />

              <div className="mt-4 space-y-3 border-t border-white/15 pt-5">
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  {...whatsappPreconnectHandlers(whatsappHref)}
                  onClick={() => {
                    trackWhatsAppClick("header-menu", whatsappRef);
                    trackCatalogWhatsAppClick(whatsapp.catalogParams);
                    closeMenu();
                  }}
                  className="flex min-h-[52px] w-full items-center justify-center gap-2.5 bg-[#25D366] px-4 py-4 font-display text-base font-semibold text-asphalt transition hover:bg-[#1fbe5a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cream focus-visible:ring-offset-2 focus-visible:ring-offset-asphalt touch-manipulation"
                >
                  <IconWhatsApp className="h-5 w-5" />
                  Falar no WhatsApp
                </a>
                {PHONES.map((phone, index) => (
                  <a
                    key={phone.digits}
                    href={telUrl(index)}
                    onClick={closeMenu}
                    className="flex min-h-[52px] w-full items-center justify-center gap-2.5 border border-brand/60 px-4 py-4 font-display text-base font-semibold text-brand-light transition hover:border-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand touch-manipulation"
                  >
                    <IconPhone className="h-5 w-5" />
                    <span>{phone.label}</span>
                  </a>
                ))}
              </div>
            </nav>
          </div>
        </div>
      ) : null}
    </>
  );
}
