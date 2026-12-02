/**
 * Redação de dados pessoais do chat público antes de enviar texto para qualquer
 * modelo externo (Gemini, Jev ou eventual reserva futura).
 *
 * Reaproveita os padrões base de `src/lib/admin-ai/redact.ts`, mas preserva
 * contexto comercial do chat: nome do visitante, preços ("R$ 85 mil", "85.000"),
 * anos ("2019/2020"), km ("45.000 km"), modelos, versões e prazos ("60x", "18x").
 *
 * O texto exibido ao visitante na tela não é alterado, e a captura local de lead
 * no servidor usa o telefone extraído antes da redação.
 */

import {
  PII_EMAIL_PATTERN,
  PII_PLATE_PATTERN,
  PII_VIN_PATTERN,
} from "@/lib/admin-ai/redact";
import { normalizeBrazilPhone } from "@/lib/phone-br";
import { site } from "@/lib/site";

export type RedactableChatTurn = {
  role: "user" | "assistant";
  content: string;
};

/** Palavras comuns de 3 letras (PT-BR e automotivo) que seguidas de número não são placa. */
const NON_PLATE_THREE_LETTER_WORDS = new Set([
  // Conectivos, verbos e palavras curtas comuns no chat
  "ano", "ate", "bem", "boa", "bom", "cem", "com", "dar", "das", "dez",
  "dia", "dos", "ela", "ele", "faz", "mas", "mes", "meu", "mil", "nao",
  "nas", "nos", "num", "por", "pra", "pro", "que", "sem", "ser", "seu",
  "sim", "sob", "sua", "tem", "ter", "uma", "uns", "uso", "vai", "ver",
  "vou",
  // Marcas, modelos, versões e siglas automotivas de 3 letras
  "abs", "asx", "aut", "biz", "bmw", "byd", "crv", "cvt", "eta", "exl",
  "fan", "fit", "fox", "gas", "gli", "gls", "glx", "gnv", "gol", "gps",
  "gwm", "hrv", "jac", "kia", "led", "ltz", "man", "max", "msi", "neo",
  "nxr", "pcd", "pcx", "pop", "pro", "ram", "sed", "sel", "sle", "slt",
  "srv", "srx", "std", "suv", "top", "tsi", "uno", "usb", "van", "wrv",
  "xls", "xlt", "xre", "zrv",
]);

function normalizeToken(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function isVehicleYear(fourDigits: string): boolean {
  if (!/^\d{4}$/.test(fourDigits)) return false;
  const year = Number(fourDigits);
  return year >= 1950 && year <= 2035;
}

/** DDDs reais da ANATEL (exclui códigos inexistentes como 20, 23, 25, 26, 52 etc.). */
const VALID_BR_DDDS = new Set([
  11, 12, 13, 14, 15, 16, 17, 18, 19,
  21, 22, 24, 27, 28,
  31, 32, 33, 34, 35, 37, 38,
  41, 42, 43, 44, 45, 46, 47, 48, 49,
  51, 53, 54, 55,
  61, 62, 63, 64, 65, 66, 67, 68, 69,
  71, 73, 74, 75, 77, 79,
  81, 82, 83, 84, 85, 86, 87, 88, 89,
  91, 92, 93, 94, 95, 96, 97, 98, 99,
]);

function isBareBrazilMobile(digits: string): boolean {
  if (digits.length !== 11 || digits[2] !== "9") return false;
  return VALID_BR_DDDS.has(Number(digits.slice(0, 2)));
}

/** Valida dígitos verificadores de CPF brasileiro (11 dígitos). */
export function isValidCpf(raw: string): boolean {
  const digits = raw.replace(/\D/g, "");
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;

  let sum1 = 0;
  for (let i = 0; i < 9; i += 1) {
    sum1 += Number(digits[i]) * (10 - i);
  }
  const rem1 = (sum1 * 10) % 11;
  const dv1 = rem1 === 10 ? 0 : rem1;
  if (dv1 !== Number(digits[9])) return false;

  let sum2 = 0;
  for (let i = 0; i < 10; i += 1) {
    sum2 += Number(digits[i]) * (11 - i);
  }
  const rem2 = (sum2 * 10) % 11;
  const dv2 = rem2 === 10 ? 0 : rem2;
  return dv2 === Number(digits[10]);
}

/** Valida dígitos verificadores de CNPJ brasileiro (14 dígitos). */
export function isValidCnpj(raw: string): boolean {
  const digits = raw.replace(/\D/g, "");
  if (digits.length !== 14 || /^(\d)\1{13}$/.test(digits)) return false;

  const weights1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  const weights2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];

  const calc = (weights: number[]) => {
    let sum = 0;
    for (let i = 0; i < weights.length; i += 1) {
      sum += Number(digits[i]) * weights[i]!;
    }
    const rem = sum % 11;
    return rem < 2 ? 0 : 11 - rem;
  };

  return calc(weights1) === Number(digits[12]) && calc(weights2) === Number(digits[13]);
}

