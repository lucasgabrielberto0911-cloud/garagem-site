import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import Link from "next/link";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { StockVehicleLink } from "@/components/site/StockVehicleLink";
import { VehicleCard } from "@/components/site/VehicleCard";
import { VehicleGrid } from "@/components/site/VehicleGrid";
import {
  HOME_PRIORITY_COUNT,
  STOCK_PRIORITY_COUNT,
  shouldPrefetchCardLink,
  type VehicleCardRecord,
} from "@/lib/stock-query";

const srcRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

function makeVehicle(
  index: number,
  overrides: Partial<VehicleCardRecord> = {},
): VehicleCardRecord {
  return {
    id: `veh-${index}`,
    category: "carro",
    brand: "Volkswagen",
    model: `T-Cross ${index}`,
    version: "1.0 TSI Comfortline",
    yearModel: 2023,
    km: 25000 + index * 1000,
    price: 110000 + index * 1000,
    transmission: "Automático",
    fuel: "Flex",
    status: "disponivel",
    featured: index < 3,
    color: "Prata",
    createdAt: "2026-01-10T12:00:00.000Z",
    photos: [{ url: `/api/fotos/v-${index}.webp`, thumbnailUrl: `/api/fotos/v-${index}-card.webp` }],
    ...overrides,
  };
}

type AnyElement = ReactElement<Record<string, unknown>>;

/** Percorre a árvore React expandindo apenas os componentes do card para inspecionar props de <Link>. */
function collectElements(
  node: ReactNode,
  predicate: (el: AnyElement) => boolean,
  expand: ReadonlySet<unknown> = new Set([VehicleGrid, VehicleCard, StockVehicleLink]),
  out: AnyElement[] = [],
): AnyElement[] {
  if (Array.isArray(node)) {
    for (const child of node) collectElements(child, predicate, expand, out);
    return out;
  }
  if (!isValidElement(node)) return out;

  const element = node as AnyElement;
  if (predicate(element)) out.push(element);

  if (typeof element.type === "function" && expand.has(element.type)) {
    const fn = element.type as (props: Record<string, unknown>) => ReactNode;
    collectElements(fn(element.props), predicate, expand, out);
    return out;
  }

  if ("children" in element.props) {
    collectElements(element.props.children as ReactNode, predicate, expand, out);
  }
  return out;
}

test("shouldPrefetchCardLink libera apenas os índices da 1ª dobra (0..priorityCount-1)", () => {
  assert.equal(HOME_PRIORITY_COUNT, 4);
  assert.equal(STOCK_PRIORITY_COUNT, 4);

  for (let i = 0; i < HOME_PRIORITY_COUNT; i++) {
    assert.equal(shouldPrefetchCardLink(i, HOME_PRIORITY_COUNT), true);
  }
  for (let i = HOME_PRIORITY_COUNT; i < 12; i++) {
    assert.equal(shouldPrefetchCardLink(i, HOME_PRIORITY_COUNT), false);
  }

  for (let i = 0; i < STOCK_PRIORITY_COUNT; i++) {
    assert.equal(shouldPrefetchCardLink(i, STOCK_PRIORITY_COUNT), true);
  }
  for (let i = STOCK_PRIORITY_COUNT; i < 12; i++) {
    assert.equal(shouldPrefetchCardLink(i, STOCK_PRIORITY_COUNT), false);
  }

  assert.equal(shouldPrefetchCardLink(-1, 4), false);
  assert.equal(shouldPrefetchCardLink(0, 0), false);
  assert.equal(shouldPrefetchCardLink(0, -2), false);
  assert.equal(shouldPrefetchCardLink(0, Number.NaN), false);
  assert.equal(shouldPrefetchCardLink(0, Number.POSITIVE_INFINITY), false);
});

test("StockVehicleLink mantém prefetch={false} por padrão e habilita prefetch só quando pedido", () => {
  const defaultLink = StockVehicleLink({
    href: "/estoque/volkswagen-t-cross-2023-veh-0",
    children: "Card",
  }) as AnyElement;
  assert.equal(defaultLink.type, Link);
  assert.equal(defaultLink.props.prefetch, false);

  const disabledLink = StockVehicleLink({
    href: "/estoque/volkswagen-t-cross-2023-veh-1",
    prefetch: false,
    children: "Card",
  }) as AnyElement;
  assert.equal(disabledLink.type, Link);
  assert.equal(disabledLink.props.prefetch, false);

  const enabledLink = StockVehicleLink({
    href: "/estoque/volkswagen-t-cross-2023-veh-2",
    prefetch: true,
    children: "Card",
  }) as AnyElement;
  assert.equal(enabledLink.type, Link);
  assert.equal(enabledLink.props.prefetch, undefined);
});

