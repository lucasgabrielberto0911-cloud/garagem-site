import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "node:test";
import { VehicleMobileBar } from "@/components/site/VehicleMobileBar";
import { WhatsAppServiceHoursStatus } from "@/components/site/WhatsAppServiceHoursStatus";
import {
  formatOfflineServiceHoursLabel,
  getServiceHoursStatus,
  parseServiceHoursRange,
  pickServiceHoursConfig,
  SERVICE_TIMEZONE,
} from "@/lib/service-hours";
import { site } from "@/lib/site";

test("parseServiceHoursRange aceita formatos do painel e recusa inválidos ou fechado", () => {
  assert.deepEqual(parseServiceHoursRange("08:00 – 23:00"), {
    openMinutes: 8 * 60,
    closeMinutes: 23 * 60,
  });
  assert.deepEqual(parseServiceHoursRange("8h às 23h"), {
    openMinutes: 8 * 60,
    closeMinutes: 23 * 60,
  });
  assert.deepEqual(parseServiceHoursRange("8h30 - 22h30"), {
    openMinutes: 8 * 60 + 30,
    closeMinutes: 22 * 60 + 30,
  });
  assert.deepEqual(parseServiceHoursRange("Todos os dias, 8h às 23h (online)"), {
    openMinutes: 8 * 60,
    closeMinutes: 23 * 60,
  });

  assert.equal(parseServiceHoursRange(""), null);
  assert.equal(parseServiceHoursRange("[PREENCHER]"), null);
  assert.equal(parseServiceHoursRange("Fechado"), null);
  assert.equal(parseServiceHoursRange("23:00 – 08:00"), null);
  assert.equal(parseServiceHoursRange("25:00 – 26:00"), null);
});

test("getServiceHoursStatus respeita fuso de Brasília, fronteiras 8h/23h e virada de dia", () => {
  // 07:59 BRT (10:59 UTC): ainda fora do expediente
  const beforeOpen = getServiceHoursStatus(new Date("2026-12-01T10:59:59Z"), site);
  assert.equal(beforeOpen.timeZone, SERVICE_TIMEZONE);
  assert.equal(beforeOpen.isOpen, false);
  assert.equal(beforeOpen.label, "Respondemos das 8h às 23h");

  // 08:00 BRT (11:00 UTC): abertura exata
  const atOpen = getServiceHoursStatus(new Date("2026-12-01T11:00:00Z"), site);
  assert.equal(atOpen.isOpen, true);
  assert.equal(atOpen.label, "Atendemos agora");

  // 14:30 BRT (17:30 UTC): meio do dia
  const midday = getServiceHoursStatus(new Date("2026-12-01T17:30:00Z"), site);
  assert.equal(midday.isOpen, true);
  assert.equal(midday.label, "Atendemos agora");

  // 22:59 BRT do dia 01/12 (01:59 UTC do dia 02/12 — já virou o dia em UTC, ainda 22:59 em Brasília)
  const beforeCloseUtcNextDay = getServiceHoursStatus(
    new Date("2026-12-02T01:59:59Z"),
    site,
  );
  assert.equal(beforeCloseUtcNextDay.isOpen, true);
  assert.equal(beforeCloseUtcNextDay.label, "Atendemos agora");

  // 23:00 BRT do dia 01/12 (02:00 UTC do dia 02/12): fechamento exato
  const atClose = getServiceHoursStatus(new Date("2026-12-02T02:00:00Z"), site);
  assert.equal(atClose.isOpen, false);
  assert.equal(atClose.label, "Respondemos das 8h às 23h");

  // 23:59 BRT -> 00:00 BRT (virada de dia em Brasília: 02:59 UTC -> 03:00 UTC)
  const beforeMidnightBrt = getServiceHoursStatus(
    new Date("2026-12-02T02:59:59Z"),
    site,
  );
  const atMidnightBrt = getServiceHoursStatus(
    new Date("2026-12-02T03:00:00Z"),
    site,
  );
  assert.equal(beforeMidnightBrt.isOpen, false);
  assert.equal(beforeMidnightBrt.label, "Respondemos das 8h às 23h");
  assert.equal(atMidnightBrt.isOpen, false);
  assert.equal(atMidnightBrt.label, "Respondemos das 8h às 23h");
});

