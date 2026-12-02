#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Redacao deterministica de dados pessoais ANTES do texto chegar ao modelo (Claw / WhatsApp).

Alinhado ao criterio de `src/lib/admin-ai/redact.ts` e do chat do site:
- Redige: placa (Mercosul e antiga), CPF, CNPJ, telefone, e-mail, chassi (VIN) e RENAVAM.
- Preserva: preco (R$ 87.900, 118900), ano (2020, 2021/2022), km (47.000 km),
  marca/modelo/versao (HB20, Gol 2020, Compass 2021, XRE 300) e nome de cliente.
- Suporta texto comum e saida da transcricao do Whisper (string ou JSON `{"text": "..."}`).
- Nunca imprime nem grava o valor original removido nos metadados: retorna apenas as categorias.

Uso CLI:
  python3 redigir_entrada.py - < mensagem.txt
  python3 redigir_entrada.py --whisper - < transcricao.json
  python3 redigir_entrada.py --json --texto "Meu CPF e 123.456.789-09, placa ABC1D23"
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import unicodedata
from dataclasses import dataclass, field
from typing import Any

# Prefixos de 3 letras que costumam anteceder um ano (ex.: "Gol 2020", "SUV 2022", "ano 2021")
# e NAO sao placas antigas quando seguidos de espaco + ano plausivel (1980-2035).
_NAO_PLACA_PREFIXOS = frozenset(
    {
        # Marcas / modelos / segmentos de 3 letras
        "bmw", "byd", "fit", "fox", "gol", "jac", "kia", "ram", "suv", "uno", "van",
        "hrv", "wrv", "zrv", "rav", "crv", "asx", "etx", "biz", "pcx", "xre", "cgx",
        "neo", "ora", "ka", "up", "cls", "glc", "gla", "gle", "sls", "amg", "gtb",
        # Versoes / siglas automotivas
        "abs", "cvt", "exl", "gls", "gnv", "gti", "led", "ltz", "max", "msi", "pcd",
        "pro", "sel", "sle", "slt", "srv", "srx", "std", "top", "tsi", "way", "xei",
        "xle", "xls", "xlt", "zen", "aut", "man", "flex", "gas", "alc", "ele", "hib",
        # Palavras comuns em portugues de 3 letras
        "ano", "ate", "bom", "boa", "com", "cor", "das", "dos", "ele", "ela", "era",
        "fab", "fev", "fim", "foi", "jan", "jul", "jun", "mai", "mar", "mas", "mes",
        "mil", "mod", "nao", "nem", "nos", "nov", "out", "pag", "por", "pra", "pro",
        "que", "sem", "ser", "set", "sim", "sob", "som", "sou", "tem", "ter", "uma",
        "uns", "vai", "ver", "vez", "vim", "vos", "ago", "abr", "dez", "dia", "num",
        "uns", "uns", "meu", "sua", "seu", "num", "nas", "aos", "das", "dos", "pela",
    }
)

# DDDs brasileiros validos (ANATEL)
_DDDS_BR = frozenset(
    {
        11, 12, 13, 14, 15, 16, 17, 18, 19,
        21, 22, 24, 27, 28,
        31, 32, 33, 34, 35, 37, 38,
        41, 42, 43, 44, 45, 46, 47, 48, 49,
        51, 53, 54, 55,
        61, 62, 63, 64, 65, 66, 67, 68, 69,
        71, 73, 74, 75, 77, 79,
        81, 82, 83, 84, 85, 86, 87, 88, 89,
        91, 92, 93, 94, 95, 96, 97, 98, 99,
    }
)

_RX_EMAIL = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")