const STORE_WHATSAPP_URL_PATTERN = new RegExp(
  `https?:\\/\\/wa\\.me\\/${site.whatsappNumber}\\b`,
  "gi",
);
const CATALOG_PATH_PATTERN =
  /\/estoque\/[a-z0-9]+(?:-[a-z0-9]+)*-(?:19|20)\d{2}-[a-z0-9]{8,}\b/gi;

const LABELED_CNPJ_PATTERN =
  /\b(cnpj\s*(?:[:=-]|[eé])?\s*)(\d{2}[.\s]?\d{3}[.\s]?\d{3}\/?\d{4}[-\s]?\d{2})\b/gi;
const LABELED_CPF_PATTERN =
  /\b(cpf\s*(?:[:=-]|[eé])?\s*)(\d{3}[.\s]?\d{3}[.\s]?\d{3}[-\s]?\d{2})\b/gi;
const LABELED_RENAVAM_PATTERN =
  /\b(renavam\s*(?:[:=-]|[eé])?\s*)(\d(?:[.\s-]?\d){8,10})\b/gi;
const LABELED_VIN_PATTERN =
  /\b((?:chassi|vin)\s*(?:[:=-]|[eé])?\s*)([A-HJ-NPR-Z0-9](?:[\s-]?[A-HJ-NPR-Z0-9]){16})\b/gi;
const LABELED_PLATE_PATTERN =
  /\b(placa\s*(?:[:=-]|[eé])?\s*)([A-Z]{3}[-\s]?\d(?:\d{3}|[A-Z]\d{2}))\b/gi;
const LABELED_RG_PATTERN =
  /\b(rg\s*(?:[:=-]|[eé])?\s*)(\d[\d.-]{5,11}[\dxX])\b/gi;

const FORMATTED_CNPJ_PATTERN = /\b\d{2}[.\s]\d{3}[.\s]\d{3}\/\d{4}[-\s]\d{2}\b/g;
const BARE_CNPJ_PATTERN = /\b\d{14}\b/g;
const FORMATTED_CPF_PATTERN = /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g;
const SPACED_CPF_PATTERN = /\b\d{3}\s\d{3}\s\d{3}[-\s]\d{2}\b/g;

const PHONE_WITH_COUNTRY_PATTERN =
  /(?:\(\+55\)[\s.-]*|\+55[\s.-]*|\b55[\s.-]*)(?:\(\d{2}\)|\d{2})[\s.-]*(?:9[\s.-]?)?\d{4}[\s.-]*\d{4}\b/g;
const PHONE_WITH_FORMATTED_DDD_PATTERN =
  /(?:\(\d{2}\)[\s.-]*|\b\d{2}[\s.-]+)(?:9[\s.-]?)?\d{4}[\s.-]*\d{4}\b/g;
const PHONE_LOCAL_PATTERN = /\b(?:9[\s.-]?)?\d{4}[-.\s]\d{4}\b/g;
const BARE_11_DIGITS_PATTERN = /\b\d{11}\b/g;
const BARE_10_DIGITS_PATTERN = /\b\d{10}\b/g;
const BARE_9_MOBILE_PATTERN = /\b9\d{8}\b/g;
const CREDIT_CARD_PATTERN = /\b(?:\d{4}[-\s]){3}\d{1,7}\b/g;

/**
 * Redige identificadores pessoais (placa, CPF, CNPJ, telefone, e-mail, chassi/VIN,
 * RENAVAM, RG e cartão) com marcadores neutros antes de enviar qualquer texto a
 * modelos de IA. Idempotente.
 */
