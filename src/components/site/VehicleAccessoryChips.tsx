import { accessoryGroup, groupAccessories } from "@/lib/legend-parser";
import type { ReactNode } from "react";
import {
  accessoryChipSpan,
  accessoryIconKey,
  type AccessoryIconKey,
} from "@/lib/accessory-chips";

const SEAT = (
  <>
    <path d="M6.8 3.5h3.2a1.5 1.5 0 0 1 1.5 1.2L13.5 13H18a2.5 2.5 0 0 1 2.5 2.5V19H8.2L5.5 5a1.3 1.3 0 0 1 1.3-1.5z" />
    <path d="M9.5 19v2M17.5 19v2" />
  </>
);

/**
 * Conjunto coeso de ícones 24x24 (traço 1.75, pontas e junções redondas),
 * calibrado para boa leitura em 20 px no mobile e no desktop.
 */
const ICONS: Record<AccessoryIconKey, ReactNode> = {
  screen: (
    <>
      <rect x="2.8" y="4.5" width="18.4" height="12.2" rx="2" />
      <path d="M8.5 20h7M12 16.7V20" />
      <path d="m10.5 8.2 4 2.4-4 2.4z" />
    </>
  ),
  phone: (
    <>
      <rect x="6.5" y="2.8" width="11" height="18.4" rx="2.5" />
      <path d="M10.2 5.8h3.6M10.5 18.2h3" />
    </>
  ),
  speaker: (
    <>
      <path d="M4 9.2h3.6L12.5 5v14l-4.9-4.2H4z" />
      <path d="M16 9.3a4.2 4.2 0 0 1 0 5.4M18.8 6.8a7.8 7.8 0 0 1 0 10.4" />
    </>
  ),
  gps: (
    <>
      <path d="M12 21s-6.5-5.6-6.5-10.8a6.5 6.5 0 0 1 13 0C18.5 15.4 12 21 12 21z" />
      <circle cx="12" cy="10" r="2.4" />
    </>
  ),
  bluetooth: <path d="m7 7 10 10-5 4V3l5 4L7 17" />,
  usb: (
    <>
      <path d="M12 17.8V4.2M9.5 6.8 12 4.2l2.5 2.6" />
      <circle cx="12" cy="19.5" r="1.8" />
      <path d="M12 14.5 7.4 11.4V9.8" />
      <circle cx="7.4" cy="8.2" r="1.5" />
      <path d="M12 12.6 16.6 9.6V8.5" />
      <path d="M15.3 5.9h2.6v2.6h-2.6z" />
    </>
  ),
  plug: (
    <>
      <path d="M9 3.5v4.5M15 3.5v4.5" />
      <path d="M6.5 8h11v3a5.5 5.5 0 0 1-11 0z" />
      <path d="M12 16.5v4" />
    </>
  ),
  wireless: (
    <>
      <path d="M6.2 5a8.5 8.5 0 0 1 11.6 0M8.6 7.4a5.2 5.2 0 0 1 6.8 0" />
      <path d="M12.7 8.8 10 12.5h2.5l-1.2 3 2.9-3.7h-2.5z" />
      <rect x="4" y="17" width="16" height="3.8" rx="1.8" />
    </>
  ),
  snow: (
    <>
      {[0, 60, 120, 180, 240, 300].map((deg) => (
        <path
          key={deg}
          d="M12 12V3.5M9.6 6.2 12 8.6l2.4-2.4"
          transform={`rotate(${deg} 12 12)`}
        />
      ))}
    </>
  ),
  rain: (
    <>
      <path d="M6.8 14.5a3.8 3.8 0 0 1 .4-7.6 5 5 0 0 1 9.6.8A3.4 3.4 0 0 1 17 14.5z" />
      <path d="M8.5 17.5 7.5 20M12.5 17.5l-1 2.5M16.5 17.5l-1 2.5" />
    </>
  ),
  twilight: (
    <>
      <path d="M3.5 18h17" />
      <path d="M7.2 18a4.8 4.8 0 0 1 9.6 0" />
      <path d="M12 6.2v2.8M5.6 10.6l2 1.8M18.4 10.6l-2 1.8" />
    </>
  ),
  sunroof: (
    <>
      <rect x="5" y="2.8" width="14" height="18.4" rx="4.2" />
      <rect x="7.8" y="6.4" width="8.4" height="6.8" rx="1.1" />
      <path d="M7.8 9.8h8.4" />
      <path d="M9.8 12.1 11.4 10.6M8.2 17.2a7.2 7.2 0 0 0 7.6 0" />
    </>
  ),
  camera: (
    <>
      <path d="M3.5 8.5a2 2 0 0 1 2-2h2.2l1.6-2h5.4l1.6 2h2.2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />
      <circle cx="12" cy="12.8" r="3.4" />
      <path d="M17 9.6h.01" />
    </>
  ),
  sensor: (
    <>
      <path d="M3 8.5h4l2.4 3.5h1.8v4.2H9.5" />
      <circle cx="6.5" cy="16.8" r="2.2" />
      <path d="M3 16.8h1.3" />
      <path d="M14 11.2a4 4 0 0 1 0 5.6M16.8 9a7 7 0 0 1 0 10M19.5 6.8a10 10 0 0 1 0 14.4" />
    </>
  ),
  blindspot: (
    <>
      <path d="M4.2 13 5.4 9.5h4.2L10.8 13" />
      <rect x="3.5" y="13" width="8" height="4" rx="1" />
      <path d="M5 17v1.5M10 17v1.5" />
      <path d="M13.6 10.8a4.2 4.2 0 0 1 0 5.6" />
      <path d="M18.6 6.2v6.2" />
      <circle cx="18.6" cy="15.8" r="0.9" />
    </>
  ),
  mirror: (
    <>
      <path d="M4.2 12.8V9.5a2.8 2.8 0 0 1 2.8-2.8h8.5a3.4 3.4 0 0 1 3.4 3.4v.7a2 2 0 0 1-2 2z" />
      <path d="M7.5 12.8 5.2 18.8h4l1.1-6" />
      <path d="M19.8 16.2a6 6 0 0 1-6.6 1M14.6 15.2l-1.6 2 2.4 1" />
    </>
  ),
  fog: (
    <>
      <path d="M10 6.2a5.8 5.8 0 0 0 0 11.6z" />
      <path d="M13 8.8 20.2 11.2M13 12.2l7.2 2.4M13 15.6l7.2 2.4" />
      <path d="M16.4 6.5q-2.8 1.4 0 2.8t0 2.8 0 2.8 0 2.8" />
    </>
  ),
  light: (
    <>
      <path d="M10.5 5.6C6.2 5.6 3.5 8.5 3.5 12s2.7 6.4 7 6.4z" />
      <path d="M7.5 9.2a3.3 3.3 0 0 0 0 5.6" />
      <path d="M13.5 8h7M13.5 12h7.5M13.5 16h7" />
    </>
  ),
  window: (
    <>
      <path d="M4.5 19.5V11l4.2-6h9A1.8 1.8 0 0 1 19.5 6.8v12.7z" />
      <path d="M4.5 13.8h15" />
      <path d="M12.2 11.4V7.3M10.6 9l1.6-1.7L13.8 9" />
      <path d="M16.4 7.6v4.1M14.8 10l1.6 1.7L18 10" />
      <path d="M14.5 16.5h2.2" />
    </>
  ),
  windshield: (
    <>
      <path d="M3.2 17.8 6.4 7.2A1.8 1.8 0 0 1 8.1 6h7.8a1.8 1.8 0 0 1 1.7 1.2l3.2 10.6c-5.4-1.8-12.2-1.8-17.6 0z" />
      <path d="M12 16.6 15.6 9.4" />
      <circle cx="12" cy="17.6" r="1.2" />
      <path d="M8.8 11.8a5.8 5.8 0 0 1 6.4 0" />
    </>
  ),
  hill: (
    <>
      <path d="M3 20.5 21 12v8.5z" />
      <g transform="rotate(-25 11.5 15.6)">
        <path d="M5.5 14.4v-2.6l1.6-2.9h6.3l1.9 2.9v2.6" />
        <circle cx="8" cy="14.5" r="1.7" />
        <circle cx="13.6" cy="14.5" r="1.7" />
        <path d="M9.7 14.5h2.2" />
      </g>
    </>
  ),
  key: (
    <>
      <circle cx="7.8" cy="15.6" r="4" />
      <path d="m10.7 12.7 9-9M16.8 6.6l2.5 2.5M14.2 9.2l2 2" />
    </>
  ),
  alarm: (
    <>
      <path d="M6 16v-4.8a6 6 0 0 1 12 0V16l1.8 2.2H4.2z" />
      <path d="M10 20.4a2 2 0 0 0 4 0" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10.8" width="14" height="10" rx="2" />
      <path d="M8 10.8V7.2a4 4 0 0 1 8 0v3.6" />
      <path d="M12 14.8v2" />
    </>
  ),
  isofix: (
    <>
      <rect x="3.5" y="14.5" width="3.2" height="3.2" rx="0.7" />
      <path d="M6.7 16.1h3.5" />
      <path d="M9.6 5.5 11.2 14.5a2 2 0 0 0 2 1.7H19" />
      <path d="M11.6 19.5h7" />
      <circle cx="14.6" cy="7.2" r="2" />
      <path d="M14 10.8l.8 3.2H18" />
    </>
  ),
  airbag: (
    <>
      <circle cx="7.5" cy="5.5" r="2.1" />
      <path d="M3.5 10l2.2 8.5h7.3" />
      <path d="M8.5 10.5l1.3 4.5H14l1.8 4.2" />
      <circle cx="16.6" cy="9.2" r="3.8" />
    </>
  ),
  cruise: (
    <>
      <path d="M4.2 17a8.2 8.2 0 1 1 15.6 0" />
      <path d="M12 7.4v1.6M6.5 11.2l1.4.8M17.5 11.2l-1.4.8" />
      <path d="m12 15.8 3.8-4.6M5.5 19.5h13" />
      <circle cx="12" cy="16.2" r="1.4" />
    </>
  ),
  stability: (
    <>
      <path d="M5.5 11 7 6.5h10l1.5 4.5" />
      <rect x="4.5" y="11" width="15" height="4.2" rx="1.2" />
      <path d="M7.5 13h1.4M15.1 13h1.4" />
      <path d="M7.2 15.5c-2.2 1.4 1.8 3-.7 5M16.8 15.5c-2.2 1.4 1.8 3-.7 5" />
    </>
  ),
  brake: (
    <>
      <circle cx="11" cy="13" r="7" />
      <circle cx="11" cy="13" r="2.7" />
      <path d="M11 8.5v.6M11 16.9v.6M6.5 13h.6M7.8 9.8l.5.5M7.8 16.2l.5-.5" />
      <path d="M15.5 4.8a8.8 8.8 0 0 1 5.3 6.5l-2.6.6a6.2 6.2 0 0 0-3.7-4.5z" />
    </>
  ),
  steering: (
    <>
      <circle cx="12" cy="12" r="8.8" />
      <circle cx="12" cy="12" r="2.6" />
      <path d="M3.5 10.6c2.5-.6 4.2-.6 6.1.3M20.5 10.6c-2.5-.6-4.2-.6-6.1.3" />
      <path d="M10.4 14.2 9.8 20.5M13.6 14.2l.6 6.3" />
    </>
  ),
  handlebar: (
    <path d="M2.8 9.6 7 8l3 3.8h4l3-3.8 4.2 1.6M12 11.8v6.2M2.8 9.6v2.2M21.2 9.6v2.2" />
  ),
  leather: (
    <>
      {SEAT}
      <path d="M9.3 6.8 11.2 9l-1.9 2.2-1.9-2.2zM11.6 15.2l2.1 1.6 2.1-1.6" />
    </>
  ),
  seat: SEAT,
  wheel: (
    <>
      <circle cx="12" cy="12" r="8.8" />
      <circle cx="12" cy="12" r="6.2" />
      <circle cx="12" cy="12" r="2" />
      {[0, 72, 144, 216, 288].map((deg) => (
        <path key={deg} d="M12 10V5.8" transform={`rotate(${deg} 12 12)`} />
      ))}
    </>
  ),
  tire: (
    <>
      <circle cx="12" cy="12" r="8.8" />
      <circle cx="12" cy="12" r="4.2" />
      {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
        <path key={deg} d="M12 3.2v2.4" transform={`rotate(${deg} 12 12)`} />
      ))}
    </>
  ),
  dash: (
    <>
      <path d="M3 16.5V11a6 6 0 0 1 6-6h6a6 6 0 0 1 6 6v5.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <path d="M6.5 14.5a3.2 3.2 0 1 1 6.4 0M9.7 14.5l1.6-2.2" />
      <path d="M15.2 11h2.8M15.2 14h2.2" />
    </>
  ),
  trunk: (
    <>
      <path d="M6.2 16.5H3.5v-6h8" />
      <path d="M11.5 10.5 17.8 5.8" />
      <path d="M11.4 16.5h5.5l1-3.2h-6.4" />
      <circle cx="8.8" cy="16.5" r="2.6" />
      <path d="M19.5 14.5v-4.2M17.8 11.9l1.7-1.6 1.7 1.6" />
    </>
  ),
  bag: (
    <>
      <rect x="4" y="8" width="16" height="12" rx="1.8" />
      <path d="M9 8V5.5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1V8M4 13h16" />
    </>
  ),
  spring: (
    <>
      <path d="M8 3.5h8M8 20.5h8" />
      <path d="M12 3.5v2.2L8.2 7.5l7.6 2.8-7.6 2.8 7.6 2.8L12 17.8v2.7" />
    </>
  ),
  awd: (
    <>
      <rect x="4" y="3.5" width="3.6" height="6" rx="1.2" />
      <rect x="16.4" y="3.5" width="3.6" height="6" rx="1.2" />
      <rect x="4" y="14.5" width="3.6" height="6" rx="1.2" />
      <rect x="16.4" y="14.5" width="3.6" height="6" rx="1.2" />
      <path d="M7.6 6.5h8.8M7.6 17.5h8.8M12 6.5v11" />
      <circle cx="12" cy="12" r="2.2" />
    </>
  ),
  engine: (
    <>
      <path d="M6 9h2.5l1.5-2h5v2.5h2.5L19 8h2v8h-2l-1.5-1.5V16a2 2 0 0 1-2 2H9l-2-2H6z" />
      <path d="M10 4.5h4.5M12.2 4.5V7M3.5 10v5M3.5 12.5H6" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />
      <path d="m8.5 12 2.5 2.5 4.5-5" />
    </>
  ),
  swap: <path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4" />,
  card: (
    <>
      <rect x="3" y="6" width="18" height="13" rx="2" />
      <path d="M3 10.5h18M7 15h4" />
    </>
  ),
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
};