# Rotulos explicitos (inclusive ditados com espacos/virgulas no Whisper)
_RX_ROTULO_RENAVAM = re.compile(
    r"(?i)\brenavam\s*(?:[:=\-]|e|é|n[uú]mero|n[º°]?|do\s+carro)?\s*(?:\d[\d.\-\s,]{7,18}\d)\b"
)
_RX_ROTULO_CHASSI = re.compile(
    r"(?i)\b(?:chassi|chassis|vin)\s*(?:[:=\-]|e|é|n[uú]mero|n[º°]?)?\s*[A-HJ-NPR-Z0-9][A-HJ-NPR-Z0-9\-\s]{14,26}[A-HJ-NPR-Z0-9]\b"
)
_RX_ROTULO_CPF = re.compile(
    r"(?i)\bcpf\s*(?:[:=\-]|e|é|n[uú]mero|n[º°]?)?\s*(?:\d[\d.\-\s,]{9,18}\d)\b"
)
_RX_ROTULO_CNPJ = re.compile(
    r"(?i)\bcnpj\s*(?:[:=\-]|e|é|n[uú]mero|n[º°]?)?\s*(?:\d[\d.\-/\s,]{12,24}\d)\b"
)
_RX_ROTULO_PLACA = re.compile(
    r"(?i)\bplaca\s*(?:(?:do\s+carro|do\s+ve[ií]culo|dele|dela)\s+)?(?:[:=\-]|e|é|n[uú]mero)?\s*"
    r"(?:[A-Z]\s*[-]?\s*[A-Z]\s*[-]?\s*[A-Z]\s*[-]?\s*\d\s*[-]?\s*[A-Z0-9]\s*[-]?\s*\d\s*[-]?\s*\d)\b"
)
_RX_ROTULO_TELEFONE = re.compile(
    r"(?i)\b(?:telefone|celular|whatsapp|whats|zap|fone|contato)\s*(?:[:=\-]|e|é|n[uú]mero|n[º°]?)?\s*"
    r"(?:\+?55[\s.\-]*)?(?:\(?\d{2}\)?[\s.\-,]*)?9?[\s.\-,]*\d{4}[\s.\-,]*\d{4}\b"
)

# Padroes estruturados sem rotulo
_RX_CNPJ_MASK = re.compile(r"(?<!\d)\d{2}\.\d{3}\.\d{3}/\d{4}-\d{2}(?!\d)")
_RX_CNPJ_SLASH = re.compile(r"(?<!\d)\d{8}/\d{4}-\d{2}(?!\d)")
_RX_CPF_MASK = re.compile(r"(?<!\d)\d{3}[.\s]\d{3}[.\s]\d{3}[-\s]\d{2}(?!\d)")

# Chassi / VIN ISO 3779: 17 caracteres sem I, O, Q
_RX_CHASSI = re.compile(r"(?<![A-Za-z0-9])[A-HJ-NPR-Z0-9]{17}(?![A-Za-z0-9])", re.I)

# Placa Mercosul (ABC1D23 ou ABC-1D23 ou ABC 1D23)
_RX_PLACA_MERCOSUL = re.compile(r"(?<![A-Za-z0-9])([A-Za-z]{3})[-\s]?(\d[A-Za-z]\d{2})(?![A-Za-z0-9])")

# Placa antiga com hifen (ABC-1234) ou sem hifen (ABC1234 / ABC 1234)
_RX_PLACA_ANTIGA = re.compile(r"(?<![A-Za-z0-9])([A-Za-z]{3})([-\s]?)(\d{4})(?![A-Za-z0-9])")

# Telefone com +55 ou DDD
_RX_TEL_COM_DDD = re.compile(
    r"(?<!\d)(?:\+?55[\s.\-]*)?(?:\((\d{2})\)|(\d{2}))[\s.\-]*(9?[\s.\-]?\d{4}[\s.\-]?\d{4})(?!\d)"
)
# Telefone local com separador (99999-0000, 9999-0000, 9 9999 0000)
_RX_TEL_LOCAL = re.compile(r"(?<!\d)(?:9[\s.\-]?)?\d{4}[-.\s]\d{4}(?!\d)")