test("VehicleGrid faz prefetch apenas nos primeiros priorityCount links e mantém os seguintes sem prefetch", () => {
  const vehicles = Array.from({ length: 12 }, (_, i) => makeVehicle(i));

  const homeTree = VehicleGrid({
    vehicles,
    priorityCount: HOME_PRIORITY_COUNT,
  });
  const homeCardLinks = collectElements(
    homeTree,
    (el) => el.type === Link && "data-stock-card" in el.props,
  );
  assert.equal(homeCardLinks.length, 12);
  homeCardLinks.forEach((link, index) => {
    if (index < HOME_PRIORITY_COUNT) {
      assert.equal(
        link.props.prefetch,
        undefined,
        `Card ${index} (1ª dobra) deve habilitar prefetch automático`,
      );
    } else {
      assert.equal(
        link.props.prefetch,
        false,
        `Card ${index} (fora da 1ª dobra) não pode fazer prefetch automático`,
      );
    }
  });

  const stockTree = VehicleGrid({
    vehicles,
    priorityCount: STOCK_PRIORITY_COUNT,
  });
  const stockCardLinks = collectElements(
    stockTree,
    (el) => el.type === Link && "data-stock-card" in el.props,
  );
  assert.equal(stockCardLinks.length, 12);
  stockCardLinks.forEach((link, index) => {
    assert.equal(link.props.prefetch, index < STOCK_PRIORITY_COUNT ? undefined : false);
  });

  // Sem priorityCount explícito (padrão = 0), nenhum link pede prefetch.
  const defaultGridTree = VehicleGrid({ vehicles: vehicles.slice(0, 6) });
  const defaultCardLinks = collectElements(
    defaultGridTree,
    (el) => el.type === Link && "data-stock-card" in el.props,
  );
  assert.equal(defaultCardLinks.length, 6);
  for (const link of defaultCardLinks) {
    assert.equal(link.props.prefetch, false);
  }
});

test("VehicleCard mantém prefetch desligado por padrão e não habilita prefetch no link secundário de parecido", () => {
  const defaultCardTree = VehicleCard({ vehicle: makeVehicle(0) });
  const defaultLinks = collectElements(defaultCardTree, (el) => el.type === Link);
  assert.equal(defaultLinks.length, 1);
  assert.equal(defaultLinks[0].props.prefetch, false);

  const awaitingTree = VehicleCard({
    vehicle: makeVehicle(1, { status: "aguardando_entrega" }),
    prefetch: true,
  });
  const awaitingLinks = collectElements(awaitingTree, (el) => el.type === Link);
  assert.equal(awaitingLinks.length, 2);
  const fichaLink = awaitingLinks.find((el) => "data-stock-card" in el.props);
  const similarLink = awaitingLinks.find((el) => !("data-stock-card" in el.props));
  assert.ok(fichaLink);
  assert.ok(similarLink);
  assert.equal(fichaLink.props.prefetch, undefined);
  assert.equal(similarLink.props.prefetch, false);

  // /estoque continua sem atalho de WhatsApp no card (o card inteiro abre a ficha)
  // e renderiza a 1a dobra no servidor sem serializar initialVehicles no client.
  const stockListSrc = readFileSync(
    join(srcRoot, "components/site/StockInfiniteList.tsx"),
    "utf8",
  );
  const estoqueBrowseSrc = readFileSync(
    join(srcRoot, "components/site/EstoqueBrowse.tsx"),
    "utf8",
  );
  assert.match(stockListSrc, /<HideStockCardInterest>[\s\S]*?\{initialGrid\}[\s\S]*?<LazyStockExtraGrid/);
  assert.doesNotMatch(estoqueBrowseSrc, /^"use client"/);
  assert.match(estoqueBrowseSrc, /initialGrid=\{\s*<VehicleGrid/);
  assert.match(estoqueBrowseSrc, /initialIds=\{initialIds\}/);
  assert.doesNotMatch(estoqueBrowseSrc, /initialVehicles=/);
});