export function redactChatForModel(text: string): string {
  if (!text) return "";

  const kept: string[] = [];
  const hold = (match: string) => {
    const token = `\u0000GARAGEM_KEEP_${kept.length}\u0000`;
    kept.push(match);
    return token;
  };

  let out = text
    // Protege apenas links públicos da própria loja (WhatsApp oficial e slugs do estoque).
    .replace(STORE_WHATSAPP_URL_PATTERN, hold)
    .replace(CATALOG_PATH_PATTERN, hold);

  // 1. E-mail (reaproveita padrão base do admin).
  out = out.replace(PII_EMAIL_PATTERN, "[email]");

  // 2. Documentos rotulados (capturam inclusive dígitos verificadores digitados errados).
  out = out
    .replace(LABELED_CNPJ_PATTERN, "$1[cnpj]")
    .replace(LABELED_CPF_PATTERN, "$1[cpf]")
    .replace(LABELED_RENAVAM_PATTERN, (full, prefix: string, raw: string) => {
      const len = raw.replace(/\D/g, "").length;
      return len >= 9 && len <= 11 ? `${prefix}[renavam]` : full;
    })
    .replace(LABELED_VIN_PATTERN, (full, prefix: string, raw: string) => {
      const compact = raw.replace(/[\s-]+/g, "");
      return compact.length === 17 && /[A-HJ-NPR-Z]/i.test(compact) && /\d/.test(compact)
        ? `${prefix}[chassi]`
        : full;
    })
    .replace(LABELED_PLATE_PATTERN, "$1[placa]")
    .replace(LABELED_RG_PATTERN, "$1[documento]");

  // 3. CNPJ (formatado ou 14 dígitos com DV válido).
  out = out
    .replace(FORMATTED_CNPJ_PATTERN, "[cnpj]")
    .replace(BARE_CNPJ_PATTERN, (match) => (isValidCnpj(match) ? "[cnpj]" : match));

  // 4. CPF (formatado com ponto/hífen, ou separado por espaço com DV válido).
  out = out
    .replace(FORMATTED_CPF_PATTERN, "[cpf]")
    .replace(SPACED_CPF_PATTERN, (match) => (isValidCpf(match) ? "[cpf]" : match));

  // 5. Chassi / VIN de 17 caracteres sem I/O/Q (reaproveita padrão base do admin, exigindo letra + dígito).
  out = out.replace(PII_VIN_PATTERN, (match) =>
    /[A-HJ-NPR-Z]/i.test(match) && /\d/.test(match) ? "[chassi]" : match,
  );

  // 6. Placa antiga (ABC-1234 / ABC1234 / ABC 1234) e Mercosul (ABC1D23).
  out = out.replace(PII_PLATE_PATTERN, (match) => {
    const letters = match.slice(0, 3);
    const sep = match[3] === "-" || match[3] === " " ? match[3] : "";
    const tail = match.slice(sep ? 4 : 3);

    // Mercosul (1 dígito + 1 letra + 2 dígitos): sem colisão com ano ou modelo.
    if (/^\d[A-Z]\d{2}$/i.test(tail)) return "[placa]";

    // Antiga com hífen ou sem separador (ABC-1234, ABC1234).
    if (sep !== " ") return "[placa]";

    // Antiga com espaço: evita falso positivo com "<modelo/palavra> <ano>" (ex.: "Gol 2020", "SUV 2021")
    // ou "<preposição/verbo> <número>" (ex.: "com 5000 km", "por 8000").
    if (isVehicleYear(tail)) return match;
    if (NON_PLATE_THREE_LETTER_WORDS.has(normalizeToken(letters))) return match;
    return "[placa]";
  });

  // 7. Telefones com +55/55 e telefones com DDD formatado.
  out = out
    .replace(PHONE_WITH_COUNTRY_PATTERN, (match) =>
      normalizeBrazilPhone(match) ? "[telefone]" : match,
    )
    .replace(PHONE_WITH_FORMATTED_DDD_PATTERN, (match) =>
      normalizeBrazilPhone(match) ? "[telefone]" : match,
    );

  // 8. Números puros de 11 dígitos: celular com DDD real da ANATEL → CPF válido → RENAVAM.
  out = out.replace(BARE_11_DIGITS_PATTERN, (match) => {
    if (isBareBrazilMobile(match)) return "[telefone]";
    if (isValidCpf(match)) return "[cpf]";
    if (normalizeBrazilPhone(match)) return "[telefone]";
    return "[renavam]";
  });

  // 9. Números puros de 10 dígitos: telefone fixo com DDD.
  out = out.replace(BARE_10_DIGITS_PATTERN, (match) =>
    normalizeBrazilPhone(match) ? "[telefone]" : match,
  );

  // 10. Cartão de crédito (13 a 19 dígitos agrupados em blocos de 4).
  out = out.replace(CREDIT_CARD_PATTERN, (match) => {
    const digits = match.replace(/\D/g, "");
    return digits.length >= 13 && digits.length <= 19 ? "[documento]" : match;
  });

  // 11. Telefone local sem DDD (99999-0000, 9 9999-0000, 3371-1234, 999990000).
  out = out
    .replace(PHONE_LOCAL_PATTERN, (match) => {
      const digits = match.replace(/\D/g, "");
      const sep = match.includes("-") ? "-" : match.includes(".") ? "." : " ";
      if (digits.length === 9) {
        if (!digits.startsWith("9")) return match;
        const head = digits.slice(0, 5);
        const tail = digits.slice(5);
        // Evita falso positivo em "95000 2020" (preço/km + ano separados por espaço).
        if (sep === " " && /(?:000|900)$/.test(head) && isVehicleYear(tail)) {
          return match;
        }
        return "[telefone]";
      }
      if (digits.length === 8) {
        if (!/^[2-5]/.test(digits)) return match;
        const head = digits.slice(0, 4);
        const tail = digits.slice(4);
        // Evita falso positivo em faixas de ano ("2019-2020", "2020 2021").
        if (isVehicleYear(head) && isVehicleYear(tail)) return match;
        if (sep === " " && isVehicleYear(tail)) return match;
        return "[telefone]";
      }
      return match;
    })
    .replace(BARE_9_MOBILE_PATTERN, "[telefone]");

  // Restaura os tokens públicos da loja que foram preservados.
  if (kept.length > 0) {
    out = out.replace(/\u0000GARAGEM_KEEP_(\d+)\u0000/g, (_m, idx: string) => kept[Number(idx)] ?? "");
  }

  return out;
}