# Sequencias puras de 11 ou 14 digitos fora de contexto monetario / km
_RX_DIGITOS_14 = re.compile(r"(?<!\d)\d{14}(?!\d)")
_RX_DIGITOS_11 = re.compile(r"(?<!\d)\d{11}(?!\d)")


def _sem_acento(texto: str) -> str:
    return unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode("ascii").lower()


def _cpf_digitos_validos(digitos: str) -> bool:
    if len(digitos) != 11 or not digitos.isdigit():
        return False
    if len(set(digitos)) == 1:
        # 00000000000 / 11111111111 ainda sao tratados como CPF/doc mascarado se formatados,
        # mas soltos de 11 digitos nao devem confundir outros numeros; aqui validamos mod 11.
        return False
    soma1 = sum(int(digitos[i]) * (10 - i) for i in range(9))
    d1 = (soma1 * 10) % 11
    d1 = 0 if d1 == 10 else d1
    soma2 = sum(int(digitos[i]) * (11 - i) for i in range(10))
    d2 = (soma2 * 10) % 11
    d2 = 0 if d2 == 10 else d2
    return d1 == int(digitos[9]) and d2 == int(digitos[10])


def _cnpj_digitos_validos(digitos: str) -> bool:
    if len(digitos) != 14 or not digitos.isdigit() or len(set(digitos)) == 1:
        return False
    p1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    p2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    r1 = sum(int(digitos[i]) * p1[i] for i in range(12)) % 11
    d1 = 0 if r1 < 2 else 11 - r1
    r2 = sum(int(digitos[i]) * p2[i] for i in range(13)) % 11
    d2 = 0 if r2 < 2 else 11 - r2
    return d1 == int(digitos[12]) and d2 == int(digitos[13])


def _contexto_monetario_ou_km(texto: str, start: int, end: int) -> bool:
    antes = texto[max(0, start - 6) : start].lower()
    depois = texto[end : min(len(texto), end + 8)].lower()
    if "r$" in antes:
        return True
    if re.match(r"^\s*(?:km|mil)\b", depois):
        return True
    return False


def _eh_chassi_plausivel(token: str) -> bool:
    if len(token) != 17:
        return False
    tem_letra = any("a" <= c.lower() <= "z" for c in token)
    tem_digito = any(c.isdigit() for c in token)
    # VIN real sempre mistura letras e digitos e termina com 4 digitos ou mistura alta de digitos
    n_digitos = sum(c.isdigit() for c in token)
    return tem_letra and tem_digito and n_digitos >= 4


def _eh_placa_antiga_plausivel(prefixo: str, sep: str, digitos: str) -> bool:
    p_norm = _sem_acento(prefixo)
    ano = int(digitos)
    parece_ano = 1980 <= ano <= 2035
    if sep == "-":
        # Com hifen explicito (ex.: ABC-1234): quase sempre placa, salvo palavras como "ano-2020"
        if p_norm in {"ano", "mod", "fab", "ate"} and parece_ano:
            return False
        return True
    if sep == " ":
        # "Gol 2020", "SUV 2022", "BMW 2023", "por 2020", "ano 2021" -> NAO e placa
        if parece_ano:
            return False
        if p_norm in _NAO_PLACA_PREFIXOS:
            return False
        # Exige prefixo todo em maiusculas (ex.: "KXZ 4821") para evitar frases comuns
        return prefixo.isupper()
    # Sem separador (ex.: "ABC1234"): evita prefixo automotivo/comum colado a ano
    if p_norm in _NAO_PLACA_PREFIXOS and parece_ano:
        return False
    return True


def _so_digitos(s: str) -> str:
    return "".join(c for c in s if c.isdigit())


@dataclass
class ResultadoRedacao:
    texto: str
    categorias_removidas: list[str] = field(default_factory=list)
    alterado: bool = False

    def to_dict(self) -> dict[str, Any]:
        return {
            "texto": self.texto,
            "categorias_removidas": list(self.categorias_removidas),
            "alterado": self.alterado,
        }


