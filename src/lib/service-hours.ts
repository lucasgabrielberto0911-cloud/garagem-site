import { site, type SiteConfig } from "@/lib/site";

export const SERVICE_TIMEZONE = "America/Sao_Paulo" as const;

export const SERVICE_HOURS_OPEN_LABEL = "Atendemos agora" as const;

export const SERVICE_HOURS_CLOSED_DAY_LABEL = "Fechado hoje" as const;

export type ServiceHoursConfig = Partial<
  Pick<SiteConfig, "hours" | "hoursWeekdays" | "hoursSaturday" | "hoursSunday">
>;

export type ParsedServiceHoursRange = {
  openMinutes: number;
  closeMinutes: number;
};

export type ServiceHoursStatus = {
  isOpen: boolean;
  label: string;
  rangeLabel: string;
  timeZone: typeof SERVICE_TIMEZONE;
};

const DEFAULT_RANGE: ParsedServiceHoursRange = {
  openMinutes: 8 * 60,
  closeMinutes: 23 * 60,
};

const HOUR_RANGE_RE =
  /(\d{1,2})(?:[:hH](\d{2})|[hH])\s*(?:às|as|a|–|—|-)\s*(\d{1,2})(?:[:hH](\d{2})|[hH])/;

const CLOSED_DAY_RE = /\bfechad[oa]\b/i;

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const saoPauloFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: SERVICE_TIMEZONE,
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Seleciona só os campos de horário da config pública para enviar ao cliente. */
export function pickServiceHoursConfig(
  source?: ServiceHoursConfig | null,
): ServiceHoursConfig {
  return {
    hours: source?.hours ?? site.hours,
    hoursWeekdays: source?.hoursWeekdays ?? site.hoursWeekdays,
    hoursSaturday: source?.hoursSaturday ?? site.hoursSaturday,
    hoursSunday: source?.hoursSunday ?? site.hoursSunday,
  };
}

/** Interpreta faixas como "08:00 – 23:00", "8h às 23h" ou "08:30 - 22:30". */
export function parseServiceHoursRange(
  raw: string | null | undefined,
): ParsedServiceHoursRange | null {
  const value = (raw ?? "").trim();
  if (!value || value.includes("[") || value.includes("PREENCHER")) return null;
  if (CLOSED_DAY_RE.test(value)) return null;

  const match = value.match(HOUR_RANGE_RE);
  if (!match) return null;

  const openHour = Number(match[1]);
  const openMinute = match[2] ? Number(match[2]) : 0;
  const closeHour = Number(match[3]);
  const closeMinute = match[4] ? Number(match[4]) : 0;

  if (
    !Number.isInteger(openHour) ||
    !Number.isInteger(openMinute) ||
    !Number.isInteger(closeHour) ||
    !Number.isInteger(closeMinute)
  ) {
    return null;
  }
  if (openHour < 0 || openHour > 23 || openMinute < 0 || openMinute > 59) {
    return null;
  }
  if (closeHour < 0 || closeHour > 24 || closeMinute < 0 || closeMinute > 59) {
    return null;
  }
  if (closeHour === 24 && closeMinute !== 0) return null;

  const openMinutes = openHour * 60 + openMinute;
  const closeMinutes = closeHour * 60 + closeMinute;
  if (openMinutes >= closeMinutes) return null;

  return { openMinutes, closeMinutes };
}

export function formatServiceHourMinute(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes === 0
    ? `${hours}h`
    : `${hours}h${String(minutes).padStart(2, "0")}`;
}

export function formatServiceHoursRangeLabel(
  range: ParsedServiceHoursRange,
): string {
  return `das ${formatServiceHourMinute(range.openMinutes)} às ${formatServiceHourMinute(range.closeMinutes)}`;
}

function resolveFallbackRange(
  config?: ServiceHoursConfig | null,
): ParsedServiceHoursRange {
  const candidates = [
    config?.hoursWeekdays,
    config?.hours,
    config?.hoursSaturday,
    config?.hoursSunday,
    site.hoursWeekdays,
    site.hours,
  ];
  for (const candidate of candidates) {
    const parsed = parseServiceHoursRange(candidate);
    if (parsed) return parsed;
  }
  return DEFAULT_RANGE;
}

function resolveDayRaw(
  weekday: number,
  config?: ServiceHoursConfig | null,
): string {
  if (weekday === 6) {
    return config?.hoursSaturday ?? site.hoursSaturday;
  }
  if (weekday === 0) {
    return config?.hoursSunday ?? config?.hoursWeekdays ?? site.hoursSunday;
  }
  return config?.hoursWeekdays ?? site.hoursWeekdays;
}

function resolveDayRange(
  weekday: number,
  config?: ServiceHoursConfig | null,
): { range: ParsedServiceHoursRange | null; closedDay: boolean } {
  const raw = resolveDayRaw(weekday, config);
  if (CLOSED_DAY_RE.test(raw)) {
    return { range: null, closedDay: true };
  }
  const parsed = parseServiceHoursRange(raw);
  if (parsed) {
    return { range: parsed, closedDay: false };
  }
  return { range: resolveFallbackRange(config), closedDay: false };
}

/** Rótulo determinístico (sem relógio) para o HTML inicial do servidor / fora do expediente. */
export function formatOfflineServiceHoursLabel(
  config?: ServiceHoursConfig | null,
  range?: ParsedServiceHoursRange | null,
): string {
  const effectiveRange = range ?? resolveFallbackRange(config);
  return `Respondemos ${formatServiceHoursRangeLabel(effectiveRange)}`;
}

/** Extrai dia da semana (0=dom .. 6=sáb) e minutos do dia no fuso de Brasília. */
export function getSaoPauloClockParts(date: Date): {
  weekday: number;
  minutes: number;
} {
  const parts = saoPauloFormatter.formatToParts(date);
  let weekdayText = "Mon";
  let hour = 0;
  let minute = 0;
  for (const part of parts) {
    if (part.type === "weekday") weekdayText = part.value;
    else if (part.type === "hour") hour = Number(part.value);
    else if (part.type === "minute") minute = Number(part.value);
  }
  const normalizedHour = hour === 24 ? 0 : hour;
  return {
    weekday: WEEKDAY_MAP[weekdayText] ?? 1,
    minutes: normalizedHour * 60 + minute,
  };
}

/**
 * Avalia o status de atendimento no fuso `America/Sao_Paulo`.
 * Intervalo semiaberto `[abre, fecha)`: 08:00 está dentro, 23:00 já está fora.
 */
export function getServiceHoursStatus(
  now: Date = new Date(),
  config?: ServiceHoursConfig | null,
): ServiceHoursStatus {
  const { weekday, minutes } = getSaoPauloClockParts(now);
  const { range, closedDay } = resolveDayRange(weekday, config);
  if (closedDay) {
    return {
      isOpen: false,
      label: SERVICE_HOURS_CLOSED_DAY_LABEL,
      rangeLabel: "",
      timeZone: SERVICE_TIMEZONE,
    };
  }

  const displayRange = range ?? resolveFallbackRange(config);
  const isOpen =
    range !== null &&
    minutes >= range.openMinutes &&
    minutes < range.closeMinutes;
  const rangeLabel = formatServiceHoursRangeLabel(displayRange);

  return {
    isOpen,
    label: isOpen
      ? SERVICE_HOURS_OPEN_LABEL
      : formatOfflineServiceHoursLabel(config, displayRange),
    rangeLabel,
    timeZone: SERVICE_TIMEZONE,
  };
}
