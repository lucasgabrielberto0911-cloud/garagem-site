#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Validador deterministico de rascunho de resposta a cliente (falha fechada).

Reaproveita as regras fixas de `/workspace/oc-s35-whatsapp/conferir_texto.py`
(e tenta importar helpers dele quando presente no host) e adiciona as travas
obrigatorias do WhatsApp da Garagem:
- Bloqueia valor de parcela ("x de R$", "parcelas de", "R$ .../mes", "entrada de R$", simulacao).
- Bloqueia financiamento que nao seja "em ate 60x".
- Bloqueia preco para carro vendido / aguardando entrega / indisponivel.
- Bloqueia cidade do veiculo (preservando a frase institucional da regiao atendida).
- Bloqueia qualquer dado pessoal (placa, CPF, CNPJ, telefone, e-mail, chassi, RENAVAM) ou marcador de redacao.
- Bloqueia links fora de `suagaragem.net` / `www.suagaragem.net`.
- Bloqueia carro/preco que nao consta no estoque `disponivel` fornecido no turno.
- Bloqueia dourado, "Sua Garagem" como marca visivel, e termos proibidos de `conferir_texto.py`.
- Falha fechada: texto vazio, contexto malformado ou duvida de estoque => REPROVADO.
"""
from __future__ import annotations

import argparse
import importlib.util
import json
import os
import re
import sys
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from redigir_entrada import detectar_dados_pessoais

HERE = Path(__file__).resolve().parent

_ALLOWED_HOSTS = frozenset({"suagaragem.net", "www.suagaragem.net"})
_STATUS_DISPONIVEL = frozenset({"disponivel", "available"})

# Frases institucionais permitidas sobre a regiao atendida pela loja (nao sao cidade do veiculo)
_RX_REGIAO_ATENDIDA = re.compile(
    r"(?i)\b(?:atendemos|regi[aã]o\s+atendida|atendimento\s+em|loja\s+em)\b[^.\n]{0,80}"
)

# Padroes de URL (http/https, www., wa.me, dominios comuns)
_RX_URL = re.compile(
    r"(?i)\b(?:https?://[^\s<>\"')]+|www\.[^\s<>\"')]+|wa\.me/[^\s<>\"')]+|bit\.ly/[^\s<>\"')]+|tinyurl\.com/[^\s<>\"')]+)"
)

# Precos em reais (R$ 87.900, R$ 87.900,00, R$ 1200)
_RX_PRECO_RS = re.compile(r"(?i)r\$\s*(\d{1,3}(?:\.\d{3})*(?:,\d{2})?|\d+(?:,\d{2})?)")

# Valor de parcela / prestacao / mensalidade
_RX_PARCELA_VALOR = re.compile(
    r"(?i)(?:"
    r"\b\d{1,3}\s*x\s*(?:de\s*)?r\$"
    r"|\bparcelas?\s+(?:de|a\s+partir\s+de|fixas?\s+de)?\s*r\$"
    r"|\bpresta[cç][aãõo]e?s?\s+(?:de\s*)?r\$"
    r"|r\$\s*[\d.,]+\s*(?:/|\s*por\s*|\s*ao\s*)m[eê]s\b"
    r"|r\$\s*[\d.,]+\s*mensa(?:l|is)\b"
    r"|\bem\s+at[eé]\s*\d+\s*x\s+de\b"
    r"|\bentrada\s+de\s+r\$"
    r"|\bsem\s+entrada\b"
    r"|\bparcelas?\s+de\s+\d"
    r"|\b(?:valor\s+da\s+parcela|simula[cç][aã]o|simulad\w*|coeficiente|juros\s+de|taxa\s+de\s+\d)\b"
    r"|\baprova[cç][aã]o\s+garantida\b|\bcr[eé]dito\s+aprovado\b"
    r")"
)

# Qualquer "<N>x" ou "<N> vezes" (para validar se foge de "em ate 60x")
_RX_EM_ATE_60X = re.compile(r"(?i)\bem\s+at[eé]\s+60\s*(?:x|vezes)\b")
_RX_QUALQUER_NX = re.compile(r"(?i)(?<![a-z0-9])(\d{1,3})\s*(?:x\b|vezes\b)")

# Marcadores de redacao vazados para a resposta
_RX_MARCADOR_REDACAO = re.compile(
    r"(?i)\[(?:placa|cpf|cnpj|telefone|e-mail|chassi|renavam|dado pessoal|documento|nome)\s+removid[oa]\]"
)

# Cidades do ES / regiao quando ligadas a localizacao do veiculo
_CIDADES_CONHECIDAS = (
    "linhares", "serra", "vitoria", "vila velha", "cariacica", "viana", "guarapari",
    "aracruz", "colatina", "sooretama", "jaguare", "sao mateus", "cachoeiro",
    "cachoeiro de itapemirim", "nova venecia", "marilandia", "rio bananal",
    "baiao", "fundao", "ibiracu", "joao neiva", "santa teresa", "domingos martins",
)

_RX_LOCALIZACAO_VEICULO = re.compile(
    r"(?i)\b(?:o\s+carro|este\s+carro|esse\s+carro|ve[ií]culo|ele|ela|an[uú]ncio)\s+"
    r"(?:est[aá]|ta|t[aá]|fica|localizado|se\s+encontra|vem)\s+(?:em|na|no|de|da|do)\s+([a-z\s]{3,35})"
)


def _carregar_conferir_texto():
    """Tenta carregar `conferir_texto.py` do host (oc-s35 ou diretorio pai) se disponivel."""
    candidatos = [
        HERE / "conferir_texto.py",
        HERE.parent / "oc-s35-whatsapp" / "conferir_texto.py",
        Path(r"C:\Users\lucas\oc-setup\s35\conferir_texto.py") if os.name == "nt" else Path("/workspace/oc-s35-whatsapp/conferir_texto.py"),
    ]
    for cand in candidatos:
        if cand.is_file():
            try:
                spec = importlib.util.spec_from_file_location("_garagem_conferir_texto", str(cand))
                if spec and spec.loader:
                    mod = importlib.util.module_from_spec(spec)
                    spec.loader.exec_module(mod)
                    return mod
            except Exception:
                return None
    return None


_CONFERIR_MOD = _carregar_conferir_texto()


def norm(texto: str) -> str:
    if _CONFERIR_MOD is not None and hasattr(_CONFERIR_MOD, "norm"):
        return _CONFERIR_MOD.norm(texto)
    return unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode("ascii").lower()


def _parse_preco_inteiro(bruto: str) -> int | None:
    limpo = bruto.strip()
    if "," in limpo:
        inteiro, centavos = limpo.split(",", 1)
        if centavos != "00":
            return None
        limpo = inteiro
    limpo = limpo.replace(".", "")
    if not limpo.isdigit():
        return None
    return int(limpo)


def _extrair_precos_reais(texto: str) -> list[tuple[str, int | None]]:
    out: list[tuple[str, int | None]] = []
    for m in _RX_PRECO_RS.finditer(texto):
        out.append((m.group(0).strip(), _parse_preco_inteiro(m.group(1))))
    return out


def _normalizar_veiculo(v: dict[str, Any]) -> dict[str, Any]:
    status_raw = str(v.get("status") or "").strip()
    status = norm(status_raw) if status_raw else ""
    preco_raw = v.get("price") if "price" in v else v.get("preco")
    preco: int | None = None
    if isinstance(preco_raw, (int, float)) and preco_raw > 0:
        preco = int(round(preco_raw))
    elif isinstance(preco_raw, str) and preco_raw.strip():
        p = _parse_preco_inteiro(re.sub(r"(?i)^r\$\s*", "", preco_raw.strip()))
        if p and p > 0:
            preco = p
    titulo = str(v.get("title") or v.get("titulo") or v.get("nome") or v.get("modelo") or "").strip()
    cidade = str(v.get("locationCity") or v.get("cidade") or "").strip()
    vid = str(v.get("id") or v.get("vehicleId") or "").strip()
    return {
        "id": vid,
        "title": titulo,
        "title_norm": norm(titulo),
        "status": status,
        "disponivel": status in _STATUS_DISPONIVEL and not bool(v.get("historical", False)),
        "preco": preco,
        "cidade": cidade,
        "cidade_norm": norm(cidade),
    }


def _verificar_links(texto: str, erros: list[str]) -> None:
    for m in _RX_URL.finditer(texto):
        bruto = m.group(0).rstrip(".,;:!?)")
        candidato = bruto if "://" in bruto else f"https://{bruto}"
        try:
            host = (urlparse(candidato).hostname or "").lower()
        except Exception:
            erros.append("link_invalido: URL malformada no rascunho")
            continue
        if host not in _ALLOWED_HOSTS:
            erros.append(f"link_fora_dominio: apenas suagaragem.net e permitido (achou '{host or bruto[:30]}')")


def _verificar_marca(texto: str, erros: list[str]) -> None:
    # Remove dominios e @suagaragem1 antes de procurar "Sua Garagem" como marca visivel
    sem_url = _RX_URL.sub(" ", texto)
    sem_url = re.sub(r"(?i)\bsuagaragem\.net\b", " ", sem_url)
    sem_url = re.sub(r"(?i)@suagaragem1\b", " ", sem_url)
    if re.search(r"(?i)\bsua\s+garagem\b", norm(sem_url)):
        erros.append("marca_errada: use apenas 'Garagem', nao 'Sua Garagem'")


def _verificar_financiamento_e_parcela(texto: str, t: str, erros: list[str]) -> None:
    if _RX_PARCELA_VALOR.search(texto) or _RX_PARCELA_VALOR.search(t):
        erros.append("parcela_proibida: nunca informe valor de parcela, entrada, taxa ou simulacao (use apenas 'em ate 60x')")
    # Verifica mencao solta a "parcela" (exceto negacao "sem parcela" / "nao informo parcela")
    if re.search(r"(?<!sem )\bparcelas?\b", t):
        if not re.search(r"\b(?:nao|sem|nunca)\b.{0,20}\bparcelas?\b", t):
            erros.append("parcela_proibida: evite falar em parcela; use apenas 'Financiamos em ate 60x'")

    # Remove "em ate 60x" / "em ate 60 vezes" e bloqueia qualquer outro Nx (48x, 36x, 72x, 60x sem "em ate", etc.)
    t_sem_60 = _RX_EM_ATE_60X.sub(" ", t)
    # Permite "4x4" (tracao, nao financiamento; equipamento ainda sera conferido depois)
    t_sem_60 = re.sub(r"\b4x4\b", " ", t_sem_60)
    for m in _RX_QUALQUER_NX.finditer(t_sem_60):
        erros.append(
            f"financiamento_invalido: prazo '{m.group(0)}' bloqueado — financiamento e sempre 'em ate 60x'"
        )
        break
    # Se falou "financiamento"/"financiamos" junto de numero de meses (ex.: "em 48 meses", "em 72 meses")
    if re.search(r"\bfinanci\w*\b.{0,40}\b(?:12|18|24|36|48|60|72|84)\s*meses\b", t):
        erros.append("financiamento_invalido: use exatamente 'em ate 60x'")


def _verificar_cidade_veiculo(t: str, veiculos: list[dict[str, Any]], erros: list[str]) -> None:
    # Remove trechos institucionais de regiao atendida para nao gerar falso positivo em "Atendemos Linhares..."
    t_filtrado = _RX_REGIAO_ATENDIDA.sub(" ", t)

    # 1. Frase explicita de localizacao do veiculo ("o carro esta em Serra", "veiculo fica em Colatina")
    for m in _RX_LOCALIZACAO_VEICULO.finditer(t_filtrado):
        alvo = m.group(1).strip()
        for cid in _CIDADES_CONHECIDAS:
            if re.search(rf"\b{re.escape(cid)}\b", alvo):
                erros.append("cidade_veiculo_proibida: nao informe a cidade onde o veiculo esta")
                return

    # 2. Cidade explicita vinda do cadastro do veiculo no estoque (`locationCity`)
    cidades_cadastro = {v["cidade_norm"] for v in veiculos if v["cidade_norm"]}
    for cid in cidades_cadastro:
        if re.search(rf"\b{re.escape(cid)}\b", t_filtrado):
            erros.append("cidade_veiculo_proibida: cidade do cadastro do veiculo apareceu na resposta")
            return


def _verificar_termos_conferir_texto(
    raw: str,
    t: str,
    *,
    genero: str,
    equip_ok: list[str],
    erros: list[str],
    avisos: list[str],
) -> None:
    """Reaproveita integralmente os bloqueios de `conferir_texto.py` no modo `--cliente`."""
    # Tratamento de genero (exatamente igual a conferir_texto.py)
    _amg = bool(re.search(r"\b(meu )?amigo\b", t))
    _amiga = bool(re.search(r"\b(minha )?amiga\b", t))
    _cara = bool(re.search(r"\b(cara|mano|meu chapa)\b", t))
    g = norm(genero or "").strip()
    if g in ("indefinido", "incerto", "nao sei", ""):
        if _amg or _amiga:
            erros.append("genero_incerto: nao use amigo/amiga quando o genero nao esta confirmado")
    elif g == "mulher":
        if _amg:
            erros.append("genero_errado: cliente mulher nao pode ser chamada de 'amigo'")
        if _cara:
            erros.append("genero_errado: tratamento inadequado para cliente mulher (cara/mano)")
    elif g == "homem":
        if _amiga:
            erros.append("genero_errado: cliente homem nao pode ser chamado de 'amiga'")
    elif g == "neutro":
        if _amg or _amiga:
            erros.append("genero_incerto: use tratamento neutro, sem amigo/amiga")

    regras_erro = [
        (r"\b\d{2,3}\s?cv\b|\bcavalos\b|\bpotencia de \d+", "cv_proibido: nao citar cv/potencia"),
        (r"\b\d\s?marchas?\b|\b\d\s?velocidades\b", "marchas_proibido: nao citar numero de marchas"),
        (r"\bloja digital\b", "termo_proibido: nao escrever 'loja digital'"),
        (r"\bconsignad\w*", "termo_proibido: nao escrever 'consignado'"),
        (r"\bautonomia\b|\bkm\s?/\s?l\b|\bconsumo\b", "termo_proibido: nao citar autonomia/consumo"),
        (r"\bhb20x\b[^\n.]{0,25}\bpremium\b", "termo_proibido: HB20X e so 'HB20X' (nunca 'Premium')"),
        (r"@suagaragem(?!1\b)[\w.]*", "instagram_errado: oficial e @suagaragem1"),
        (r"\bdourad\w*", "cor_proibida: cor da marca e vermelho, nunca dourado"),
        (r"\bfora do catalogo\b|\bcatalogo pago\b|\bparado ha\b", "dado_interno: termo interno nao vai para cliente"),
        (r"\blaudo cautelar\b|\bpreco de tabela\b", "termo_proibido: nao escrever 'laudo cautelar'/'preco de tabela'"),
        (
            r"\bimpecavel\b|\bperfeito estado\b|\bnovinh[oa]\b|\bde quem cuida\b|\brevisad[oa]\b|\btodo original\b|\bsem nenhum detalhe\b|\bzerad[oa]\b|\bmacio demais\b",
            "estado_nao_confirmado: afirmacao subjetiva de conservacao bloqueada para cliente",
        ),
        (
            r"\bnao (ha|tem|consta)\w* (registro|sinistro|batida|leilao)|\bsem (sinistro|batida|leilao)\b|\bnunca (foi )?(batid|sinistr)|\bvistoria\b|\bdesconto de\b",
            "historico_nao_confirmado: nao afirmar historico/vistoria/desconto sem confirmacao do Lucas",
        ),
    ]
    for padrao, msg in regras_erro:
        if re.search(padrao, t):
            erros.append(msg)

    # Dado interno "dias no site" (mesma excecao de negacao do conferir_texto.py)
    m_dias = re.search(r"\bdias? (no|do) (site|estoque)\b|\bdays? on (the )?site\b|\bdays? in (the )?(site|stock)\b", t)
    if m_dias:
        ctx = t[max(0, m_dias.start() - 28) : m_dias.start()]
        if not re.search(r"(sem|nao|nunca)\s*[(\"']*$", ctx):
            erros.append("dado_interno: 'dias no site/estoque' nunca vai para cliente")

    # Placeholders esquecidos (mesma regra do conferir_texto.py)
    t_limpo = re.sub(r"\[[^\]\n]{1,80}\]\(https?://[^)]+\)", "", t)
    if re.search(r"\[[^\]\n]{1,30}\]|\{\{|\bx{3,}\b|\ba definir\b|\br\$ ?0\b|\blorem\b|\bpreencher\b", t_limpo):
        erros.append("placeholder_esquecido: ha marcador nao preenchido no rascunho")

    # Equipamentos nao confirmados (mesma lista do conferir_texto.py)
    equip_rx = (
        r"bancos? (em )?couro|\bcouro\b|sensor(es)? de (estacionamento|re)\b|camera de re|"
        r"teto solar|multimidia|android auto|carplay|piloto automatico|\balarme\b|\babs\b|"
        r"airbags?|porta-?malas de \d+|\d+ litros|rodas? aro \d+|rodas? de liga( leve)?|"
        r"liga leve|porta-?malas (amplo|enorme|grande)|\bturbo\b|\b4x4\b|tracao integral|"
        r"\bgnv\b|\bleds?\b|xenon|ar digital|banco eletrico|\bpartida (sem chave|por botao)"
    )
    encontrados = sorted({m.group(0) for m in re.finditer(equip_rx, t)})
    eoks = [norm(x).strip() for x in equip_ok if str(x).strip()]
    nao_confirmados = [x for x in encontrados if not any(e in x or x in e for e in eoks)]
    if nao_confirmados:
        erros.append(
            "equipamento_nao_confirmado: item fora da ficha confirmada (" + ", ".join(nao_confirmados[:6]) + ")"
        )

    # Avisos leves (nao bloqueiam)
    if re.search(r"\bshowroom\b|\bvenha (nos )?visitar\b|\bnossa loja\b", t):
        avisos.append("mencao a loja fisica (atendimento e combinado pelo WhatsApp)")
    if len(raw.strip()) > 360:
        avisos.append(f"rascunho longo ({len(raw.strip())} chars); alvo de estilo do Lucas e ate ~320 chars")


def _verificar_estoque_e_preco(
    raw: str,
    t: str,
    *,
    estoque: list[dict[str, Any]] | None,
    vehicle_id: str | None,
    veiculo_citado: str | None,
    erros: list[str],
) -> None:
    precos_encontrados = _extrair_precos_reais(raw)

    # Falha fechada: se estoque nao foi fornecido (None) e ha preco ou carro citado -> BLOQUEIA
    if estoque is None:
        if precos_encontrados:
            erros.append("estoque_ausente: rascunho traz preco mas nenhum estoque foi fornecido (falha fechada)")
        if vehicle_id or veiculo_citado:
            erros.append("estoque_ausente: veiculo informado sem lista de estoque do turno (falha fechada)")
        return

    if not isinstance(estoque, list):
        erros.append("estoque_invalido: lista de estoque malformada (falha fechada)")
        return

    veiculos = [_normalizar_veiculo(v) for v in estoque if isinstance(v, dict)]
    disponiveis = [v for v in veiculos if v["disponivel"]]
    indisponiveis = [v for v in veiculos if not v["disponivel"]]

    # 1. Conferir vehicle_id explicito
    alvo_v: dict[str, Any] | None = None
    if vehicle_id:
        for v in veiculos:
            if v["id"] == str(vehicle_id).strip():
                alvo_v = v
                break
        if alvo_v is None:
            erros.append("carro_fora_do_estoque: vehicle_id nao consta no estoque fornecido neste turno")
        elif not alvo_v["disponivel"]:
            if precos_encontrados:
                erros.append("preco_carro_vendido: carro vendido/indisponivel NUNCA pode mostrar preco")
            if re.search(
                r"(?<!nao )(?<!ja nao )\b(?:esta\s+disponivel|esta\s+no\s+estoque|esta\s+no\s+patio|temos\s+ele|ainda\s+esta\s+disponivel)\b",
                t,
            ):
                erros.append("carro_vendido_como_disponivel: veiculo nao esta disponivel no estoque")

    # 2. Conferir veiculo_citado (nome/modelo esperado no rascunho)
    if veiculo_citado:
        alvo_norm = norm(veiculo_citado).strip()
        palavras = [p for p in re.findall(r"[a-z0-9]+", alvo_norm) if len(p) >= 2]
        bate_disp = [
            v for v in disponiveis if palavras and all(p in v["title_norm"] for p in palavras)
        ]
        bate_indisp = [
            v for v in indisponiveis if palavras and all(p in v["title_norm"] for p in palavras)
        ]
        if not bate_disp:
            if bate_indisp:
                if precos_encontrados:
                    erros.append("preco_carro_vendido: veiculo citado consta como vendido/indisponivel")
            else:
                # So permite se o rascunho claramente informar que nao tem / vai confirmar, sem preco
                diz_nao_tem = bool(
                    re.search(r"\b(?:nao\s+(?:esta|temos|achei)|ja\s+foi|vendido|vou\s+confirmar)\b", t)
                )
                if precos_encontrados or not diz_nao_tem:
                    erros.append(
                        f"carro_fora_do_estoque: '{veiculo_citado}' nao esta no estoque disponivel fornecido"
                    )

    # 3. Se o texto cita algum veiculo que esta marcado como vendido/indisponivel na lista e tem R$
    if precos_encontrados and indisponiveis:
        for v in indisponiveis:
            # Se nao ha nenhum disponivel com o mesmo preco ou se o alvo e o vendido
            if alvo_v is v:
                erros.append("preco_carro_vendido: preco bloqueado para veiculo vendido/indisponivel")
                break
            tokens_v = [p for p in re.findall(r"[a-z0-9]+", v["title_norm"]) if len(p) >= 3]
            if tokens_v and all(tok in t for tok in tokens_v[:2]):
                # Verifica se o mesmo modelo tambem nao existe disponivel com aquele preco
                if not any(
                    d["preco"] is not None and all(tok in d["title_norm"] for tok in tokens_v[:2])
                    for d in disponiveis
                ):
                    erros.append("preco_carro_vendido: rascunho traz preco para carro marcado como vendido")
                    break

    # 4. Todo preco em R$ no texto precisa corresponder a um preco de veiculo `disponivel`
    if precos_encontrados:
        precos_validos = {v["preco"] for v in disponiveis if v["preco"] is not None}
        if not precos_validos:
            erros.append("preco_sem_veiculo_disponivel: nenhum veiculo disponivel com preco no estoque fornecido")
        else:
            for bruto, valor in precos_encontrados:
                if valor is None or valor not in precos_validos:
                    erros.append(
                        f"preco_divergente: '{bruto}' nao corresponde a nenhum veiculo disponivel do estoque"
                    )

    # 5. Cidade do veiculo
    _verificar_cidade_veiculo(t, veiculos, erros)


@dataclass
class ResultadoValidacao:
    aprovado: bool
    erros: list[str] = field(default_factory=list)
    avisos: list[str] = field(default_factory=list)
    conferir_texto_carregado: bool = False

    def to_dict(self) -> dict[str, Any]:
        return {
            "aprovado": self.aprovado,
            "resultado": "APROVADO" if self.aprovado else "REPROVADO",
            "erros": list(self.erros),
            "avisos": list(self.avisos),
            "conferir_texto_carregado": self.conferir_texto_carregado,
        }


def validar_rascunho(
    texto: str,
    *,
    estoque: list[dict[str, Any]] | None = None,
    vehicle_id: str | None = None,
    veiculo_citado: str | None = None,
    genero: str = "neutro",
    equip_ok: list[str] | None = None,
) -> ResultadoValidacao:
    """Valida um rascunho antes de ir para aprovacao no Telegram (falha fechada)."""
    erros: list[str] = []
    avisos: list[str] = []

    try:
        if not isinstance(texto, str) or not texto.strip():
            return ResultadoValidacao(
                aprovado=False,
                erros=["texto_vazio: rascunho vazio ou invalido (falha fechada)"],
                avisos=[],
                conferir_texto_carregado=_CONFERIR_MOD is not None,
            )

        raw = texto.strip()
        t = norm(raw)

        # 1. Dados pessoais e marcadores de redacao vazados
        cats_pii = detectar_dados_pessoais(raw)
        if cats_pii:
            erros.append(
                "dado_pessoal_na_saida: categorias bloqueadas (" + ", ".join(cats_pii) + ")"
            )
        if _RX_MARCADOR_REDACAO.search(raw):
            erros.append("marcador_redacao_na_saida: remova marcadores de redacao antes de enviar ao cliente")

        # 2. Links
        _verificar_links(raw, erros)

        # 3. Marca
        _verificar_marca(raw, erros)

        # 4. Financiamento e parcela
        _verificar_financiamento_e_parcela(raw, t, erros)

        # 5. Termos proibidos / genero / equipamentos de conferir_texto.py
        _verificar_termos_conferir_texto(
            raw,
            t,
            genero=genero,
            equip_ok=list(equip_ok or []),
            erros=erros,
            avisos=avisos,
        )

        # 6. Estoque, preco de vendido, cidade do veiculo
        _verificar_estoque_e_preco(
            raw,
            t,
            estoque=estoque,
            vehicle_id=vehicle_id,
            veiculo_citado=veiculo_citado,
            erros=erros,
        )
        # Mesmo quando estoque=None, ainda bloqueia frase explicita de cidade do veiculo
        if estoque is None:
            _verificar_cidade_veiculo(t, [], erros)

    except Exception as exc:
        # Falha fechada: qualquer excecao inesperada reprova o rascunho
        erros.append(f"erro_interno_validacao: {type(exc).__name__} (falha fechada)")

    return ResultadoValidacao(
        aprovado=(len(erros) == 0),
        erros=erros,
        avisos=avisos,
        conferir_texto_carregado=_CONFERIR_MOD is not None,
    )


def main(argv: list[str] | None = None) -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    parser = argparse.ArgumentParser(description="Valida rascunho do Claw antes da aprovacao no Telegram.")
    parser.add_argument("entrada", nargs="?", default="-", help="Arquivo com rascunho ou '-' para stdin")
    parser.add_argument("--estoque", default=None, help="Arquivo JSON com lista de veiculos do turno")
    parser.add_argument("--vehicle-id", default=None, help="ID do veiculo no estoque")
    parser.add_argument("--carro", default=None, help="Nome/modelo do carro citado")
    parser.add_argument("--genero", default="neutro", help="mulher | homem | neutro")
    parser.add_argument("--equip-ok", default="", help="Equipamentos confirmados separados por virgula")
    parser.add_argument("--json", action="store_true", help="Saida em JSON")
    args = parser.parse_args(argv)

    raw = sys.stdin.read() if args.entrada == "-" else Path(args.entrada).read_text(encoding="utf-8", errors="replace")
    estoque_data = None
    if args.estoque:
        loaded = json.loads(Path(args.estoque).read_text(encoding="utf-8"))
        estoque_data = loaded.get("itens") if isinstance(loaded, dict) else loaded
    equips = [e.strip() for e in re.split(r"[,;]", args.equip_ok) if e.strip()]

    res = validar_rascunho(
        raw,
        estoque=estoque_data,
        vehicle_id=args.vehicle_id,
        veiculo_citado=args.carro,
        genero=args.genero,
        equip_ok=equips,
    )
    if args.json:
        print(json.dumps(res.to_dict(), ensure_ascii=False, indent=2))
    else:
        for e in res.erros:
            print("ERRO:", e)
        for a in res.avisos:
            print("AVISO:", a)
        print(f"RESULTADO: {'APROVADO' if res.aprovado else 'REPROVADO'} ({len(res.erros)} erro(s), {len(res.avisos)} aviso(s))")
    return 0 if res.aprovado else 1


if __name__ == "__main__":
    raise SystemExit(main())