test("getServiceHoursStatus usa overrides do painel por dia da semana e fallback seguro", () => {
  const custom = pickServiceHoursConfig({
    hours: "Seg–Sex 9h às 19h · Sáb 8h30 às 14h30",
    hoursWeekdays: "09:00 – 19:00",
    hoursSaturday: "08:30 – 14:30",
    hoursSunday: "Fechado",
  });

  // Sexta 22:30 BRT = Sábado 01:30 UTC: no fuso de Brasília ainda é sexta (9h–19h)
  const fridayNightUtcSaturday = getServiceHoursStatus(
    new Date("2026-12-05T01:30:00Z"),
    custom,
  );
  assert.equal(fridayNightUtcSaturday.isOpen, false);
  assert.equal(fridayNightUtcSaturday.label, "Respondemos das 9h às 19h");

  // Sábado 10:00 BRT (13:00 UTC): dentro do horário de sábado
  const saturdayOpen = getServiceHoursStatus(
    new Date("2026-12-05T13:00:00Z"),
    custom,
  );
  assert.equal(saturdayOpen.isOpen, true);
  assert.equal(saturdayOpen.label, "Atendemos agora");

  // Sábado 14:30 BRT (17:30 UTC): fora do horário de sábado
  const saturdayClosed = getServiceHoursStatus(
    new Date("2026-12-05T17:30:00Z"),
    custom,
  );
  assert.equal(saturdayClosed.isOpen, false);
  assert.equal(saturdayClosed.label, "Respondemos das 8h30 às 14h30");

  // Domingo fechado: não reaproveita a faixa de outro dia como se valesse hoje
  const sundayClosed = getServiceHoursStatus(
    new Date("2026-12-06T15:00:00Z"),
    custom,
  );
  assert.equal(sundayClosed.isOpen, false);
  assert.equal(sundayClosed.label, "Fechado hoje");
  assert.equal(sundayClosed.rangeLabel, "");
  assert.doesNotMatch(sundayClosed.label, /9h|19h/);

  // Sábado marcado como fechado também responde com texto verdadeiro
  const saturdayMarkedClosed = getServiceHoursStatus(
    new Date("2026-12-05T13:00:00Z"),
    {
      ...custom,
      hoursSaturday: "Fechado",
    },
  );
  assert.equal(saturdayMarkedClosed.isOpen, false);
  assert.equal(saturdayMarkedClosed.label, "Fechado hoje");
  assert.equal(saturdayMarkedClosed.rangeLabel, "");

  // Placeholder inválido no painel cai no expediente padrão da Garagem (8h às 23h)
  assert.equal(
    formatOfflineServiceHoursLabel({ hoursWeekdays: "[PREENCHER]", hours: "" }),
    "Respondemos das 8h às 23h",
  );
});

