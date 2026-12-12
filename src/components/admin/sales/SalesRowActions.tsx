"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  IconClipboard,
  IconMore,
  IconPencil,
  IconTrash,
} from "@/components/admin/icons";
import { IconWhatsApp } from "@/components/site/icons";

type SalesRowActionsProps = {
  waDigits: string;
  isHistorical: boolean;
  missingContract: boolean;
  onEdit: () => void;
  onOpenContract: () => void;
  onRequestDelete: () => void;
};

type MenuCoords = {
  top: number;
  left: number;
  maxHeight: number;
};

const MENU_WIDTH = 224; // w-56
const ESTIMATED_MENU_HEIGHT = 196;
const VIEWPORT_GAP = 8;

function computeMenuCoords(rect: DOMRect, menuHeight: number): MenuCoords {
  const maxHeight = Math.max(88, window.innerHeight - VIEWPORT_GAP * 2);
  const effectiveHeight = Math.min(menuHeight, maxHeight);
  const spaceBelow = window.innerHeight - rect.bottom - VIEWPORT_GAP;
  const spaceAbove = rect.top - VIEWPORT_GAP;

  const openUpward = spaceBelow < effectiveHeight && spaceAbove > spaceBelow;
  const rawTop = openUpward
    ? rect.top - effectiveHeight - 4
    : rect.bottom + 4;
  const maxTop = Math.max(
    VIEWPORT_GAP,
    window.innerHeight - effectiveHeight - VIEWPORT_GAP,
  );
  const top = Math.max(VIEWPORT_GAP, Math.min(rawTop, maxTop));

  const rawLeft = rect.right - MENU_WIDTH;
  const maxLeft = Math.max(
    VIEWPORT_GAP,
    window.innerWidth - MENU_WIDTH - VIEWPORT_GAP,
  );
  const left = Math.max(VIEWPORT_GAP, Math.min(rawLeft, maxLeft));

  return { top, left, maxHeight };
}