const BASE_SPAN = { 1: "", 2: "col-span-2" } as const;
const LG_SPAN = { 1: "lg:col-span-1", 2: "lg:col-span-2", 3: "lg:col-span-3" } as const;

function chipSpanClass(index: number, total: number) {
  const span = accessoryChipSpan(index, total);
  return `${BASE_SPAN[span.base]} ${LG_SPAN[span.lg]}`;
}

export function VehicleAccessoryChips({ items }: { items: readonly string[] }) {
  const groups = groupAccessories(items);
  return (
    <div data-accessory-chips>
      {groups.map(({ group, items: groupItems }) => (
        <section
          key={group}
          aria-label={group}
          data-accessory-group={group}
          className="mt-5 first:mt-3"
        >
          {group !== "Outros opcionais" ? (
            <div className="flex items-baseline justify-between gap-2 border-l-2 border-brand/70 pl-2.5">
              <h3 className="font-display text-sm font-semibold tracking-tight text-cream">
                {group}
              </h3>
              <span
                aria-hidden="true"
                className="text-sm font-medium tabular-nums text-muted"
              >
                {groupItems.length}
              </span>
            </div>
          ) : null}
          <ul className="mt-3 grid grid-cols-2 gap-2 lg:grid-cols-3">
            {groupItems.map((item, index) => {
              const label = accessoryGroup(item).text;
              return (
                <li
                  key={item}
                  data-accessory-chip={group === "Facilidades" ? undefined : ""}
                  className={`flex min-h-[48px] min-w-0 items-center gap-2 rounded-lg border border-white/15 bg-ink/80 px-2.5 py-2 text-cream transition-colors hover:border-white/25 sm:min-h-[52px] sm:gap-2.5 sm:px-3 ${chipSpanClass(index, groupItems.length)}`}
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-brand/10 text-brand-light ring-1 ring-brand/20">
                    <svg
                      viewBox="0 0 24 24"
                      className="h-5 w-5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={1.75}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      {ICONS[accessoryIconKey(label)]}
                    </svg>
                  </span>
                  <span className="min-w-0 text-sm leading-snug first-letter:uppercase [overflow-wrap:break-word]">
                    {label}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