def redigir_texto(texto: str, *, modo_whisper: bool = False) -> ResultadoRedacao:
    """Remove placa, CPF, CNPJ, telefone, e-mail, chassi e RENAVAM preservando dados do anuncio."""
    if texto is None:
        return ResultadoRedacao(texto="", categorias_removidas=[], alterado=False)
    if not isinstance(texto, str):
        texto = str(texto)

    atual = texto
    cats: set[str] = set()

    def marcar(cat: str, substituto: str):
        def _sub(_m: re.Match[str]) -> str:
            cats.add(cat)
            return substituto
        return _sub

    # 1. E-mail
    atual = _RX_EMAIL.sub(marcar("email", "[e-mail removido]"), atual)

    # 2. Rotulos explicitos (prioridade maxima, inclusive fala transcrita pelo Whisper)
    def _sub_renavam(m: re.Match[str]) -> str:
        dig = _so_digitos(m.group(0))
        if 8 <= len(dig) <= 12:
            cats.add("renavam")
            return "[renavam removido]"
        return m.group(0)

    atual = _RX_ROTULO_RENAVAM.sub(_sub_renavam, atual)

    def _sub_chassi_rotulo(m: re.Match[str]) -> str:
        compacto = re.sub(r"[^A-HJ-NPR-Z0-9]", "", m.group(0).split()[-1] if ":" not in m.group(0) else m.group(0).split(":", 1)[1], flags=re.I)
        # Se vier espacado (Whisper), pega tudo apos a palavra chassi/vin
        apos = re.sub(r"(?i)^.*?\b(?:chassis?|vin)\b\s*(?:[:=\-]|e|é|n[uú]mero|n[º°]?)?\s*", "", m.group(0))
        compacto = re.sub(r"[^A-HJ-NPR-Z0-9]", "", apos, flags=re.I)
        if len(compacto) == 17 and _eh_chassi_plausivel(compacto):
            cats.add("chassi")
            return "[chassi removido]"
        return m.group(0)

    atual = _RX_ROTULO_CHASSI.sub(_sub_chassi_rotulo, atual)

    def _sub_cnpj_rotulo(m: re.Match[str]) -> str:
        dig = _so_digitos(m.group(0))
        if len(dig) == 14:
            cats.add("cnpj")
            return "[cnpj removido]"
        return m.group(0)

    atual = _RX_ROTULO_CNPJ.sub(_sub_cnpj_rotulo, atual)

    def _sub_cpf_rotulo(m: re.Match[str]) -> str:
        dig = _so_digitos(m.group(0))
        if len(dig) == 11:
            cats.add("cpf")
            return "[cpf removido]"
        return m.group(0)

    atual = _RX_ROTULO_CPF.sub(_sub_cpf_rotulo, atual)

    def _sub_placa_rotulo(m: re.Match[str]) -> str:
        cats.add("placa")
        return "[placa removida]"

    atual = _RX_ROTULO_PLACA.sub(_sub_placa_rotulo, atual)

    def _sub_tel_rotulo(m: re.Match[str]) -> str:
        dig = _so_digitos(m.group(0))
        if 8 <= len(dig) <= 13:
            cats.add("telefone")
            return "[telefone removido]"
        return m.group(0)

    atual = _RX_ROTULO_TELEFONE.sub(_sub_tel_rotulo, atual)

    # 3. CNPJ e CPF com mascara
    atual = _RX_CNPJ_MASK.sub(marcar("cnpj", "[cnpj removido]"), atual)
    atual = _RX_CNPJ_SLASH.sub(marcar("cnpj", "[cnpj removido]"), atual)

    def _sub_cpf_mask(m: re.Match[str]) -> str:
        if _contexto_monetario_ou_km(atual, m.start(), m.end()):
            return m.group(0)
        cats.add("cpf")
        return "[cpf removido]"

    atual = _RX_CPF_MASK.sub(_sub_cpf_mask, atual)

    # 4. Chassi ISO 3779 (17 chars) sem rotulo
    def _sub_chassi(m: re.Match[str]) -> str:
        tok = m.group(0)
        if _eh_chassi_plausivel(tok):
            cats.add("chassi")
            return "[chassi removido]"
        return tok

    atual = _RX_CHASSI.sub(_sub_chassi, atual)

    # 5. Placa Mercosul (ABC1D23 / ABC-1D23 / ABC 1D23)
    def _sub_mercosul(m: re.Match[str]) -> str:
        cats.add("placa")
        return "[placa removida]"

    atual = _RX_PLACA_MERCOSUL.sub(_sub_mercosul, atual)

    # 6. Placa antiga (ABC-1234 / ABC1234 / ABC 4821) com protecao contra "Gol 2020"
    def _sub_placa_antiga(m: re.Match[str]) -> str:
        pref, sep, dig = m.group(1), m.group(2), m.group(3)
        if _eh_placa_antiga_plausivel(pref, sep, dig):
            cats.add("placa")
            return "[placa removida]"
        return m.group(0)

    atual = _RX_PLACA_ANTIGA.sub(_sub_placa_antiga, atual)

    # 7. Telefone com DDD / +55
    def _sub_tel_ddd(m: re.Match[str]) -> str:
        if _contexto_monetario_ou_km(atual, m.start(), m.end()):
            return m.group(0)
        ddd_str = m.group(1) or m.group(2) or ""
        corpo = _so_digitos(m.group(3))
        if not ddd_str.isdigit() or int(ddd_str) not in _DDDS_BR:
            return m.group(0)
        # Se tem 9 digitos locais, celular BR comeca com 9
        if len(corpo) == 9 and not corpo.startswith("9"):
            return m.group(0)
        if len(corpo) not in (8, 9):
            return m.group(0)
        # Se veio sem nenhum separador e com 11 digitos, verifica se e CPF valido antes de classificar
        bruto = m.group(0)
        if bruto.isdigit() and len(bruto) == 11 and _cpf_digitos_validos(bruto):
            cats.add("cpf")
            return "[cpf removido]"
        cats.add("telefone")
        return "[telefone removido]"

    atual = _RX_TEL_COM_DDD.sub(_sub_tel_ddd, atual)

    # 8. Telefone local com separador (ex.: 99999-0000, 9999-0000)
    def _sub_tel_local(m: re.Match[str]) -> str:
        if _contexto_monetario_ou_km(atual, m.start(), m.end()):
            return m.group(0)
        dig = _so_digitos(m.group(0))
        if len(dig) == 9 and not dig.startswith("9"):
            return m.group(0)
        if len(dig) not in (8, 9):
            return m.group(0)
        cats.add("telefone")
        return "[telefone removido]"

    atual = _RX_TEL_LOCAL.sub(_sub_tel_local, atual)

    # 9. Sequencias puras de 14 digitos (CNPJ) e 11 digitos (CPF ou RENAVAM) fora de moeda/km
    def _sub_d14(m: re.Match[str]) -> str:
        if _contexto_monetario_ou_km(atual, m.start(), m.end()):
            return m.group(0)
        dig = m.group(0)
        if _cnpj_digitos_validos(dig):
            cats.add("cnpj")
            return "[cnpj removido]"
        return dig

    atual = _RX_DIGITOS_14.sub(_sub_d14, atual)

    def _sub_d11(m: re.Match[str]) -> str:
        if _contexto_monetario_ou_km(atual, m.start(), m.end()):
            return m.group(0)
        dig = m.group(0)
        if _cpf_digitos_validos(dig):
            cats.add("cpf")
            return "[cpf removido]"
        # Se for 11 digitos comecando com 00 (padrao comum de RENAVAM 11 digitos)
        if dig.startswith("00"):
            cats.add("renavam")
            return "[renavam removido]"
        return dig

    atual = _RX_DIGITOS_11.sub(_sub_d11, atual)

    # 10. Modo Whisper: captura sequencias ditadas separadas por espaco/virgula quando ha
    # placa soletrada (ex.: "A B C 1 D 2 3") mesmo sem o rotulo "placa"
    if modo_whisper:
        rx_placa_soletrada = re.compile(
            r"(?<![A-Za-z0-9])\b([A-Za-z])\s+([A-Za-z])\s+([A-Za-z])\s+(\d)\s+([A-Za-z])\s+(\d)\s+(\d)\b(?![A-Za-z0-9])"
        )
        atual = rx_placa_soletrada.sub(marcar("placa", "[placa removida]"), atual)

    return ResultadoRedacao(
        texto=atual,
        categorias_removidas=sorted(cats),
        alterado=(atual != texto),
    )


