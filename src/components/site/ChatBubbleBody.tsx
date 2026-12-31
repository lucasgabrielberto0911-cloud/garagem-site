import { splitChatLinks } from "@/lib/chat-text";

function Inline({ text, carName = false }: { text: string; carName?: boolean }) {
  return splitChatLinks(text).map((part, index) => part.type === "link" ? (
    <a
      key={index}
      href={part.href}
      className={
        carName
          ? "group/car inline-flex max-w-full items-center gap-1.5 font-display text-[15px] font-semibold leading-snug tracking-[-0.01em] text-cream transition hover:text-brand-light"
          : "font-semibold text-cream underline decoration-white/30 underline-offset-[3px] transition hover:decoration-cream [overflow-wrap:anywhere]"
      }
    >
      <span className={carName ? "text-balance [overflow-wrap:anywhere]" : undefined}>{part.label}</span>
      {carName ? (
        <svg
          className="h-3.5 w-3.5 shrink-0 text-cream/45 transition group-hover/car:translate-x-0.5 group-hover/car:text-brand-light"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M5 12h14" />
          <path d="m12 5 7 7-7 7" />
        </svg>
      ) : null}
    </a>
  ) : <span key={index}>{part.value.replace(/\*\*/g, "")}</span>);
}

const CAR_LINE = /^•\s+((?:\*\*)?\[[^\]]+\]\(\/estoque\/[^)]+\)(?:\*\*)?)\s+[—–-]\s+(.+)$/;

export function ChatBubbleBody({ text }: { text: string }) {
  // Oculta o link incompleto durante o stream e numa resposta truncada.
  text = text.replace(/(?:\*\*)?\[[^\]\n]*(?:\]\([^\)\n]*)?$/, "");
  const groups: { list: boolean; lines: string[] }[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim() || line.trim() === "•") continue;
    const list = /^•\s/.test(line.trim());
    const previous = groups.at(-1);
    if (previous?.list === list) previous.lines.push(line.trim());
    else groups.push({ list, lines: [line.trim()] });
  }
  return (
    <div className="w-fit max-w-full rounded-2xl rounded-tl-md bg-white/[0.045] px-3.5 py-3 ring-1 ring-inset ring-white/[0.07]">
      {groups.map((group, index) => {
        if (!group.list) return <p key={index} className={`${index ? "mt-2.5 " : ""}text-pretty text-[14px] leading-[1.52] text-cream/92`}><Inline text={group.lines.join("\n")} /></p>;
        const cars = group.lines.map(line => line.match(CAR_LINE));
        if (cars.every(Boolean)) return <ul key={index} data-chat-car-blocks="1" className="mt-2.5 list-none space-y-2">
          {cars.map((car, carIndex) => <li key={carIndex} data-chat-car-block="" className="rounded-xl border border-white/[0.08] border-l-2 border-l-brand/80 bg-white/[0.03] px-3 py-2.5 transition hover:border-white/[0.14] hover:bg-white/[0.055]">
            <p className="block"><Inline text={car![1]!} carName /></p>
            <p data-chat-car-prose="" className="mt-1 text-pretty text-[13px] leading-[1.5] text-cream/80"><Inline text={car![2]!} /></p>
          </li>)}
        </ul>;
        return <ul key={index} data-chat-rank-list="1" className="mt-2 list-none divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/[0.07] bg-white/[0.03]">
          {group.lines.map((line, lineIndex) => <li key={lineIndex} className="px-3 py-2 text-[13px] leading-snug text-cream/88"><Inline text={line.replace(/^•\s+/, "")} /></li>)}
        </ul>;
      })}
    </div>
  );
}