test("WhatsAppServiceHoursStatus mantém HTML estável no servidor, altura reservada e texto esperado", () => {
  const ssrHtml = renderToStaticMarkup(
    createElement(WhatsAppServiceHoursStatus, { hours: site }),
  );
  assert.match(ssrHtml, /Respondemos das 8h às 23h/);
  assert.match(ssrHtml, /h-5/);
  assert.match(ssrHtml, /text-sm/);
  assert.match(ssrHtml, /whitespace-nowrap/);
  assert.doesNotMatch(ssrHtml, /gold|yellow|#ffc72c|#ffd700/i);

  const openHtml = renderToStaticMarkup(
    createElement(WhatsAppServiceHoursStatus, {
      hours: site,
      now: new Date("2026-12-01T14:00:00Z"), // 11:00 BRT
    }),
  );
  assert.match(openHtml, /data-whatsapp-hours-status="open"/);
  assert.match(openHtml, /Atendemos agora/);

  const closedHtml = renderToStaticMarkup(
    createElement(WhatsAppServiceHoursStatus, {
      hours: site,
      now: new Date("2026-12-02T02:15:00Z"), // 23:15 BRT
    }),
  );
  assert.match(closedHtml, /data-whatsapp-hours-status="closed"/);
  assert.match(closedHtml, /Respondemos das 8h às 23h/);

  const closedDayHtml = renderToStaticMarkup(
    createElement(WhatsAppServiceHoursStatus, {
      hours: {
        hoursWeekdays: "09:00 – 19:00",
        hoursSaturday: "08:30 – 14:30",
        hoursSunday: "Fechado",
      },
      now: new Date("2026-12-06T15:00:00Z"), // domingo 12:00 BRT
    }),
  );
  assert.match(closedDayHtml, /data-whatsapp-hours-status="closed"/);
  assert.match(closedDayHtml, /Fechado hoje/);
  assert.doesNotMatch(closedDayHtml, /Respondemos das 9h às 19h/);
  assert.match(closedDayHtml, /h-5/);
  assert.match(closedDayHtml, /whitespace-nowrap/);
});

test("VehicleMobileBar e bloco desktop da ficha exibem o aviso de expediente junto ao CTA principal", () => {
  const baseProps = {
    vehicleId: "cmubrhzwf0000l304geveibp1",
    vehicleSlug: "honda-civic-lxr-2015-cmubrhzwf0000l304geveibp1",
    vehiclePath: "/estoque/honda-civic-lxr-2015-cmubrhzwf0000l304geveibp1",
    contentName: "Honda Civic LXR 2015",
    brand: "Honda",
    model: "Civic",
    version: "LXR 2.0",
    status: "disponivel",
    year: 2015,
    price: 74900,
    serviceHours: pickServiceHoursConfig(site),
  };

  // SSR padrão da barra móvel: texto estável + único link WhatsApp verde escuro
  const barSsr = renderToStaticMarkup(createElement(VehicleMobileBar, baseProps));
  assert.match(barSsr, /Respondemos das 8h às 23h/);
  assert.match(barSsr, /Chamar no <\/span>WhatsApp/);
  assert.equal((barSsr.match(/<a\b/g) ?? []).length, 1);

  // Dentro do horário: "Atendemos agora"
  const barOpen = renderToStaticMarkup(
    createElement(VehicleMobileBar, {
      ...baseProps,
      serviceHoursNow: new Date("2026-12-01T15:00:00Z"), // 12:00 BRT
    }),
  );
  assert.match(barOpen, /Atendemos agora/);
  assert.match(barOpen, /data-whatsapp-hours-status="open"/);

  // Fora do horário: "Respondemos das 8h às 23h"
  const barClosed = renderToStaticMarkup(
    createElement(VehicleMobileBar, {
      ...baseProps,
      serviceHoursNow: new Date("2026-12-02T04:00:00Z"), // 01:00 BRT
    }),
  );
  assert.match(barClosed, /Respondemos das 8h às 23h/);
  assert.match(barClosed, /data-whatsapp-hours-status="closed"/);

  // Veículo vendido não exibe status de WhatsApp na barra móvel
  const barSold = renderToStaticMarkup(
    createElement(VehicleMobileBar, { ...baseProps, sold: true, price: 0 }),
  );
  assert.doesNotMatch(barSold, /data-whatsapp-hours-status/);

  // Bloco desktop principal da ficha integra WhatsAppServiceHoursStatus junto a "Falar no WhatsApp"
  const pageSrc = readFileSync(
    join(process.cwd(), "src/app/(vehicle)/estoque/[id]/page.tsx"),
    "utf8",
  );
  const desktopBlock = pageSrc.slice(
    pageSrc.indexOf("Falar no WhatsApp"),
    pageSrc.indexOf("<VehicleTrustNotes"),
  );
  assert.match(desktopBlock, /<WhatsAppServiceHoursStatus/);
  assert.match(pageSrc, /pickServiceHoursConfig\(publicSite\)/);
  assert.match(pageSrc, /serviceHours=\{serviceHours\}/);
});