def detectar_dados_pessoais(texto: str) -> list[str]:
    """Retorna apenas as categorias de dados pessoais detectadas (nunca os valores)."""
    return redigir_texto(texto).categorias_removidas


def redigir_transcricao_whisper(payload: str | dict[str, Any]) -> dict[str, Any]:
    """Redige a saida de transcricao do Whisper (string ou dict JSON `{"text": "..."}`).

    Falha fechada: tipo inesperado retorna erro sem expor texto cru.
    """
    if isinstance(payload, str):
        res = redigir_texto(payload, modo_whisper=True)
        return {
            "ok": True,
            "text": res.texto,
            "categorias_removidas": res.categorias_removidas,
            "alterado": res.alterado,
        }
    if isinstance(payload, dict):
        if "text" not in payload or not isinstance(payload.get("text"), str):
            return {
                "ok": False,
                "erro": "transcricao_sem_campo_text",
                "text": "",
                "categorias_removidas": [],
                "alterado": False,
            }
        res = redigir_texto(payload["text"], modo_whisper=True)
        saida = {k: v for k, v in payload.items() if k != "text"}
        saida["ok"] = bool(payload.get("ok", True))
        saida["text"] = res.texto
        saida["categorias_removidas"] = res.categorias_removidas
        saida["alterado"] = res.alterado
        return saida
    return {
        "ok": False,
        "erro": "payload_invalido",
        "text": "",
        "categorias_removidas": [],
        "alterado": False,
    }