/** Redige todo o histórico enviado ao modelo sem mutar o array original. */
export function redactChatHistory<T extends RedactableChatTurn>(history: readonly T[]): T[] {
  return history.map((turn) => ({
    ...turn,
    content: redactChatForModel(turn.content),
  }));
}

const PHONE_EXTRACT_PATTERN =
  /(?:\+55[\s.-]*|\b55[\s.-]*)?(?:\(\d{2}\)[\s.-]*|\b\d{2}[\s.-]*)(?:9[\s.-]?)?\d{4}[\s.-]*\d{4}\b/g;

/**
 * Extrai o telefone brasileiro mais recente dito pelo VISITANTE (nunca pelo assistente,
 * nunca de links wa.me da loja e nunca de CPF/CNPJ/RENAVAM).
 * Usado apenas no servidor para registrar o lead com o dado original.
 */
export function extractVisitorPhone(
  mensagem: string,
  history: ReadonlyArray<{ content: string; role?: string }> = [],
): string | null {
  const visitorTexts = [
    mensagem,
    ...[...history]
      .reverse()
      .filter((turn) => turn.role !== "assistant")
      .map((turn) => turn.content),
  ];

  for (const raw of visitorTexts) {
    if (!raw) continue;
    const cleaned = raw
      .replace(/(?:https?:\/\/)?wa\.me\/\S+/gi, " ")
      .replace(LABELED_CNPJ_PATTERN, " ")
      .replace(LABELED_CPF_PATTERN, " ")
      .replace(LABELED_RENAVAM_PATTERN, " ")
      .replace(FORMATTED_CNPJ_PATTERN, " ")
      .replace(FORMATTED_CPF_PATTERN, " ");

    const matches = cleaned.match(PHONE_EXTRACT_PATTERN);
    if (!matches) continue;
    for (let i = matches.length - 1; i >= 0; i -= 1) {
      const candidate = matches[i]!;
      const normalized = normalizeBrazilPhone(candidate);
      if (normalized) return normalized;
    }
  }
  return null;
}
