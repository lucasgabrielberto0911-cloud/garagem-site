"use client";

import { useEffect, useId, useRef, useState } from "react";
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
  hasDetails: boolean;
  isExpanded: boolean;
  onToggleDetails: () => void;
  onEdit: () => void;
  onOpenContract: () => void;
  onRequestDelete: () => void;
};

export function SalesRowActions({
  waDigits,
  isHistorical,
  missingContract,
  hasDetails,
  isExpanded,
  onToggleDetails,
  onEdit,
  onOpenContract,
  onRequestDelete,
}: SalesRowActionsProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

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

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const firstItem = menuRef.current?.querySelector<HTMLElement>(
      '[role="menuitem"]',
    );
    firstItem?.focus();
  }, [menuOpen]);

  function handleMenuKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [],
    );
    if (items.length === 0) return;
    const currentIndex = items.findIndex(
      (element) => element === document.activeElement,
    );

    if (event.key === "ArrowDown") {
      event.preventDefault();
      items[(currentIndex + 1) % items.length]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      items[(currentIndex - 1 + items.length) % items.length]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      items[items.length - 1]?.focus();
    } else if (event.key === "Tab") {
      setMenuOpen(false);
    }
  }

  const baseMobileBtn =
    "inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 border border-white/15 bg-asphalt/50 px-3 py-2 text-xs font-medium text-cream transition touch-manipulation hover:border-white/30 hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand";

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

      {/* Menu acessível por teclado no desktop (setas + Esc devolve foco) */}
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setMenuOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setMenuOpen(true);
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

      {menuOpen ? (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label="Ações da venda"
          onKeyDown={handleMenuKeyDown}
          className="absolute right-0 top-full z-30 mt-1 hidden w-56 border border-white/15 bg-ink py-1 shadow-xl lg:block"
        >
          {hasDetails ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onToggleDetails();
                triggerRef.current?.focus();
              }}
              className="flex min-h-[44px] w-full items-center px-3.5 text-left text-xs text-cream transition hover:bg-white/[0.06] focus-visible:bg-white/[0.08] focus-visible:outline-none"
            >
              {isExpanded
                ? "Ocultar detalhes do pagamento"
                : "Ver detalhes do pagamento"}
            </button>
          ) : null}

          {!isHistorical ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onOpenContract();
              }}
              className="flex min-h-[44px] w-full items-center px-3.5 text-left text-xs text-cream transition hover:bg-white/[0.06] focus-visible:bg-white/[0.08] focus-visible:outline-none"
            >
              {missingContract ? "Gerar contrato" : "Abrir venda e documentos"}
            </button>
          ) : null}

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              onEdit();
            }}
            className="flex min-h-[44px] w-full items-center px-3.5 text-left text-xs text-cream transition hover:bg-white/[0.06] focus-visible:bg-white/[0.08] focus-visible:outline-none"
          >
            Editar dados da venda
          </button>

          {waDigits ? (
            <a
              href={`https://wa.me/55${waDigits}`}
              target="_blank"
              rel="noopener noreferrer"
              role="menuitem"
              onClick={() => setMenuOpen(false)}
              className="flex min-h-[44px] w-full items-center px-3.5 text-left text-xs text-cream transition hover:bg-white/[0.06] focus-visible:bg-white/[0.08] focus-visible:outline-none"
            >
              Conversar no WhatsApp
            </a>
          ) : null}

          <div className="my-1 border-t border-white/10" role="separator" />

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              onRequestDelete();
            }}
            className="flex min-h-[44px] w-full items-center px-3.5 text-left text-xs font-medium text-red-400 transition hover:bg-brand/15 hover:text-cream focus-visible:bg-brand/15 focus-visible:outline-none"
          >
            Desfazer venda
          </button>
        </div>
      ) : null}
    </div>
  );
}