export function SalesRowActions({
  waDigits,
  isHistorical,
  missingContract,
  onEdit,
  onOpenContract,
  onRequestDelete,
}: SalesRowActionsProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [menuCoords, setMenuCoords] = useState<MenuCoords | null>(null);
  const initialFocusRef = useRef<"first" | "last">("first");
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  function openMenu(initialFocus: "first" | "last") {
    initialFocusRef.current = initialFocus;
    if (triggerRef.current) {
      setMenuCoords(
        computeMenuCoords(
          triggerRef.current.getBoundingClientRect(),
          ESTIMATED_MENU_HEIGHT,
        ),
      );
    }
    setMenuOpen(true);
  }

  useLayoutEffect(() => {
    if (!menuOpen || !triggerRef.current || !menuRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const measuredHeight = menuRef.current.scrollHeight || ESTIMATED_MENU_HEIGHT;
    setMenuCoords(computeMenuCoords(rect, measuredHeight));
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;

    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (
        menuRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      ) {
        return;
      }
      setMenuOpen(false);
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setMenuOpen(false);
        triggerRef.current?.focus();
      }
    }

    function handleViewportChange(event: Event) {
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) {
        return;
      }
      if (!triggerRef.current) {
        setMenuOpen(false);
        return;
      }
      const rect = triggerRef.current.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > window.innerHeight) {
        const focusInsideMenu = Boolean(
          menuRef.current &&
            document.activeElement instanceof Node &&
            menuRef.current.contains(document.activeElement),
        );
        setMenuOpen(false);
        if (focusInsideMenu) {
          triggerRef.current.focus({ preventScroll: true });
        }
        return;
      }
      const measuredHeight = menuRef.current?.scrollHeight || ESTIMATED_MENU_HEIGHT;
      setMenuCoords(computeMenuCoords(rect, measuredHeight));
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", handleViewportChange, true);
    window.addEventListener("resize", handleViewportChange);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", handleViewportChange, true);
      window.removeEventListener("resize", handleViewportChange);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [],
    );
    if (items.length === 0) return;
    const targetIndex =
      initialFocusRef.current === "last" ? items.length - 1 : 0;
    setActiveIndex(targetIndex);
    items[targetIndex]?.focus({ preventScroll: true });
  }, [menuOpen]);

  function handleMenuKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [],
    );
    if (items.length === 0) return;
    const currentIndex = items.findIndex(
      (element) => element === document.activeElement,
    );
    const safeIndex = currentIndex >= 0 ? currentIndex : activeIndex;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = (safeIndex + 1) % items.length;
      setActiveIndex(next);
      items[next]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      const next = (safeIndex - 1 + items.length) % items.length;
      setActiveIndex(next);
      items[next]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      setActiveIndex(0);
      items[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      const last = items.length - 1;
      setActiveIndex(last);
      items[last]?.focus();
    } else if (event.key === "Tab") {
      // Devolve o foco ao botão gatilho antes do Tab padrão para continuar
      // a ordem natural de tabulação da tabela (mesmo estando em portal).
      triggerRef.current?.focus();
      setMenuOpen(false);
    }
  }

  type MenuEntry =
    | {
        kind: "button";
        key: string;
        label: string;
        danger?: boolean;
        onSelect: () => void;
      }
    | {
        kind: "link";
        key: string;
        label: string;
        href: string;
      };

  const primaryEntries: MenuEntry[] = [];
  if (!isHistorical) {
    primaryEntries.push({
      kind: "button",
      key: "contract",
      label: missingContract ? "Gerar contrato" : "Abrir venda e documentos",
      onSelect: onOpenContract,
    });
  }
  primaryEntries.push({
    kind: "button",
    key: "edit",
    label: "Editar dados da venda",
    onSelect: onEdit,
  });
  if (waDigits) {
    primaryEntries.push({
      kind: "link",
      key: "whatsapp",
      label: "Conversar no WhatsApp",
      href: `https://wa.me/55${waDigits}`,
    });
  }
  const deleteEntry: MenuEntry = {
    kind: "button",
    key: "delete",
    label: "Desfazer venda",
    danger: true,
    onSelect: onRequestDelete,
  };
  const deleteIndex = primaryEntries.length;

  const baseMobileBtn =
    "inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 border border-white/15 bg-asphalt/50 px-3 py-2 text-xs font-medium text-cream transition touch-manipulation hover:border-white/30 hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand";

  const portalMenu =
    menuOpen && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-label="Ações da venda"
            onKeyDown={handleMenuKeyDown}
            style={
              menuCoords
                ? {
                    top: menuCoords.top,
                    left: menuCoords.left,
                    width: MENU_WIDTH,
                    maxHeight: menuCoords.maxHeight,
                  }
                : { top: -9999, left: -9999, width: MENU_WIDTH }
            }
            className="fixed z-50 overflow-y-auto border border-white/15 bg-ink py-1 shadow-xl"
          >
            {primaryEntries.map((entry, idx) =>
              entry.kind === "link" ? (
                <a
                  key={entry.key}
                  href={entry.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  role="menuitem"
                  tabIndex={activeIndex === idx ? 0 : -1}
                  onFocus={() => setActiveIndex(idx)}
                  onClick={() => setMenuOpen(false)}
                  className="flex min-h-[44px] w-full items-center px-3.5 text-left text-xs text-cream transition hover:bg-white/[0.06] focus-visible:bg-white/[0.08] focus-visible:outline-none"
                >
                  {entry.label}
                </a>
              ) : (
                <button
                  key={entry.key}
                  type="button"
                  role="menuitem"
                  tabIndex={activeIndex === idx ? 0 : -1}
                  onFocus={() => setActiveIndex(idx)}
                  onClick={() => {
                    setMenuOpen(false);
                    entry.onSelect();
                  }}
                  className="flex min-h-[44px] w-full items-center px-3.5 text-left text-xs text-cream transition hover:bg-white/[0.06] focus-visible:bg-white/[0.08] focus-visible:outline-none"
                >
                  {entry.label}
                </button>
              ),
            )}

            <div className="my-1 border-t border-white/10" role="separator" />

            <button
              type="button"
              role="menuitem"
              tabIndex={activeIndex === deleteIndex ? 0 : -1}
              onFocus={() => setActiveIndex(deleteIndex)}
              onClick={() => {
                setMenuOpen(false);
                deleteEntry.onSelect();
              }}
              className="flex min-h-[44px] w-full items-center px-3.5 text-left text-xs font-medium text-red-400 transition hover:bg-brand/15 hover:text-cream focus-visible:bg-brand/15 focus-visible:outline-none"
            >
              {deleteEntry.label}
            </button>
          </div>,
          document.body,
        )
      : null;

  return (
    <div className="relative grid grid-cols-2 gap-2 lg:flex lg:items-center lg:justify-end lg:gap-1">
      {waDigits ? (
        <a
          href={`https://wa.me/55${waDigits}`}
          target="_blank"
          rel="noopener noreferrer"
          className={`${baseMobileBtn} lg:h-11 lg:w-11 lg:shrink-0 lg:border-transparent lg:bg-transparent lg:px-0 lg:text-cream/80 lg:hover:border-white/15 lg:hover:text-cream`}
          aria-label="WhatsApp do cliente"
          title="WhatsApp do cliente"
        >
          <IconWhatsApp className="h-4 w-4 shrink-0" />
          <span className="lg:sr-only">WhatsApp</span>
        </a>
      ) : null}

      {!isHistorical ? (
        <button
          type="button"
          onClick={onOpenContract}
          className={
            missingContract
              ? `${baseMobileBtn} border-brand/50 bg-brand/15 text-red-300 hover:border-brand hover:bg-brand/25 lg:h-11 lg:w-11 lg:shrink-0 lg:px-0`
              : `${baseMobileBtn} lg:h-11 lg:w-11 lg:shrink-0 lg:border-transparent lg:bg-transparent lg:px-0 lg:text-cream/80 lg:hover:border-white/15 lg:hover:text-cream`
          }
          aria-label={
            missingContract ? "Gerar contrato" : "Ver venda/documentos"
          }
          title={
            missingContract
              ? "Gerar contrato — esta venda ainda não tem contrato emitido"
              : "Ver venda e documentos"
          }
        >
          <IconClipboard className="h-4 w-4 shrink-0" />
          <span className="lg:sr-only">
            {missingContract ? "Gerar contrato" : "Documentos"}
          </span>
        </button>
      ) : null}

      <button
        type="button"
        onClick={onEdit}
        className={`${baseMobileBtn} lg:h-11 lg:w-11 lg:shrink-0 lg:border-transparent lg:bg-transparent lg:px-0 lg:text-cream/80 lg:hover:border-white/15 lg:hover:text-cream`}
        aria-label="Editar venda"
        title="Editar venda"
      >
        <IconPencil className="h-4 w-4 shrink-0" />
        <span className="lg:sr-only">Editar</span>
      </button>

      {/* Separador visual entre ações normais e destrutiva no desktop */}
      <span
        className="mx-0.5 hidden h-5 w-px bg-white/15 lg:inline-block"
        aria-hidden="true"
      />

      <button
        type="button"
        onClick={onRequestDelete}
        className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 border border-brand/50 bg-transparent px-3 py-2 text-xs font-medium text-red-400 transition touch-manipulation hover:border-brand hover:bg-brand/15 hover:text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:h-11 lg:w-11 lg:shrink-0 lg:px-0"
        aria-label="Desfazer venda"
        title="Desfazer venda"
      >
        <IconTrash className="h-4 w-4 shrink-0" />
        <span className="lg:sr-only">Desfazer</span>
      </button>

      {/* Menu acessível por teclado no desktop (portal sem recorte, setas, Tab e Esc) */}
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          if (menuOpen) {
            setMenuOpen(false);
          } else {
            openMenu("first");
          }
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            openMenu("first");
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            openMenu("last");
          }
        }}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-controls={menuOpen ? menuId : undefined}
        aria-label="Mais ações da venda"
        title="Mais ações"
        className="hidden h-11 w-11 shrink-0 items-center justify-center text-cream/75 transition touch-manipulation hover:bg-white/[0.06] hover:text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand lg:inline-flex"
      >
        <IconMore className="h-4 w-4" />
      </button>

      {portalMenu}
    </div>
  );
}