def main(argv: list[str] | None = None) -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    parser = argparse.ArgumentParser(description="Redige dados pessoais antes do prompt do Claw.")
    parser.add_argument("entrada", nargs="?", default="-", help="Arquivo ou '-' para stdin")
    parser.add_argument("--texto", default=None, help="Texto direto na linha de comando")
    parser.add_argument("--whisper", action="store_true", help="Trata entrada como transcricao do Whisper (JSON ou texto)")
    parser.add_argument("--json", action="store_true", help="Imprime resultado em JSON (sem valores originais)")
    args = parser.parse_args(argv)

    if args.texto is not None:
        raw = args.texto
    elif args.entrada == "-":
        raw = sys.stdin.read()
    else:
        with open(args.entrada, encoding="utf-8", errors="replace") as fh:
            raw = fh.read()

    if args.whisper:
        try:
            parsed = json.loads(raw) if raw.lstrip().startswith("{") else raw
        except json.JSONDecodeError:
            parsed = raw
        res = redigir_transcricao_whisper(parsed)
        if args.json:
            print(json.dumps(res, ensure_ascii=False))
        else:
            print(res.get("text", ""))
        return 0 if res.get("ok") else 1

    res = redigir_texto(raw)
    if args.json:
        print(json.dumps(res.to_dict(), ensure_ascii=False))
    else:
        print(res.texto)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
