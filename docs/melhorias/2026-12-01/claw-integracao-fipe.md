# Pesquisa: Claw (OpenClaw) × tabela FIPE

**Data:** 2026-12-02 (pasta `2026-12-01`, lote combinado).  
**Escopo:** só pesquisa. Nenhum código do site, nenhum plugin OpenClaw publicado, nenhum serviço pago. O Claw vive **fora deste repositório**; a entrega aqui é o contrato, as lacunas e um cliente Python testável para o host do assistente.  
**Marca:** Garagem (Linhares/ES). Domínio `suagaragem.net`, Instagram `@suagaragem1`. Nas artes e no site, o nome visível é **Garagem**.  
**Área:** `chat` / operação do Claw — **sem** alterar o assistente público do site.

PRs abertos conferidos em 2026-12-02 (`gh pr list`, `#577`, `#582`–`#595` e o lote `#596`–`#606`). Nenhum trata da integração FIPE do Claw. O `#590` endurece Origin no POST do chat público; o `#605` pesquisa IA do avaliador de compra. Esta nota não mexe nesses arquivos.

---

## 1. O que já é válido

O site **já** consulta a FIPE — mas para o **admin**, não para o visitante e não para o Claw.

| Superfície | O que existe hoje | Por que vale preservar |
| --- | --- | --- |
| Cadastro de anúncio | `src/lib/fipe.ts` → Parallelum v1 (`https://parallelum.com.br/fipe/api/v1/...`), timeout 8 s, `revalidate` 3600 s, rejeita placa na query | Hierarquia marca → modelo → ano. `parseFipeQuery` só aceita códigos numéricos. Preço FIPE **não** entra no anúncio sem o botão “Usar”. |
| Referência no estoque | `src/app/api/admin/fipe/route.ts` agrega anúncios parecidos (média/faixa) sem substituir o preço | FIPE e estoque são botões separados. |
| Histórico / avaliador de compra | `src/lib/fipe-history.ts` + `fipe-history-store.ts` → `https://api.tabelafipe.info/api/v1`, flag `PURCHASE_FIPE_HISTORY_ENABLED` **desligada** por padrão | Cache Postgres (`FipeHistoryCache`), lease de 10 s, cooldown de 429, orçamento 30 req/min, TTL 24 h, snapshot em `FipeMonthlyPrice`, **match não confirma identidade**. |
| Identidade persistida | `Vehicle.fipePrice` (admin), `VehicleFipeIdentity` | Placa, chassi e RENAVAM existem no Prisma e **nunca** vão para card, ficha, API pública, JSON-LD ou chat. |
| Assistente **público** | `CHAT_FIPE_REPLY` em `src/lib/chat-prompt.ts`: recusa educada; preço que vale é o do anúncio | Testes em `chat-guard.test.ts` / `chat-prompt.test.ts`. Não colar FIPE no carro da tela. |
| Claw hoje | Bearer `CLAW_LEADS_SECRET` em `/api/internal/leads/whatsapp`, `/api/internal/estoque/parecidos`, `/api/internal/audio/transcrever` | Há canal interno autenticado. **Não há** rota interna de FIPE. |

Regras de negócio que o Claw tem de herdar, mesmo fora do Next.js:

- Carro **vendido** não tem preço em lugar nenhum.
- Financiamento é **“em até 60x”** — nunca valor de parcela.
- Cidade do veículo só no admin.
- FIPE é **média nacional de referência**, não o preço da loja (texto da própria Fundação, repetido na doc Parallelum).
- LGPD: placa, CPF, telefone, chassi e RENAVAM **não entram em prompt nem em query de IA**.

O avaliador de compra já documentou o contrato do `tabelafipe.info` (`docs/pesquisas/2026-11-10-avaliador-compra-entrega.md`): `value_cents` pode vir **string**; `periodo` de `/referencia` pode ser ISO (`2026-12-01T00:00:00.000Z`); EX/EXL empatados não resolvem sozinhos; combustível divergente exige decisão humana.

---

## 2. Lacunas

1. **O Claw não tem ferramenta FIPE.** Se o vendedor pede “quanto está a FIPE do Civic 2020 EXL”, o modelo inventa, busca HTML sem cache, ou recusa. Qualidade real exige ferramenta tipada + skill, não “o LLM dá um jeito”.
2. **Nenhuma API interna do site serve FIPE ao Claw.** `/api/admin/fipe` e `/api/admin/fipe-historico` exigem sessão de admin, não Bearer do Claw. Reusar isso sem desenho novo vaza cookie de painel para o assistente.
3. **O chat público recusa FIPE de propósito.** Integrar FIPE no Claw **não** autoriza ligar FIPE no widget do site. São canais diferentes (consultor no WhatsApp da loja vs. visitante anônimo).
4. **Identidade FIPE no estoque é incompleta.** `VehicleFipeIdentity` existe, mas não é preenchida em massa. O Claw não pode assumir que todo anúncio tem código `NNNNNN-D`.
5. **Histórico no site está desligado.** Flag off; o Claw não deve depender de `FipeMonthlyPrice` em produção.
6. **Consulta por placa é um buraco de LGPD e de provedor.** `placafipe.com` já deu 403/Cloudflare na pesquisa de 2026-11-10. Mesmo se voltar, **placa não vai para o modelo**.
7. **Provedores “públicos” não são iguais.** Medido nesta pesquisa (2026-12-02):
   - `tabelafipe.info` `/referencia` → HTTP 200, mês **dezembro/2026** (`codigo_referencia` 340), `Cache-Control: public, max-age=21600`. Ficha `005340-6` ano 2014 → 24 meses, `value_cents` **string** `"8617000"`.
   - Parallelum **v1** mesma Amarok → `R$ 86.170,00`, `MesReferencia: dezembro de 2026` (bate com o outro).
   - Parallelum **v2** `/references` → lista começa em **novembro/2026** (código 339). Um mês atrasada em relação à v1 no momento da medição. **Não** usar v2 como fonte da verdade sem checar `/referencia` da v1 ou do `tabelafipe.info`.
   - BrasilAPI `/api/fipe/preco/v1/004445-2` e `/api/fipe/tabelas/v1` → **HTTP 500** (“Fonte de dados FIPE temporariamente indisponível”).
   - `tabelafipe.info` `/fipe/004445-2?ano=2023` → **404** (o exemplo da própria documentação está velho). `/busca?q=amarok+high` → 0 resultados; `/match` da mesma Amarok → score 1.0 no código certo + vizinhos 0,79…0,62. **Match ≠ busca lexical.**

---

## 3. O que vale melhorar (prioridade × ganho × risco)

| ID | Melhoria | Prioridade | Ganho | Risco | Onde |
| --- | --- | --- | --- | --- | --- |
| C1 | Skill OpenClaw `garagem-fipe` + cliente Python no host do Claw (cache SQLite, 429, PII, match com confirmação humana) | **P0** | Consultor deixa de receber número inventado; histórico 3/6/12 meses com meses reais | Médio: depende de API de terceiro; mitiga com cache e fallback Parallelum v1 só no preço vigente | Repo **do Claw**, não este |
| C2 | Resposta padrão: FIPE + mês + código + “não é o preço da loja” + “em até 60x” sem parcela | **P0** | Alinha Claw ao DNA comercial | Baixo | Skill |
| C3 | Confirmação humana da versão quando `score < 1` ou houver empate | **P0** | Evita trocar EX por EXL (já visto no avaliador) | Baixo se a skill for rígida; alto se o modelo “escolher o primeiro” | Skill + cliente |
| C4 | Cache local chaveado por `(provedor, path, mês de referência)` até virada da tabela | **P0** | Cabe no limite de 60 req/min; FIPE muda ~1×/mês | Baixo | Python |
| C5 | Fallback Parallelum v1 **somente** para preço vigente, se `tabelafipe.info` falhar; nunca misturar séries | **P1** | Resiliência | Médio: IDs de marca/modelo da Parallelum ≠ código FIPE; precisa do código já conhecido | Python |
| C6 | (PR futuro, outro tema) rota `POST /api/internal/fipe/quote` com Bearer do Claw, reusando `fipe-history-store` | **P2** | Um cache só, orçamento compartilhado com o admin | Alto: Hobby, ISR, flag desligada, superfície nova no site | Este repo, **depois** |
| C7 | Preencher `VehicleFipeIdentity` no cadastro quando o admin confirmar a FIPE | **P2** | Claw consulta por CUID do anúncio sem adivinhar versão | Médio: trabalho de operação, não de API | Admin, PR próprio |

### O que **não** vale melhorar (e por quê)

| Tentação | Por que não |
| --- | --- |
| Ligar FIPE no chat público do site | Já é recusa consciente. Visitante anônimo + FIPE vira âncora de preço e foge do anúncio. Quebra testes e o DNA. |
| Contratar Parallelum Premium / fipe.api.br / apifipe.com.br / “FIPE oficial” | A regra da tarefa **proíbe serviço pago novo**. O plano gratuito (500/dia sem token, 1000/dia com token **gratuito**) basta com cache. Histórico de 1 ano pago não entra. |
| BrasilAPI como fonte primária | 500 no dia da medição; o próprio projeto documenta bloqueio da FIPE oficial em IP de datacenter (PR BrasilAPI #953). Camada extra sem contrato. |
| Parallelum v2 como padrão | Referências atrasadas na medição; histórico `/history` é recurso de plano pago. |
| Dump da tabela inteira / `GET /lote` de 50 em 50 o dia todo | Estoura limite, é uso abusivo, e a FIPE **não** autoriza republicar a base. |
| Consulta por placa no Claw (e pior: mandar a placa ao modelo) | LGPD. Placa identifica o dono. O site já rejeita placa na FIPE do cadastro. |
| O Claw aplicar FIPE como preço de anúncio ou de compra | Preço da loja é decisão humana (já há botão “Usar” no admin). |
| Inventar meses faltantes na série | O avaliador já recusa isso; 24 pontos ≠ variação de 24 meses se houver lacuna. |
| `web_fetch` / browser do OpenClaw no HTML da FIPE | Sem cache, sem contrato, HTML muda, gasta tokens, risco de vazar PII na URL. |
| Expor `fipePrice` em `/api/estoque` ou no widget | Contraria `PUBLIC_VEHICLE_OMIT` e os testes de estoque público. |
| Usar `exec` irrestrito com a fala do cliente interpolada na shell | Injeção. O cliente Python só aceita código `NNNNNN-D` ou marca/modelo/ano sanitizados. |

---

## 4. Fontes (boas práticas atuais)

APIs e limites (conferidos em 2026-12-02, com chamada HTTP real onde indicado):

- [API pública tabelafipe.info](https://tabelafipe.info/api-tabela-fipe) — grátis, sem chave, **60 req/min por IP**, atribuição obrigatória, histórico até 24 meses, `/match`, `/referencia`. Medido: 200 + `max-age=21600`.
- [Parallelum FIPE API v1](https://deividfortuna.github.io/fipe/) — a que o site já usa. 500 req/dia sem token, 1000/dia com token gratuito. Query `?referencia=` para mês antigo (issue [#20](https://github.com/deividfortuna/fipe/issues/20)).
- [FipeAPI v2 / fipe.api.br](https://fipe.api.br/docs/comece-aqui) — mesma família; histórico de 1 ano nos planos pagos; token no header `X-Subscription-Token`. Issue [#101](https://github.com/deividfortuna/fipe/issues/101): domínio `fipe.parallelum.com.br` instável (524); autor sugeriu `https://api.fipe.online`. **Não adotar pago.**
- [BrasilAPI FIPE](https://brasilapi.com.br/docs) — wrapper comunitário. Medido: 500. PR [BrasilAPI#953](https://github.com/BrasilAPI/BrasilAPI/pull/953) (2026-11-10) admite bloqueio da fonte oficial.
- Texto legal da tabela: a FIPE é **parâmetro**, não preço praticado (disclaimer na doc Parallelum e no site da Fundação).

OpenClaw (código fora deste repo):

- [Tools overview](https://docs.openclaw.ai/tools) — ferramenta = ação tipada; skill = instrução repetível; plugin = runtime.
- [Creating skills](https://docs.openclaw.ai/tools/creating-skills) — `SKILL.md`, `{baseDir}`, gating `requires.bins`, teste com `openclaw agent --message`.
- [Inbound webhooks](https://docs.openclaw.ai/automation/cron-jobs/webhooks) — se um job interno precisar acordar o agente; **não** é o caminho da FIPE (a FIPE deve ser ferramenta, não “mande um texto para o LLM buscar”).
- Resultados grandes de ferramenta são truncados (16k–64k caracteres). Por isso o cliente devolve JSON **curto** (variação 1/3/6/12, não 24 linhas cruas no prompt).

HTTP / cache / limites:

- [MDN: HTTP caching](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Caching) — cache **privado** no host do Claw; não cachear 429; respeitar `max-age` quando o provedor manda (6 h em `/referencia`).
- [RFC 9110 §15.5.17 (429)](https://www.rfc-editor.org/rfc/rfc9110#name-429-too-many-requests) + `Retry-After`.
- [RFC 9111](https://www.rfc-editor.org/rfc/rfc9111) — resposta de erro não deve ser reutilizada como sucesso.

LGPD / ANPD:

- [Guia de IA e LGPD (ANPD)](https://www.gov.br/anpd/pt-br) — minimização; dado biométrico/identificador de veículo (placa, RENAVAM, chassi) é dado pessoal quando liga a uma pessoa. Não enviar ao modelo.

Padrão já adotado neste repo: `docs/pesquisas/2026-11-10-avaliador-compra-entrega.md`, `src/lib/fipe-history-store.ts`.

---

## 5. Arquitetura recomendada (Claw, sem mudar o site)

```
Vendedor (WhatsApp da loja)
        │
        ▼
OpenClaw (skill garagem-fipe)
        │  exec: python3 {baseDir}/fipe_client.py quote --code 005340-6 --year 2014
        ▼
Cliente Python (stdlib)
        │  SQLite privado no host  •  ≥1,05 s entre GET  •  timeout 8 s
        ├─ tabelafipe.info  (preço + histórico 24 m)     [primário]
        └─ parallelum.com.br/fipe/api/v1  (preço vigente se o primário cair)
        ▼
JSON curto → modelo formata em português, sem parcela, com disclaimer
```

Por que **não** começar pela rota interna do Next.js:

- A flag de histórico está off; ligá-la sem operação acordada muda o admin.
- Cada chamada autenticada no Hobby compete com o site.
- O Claw já tem disco no host: cache SQLite é o lugar certo para dado que muda uma vez por mês.
- Este PR é pesquisa; um endpoint novo seria outro tema (`infra`/`admin`).

Quando (e só quando) o cadastro passar a gravar `VehicleFipeIdentity` com confirmação humana, um PR futuro pode expor `POST /api/internal/fipe/quote` com o mesmo Bearer das outras rotas internas — **sem** aceitar placa no body.

---

## 6. Skill OpenClaw (exemplo)

Arquivo no workspace do Claw, **não** neste repo: `~/.openclaw/workspace/skills/garagem-fipe/SKILL.md`.

```markdown
---
name: garagem-fipe
description: Consulta tabela FIPE (preço vigente e histórico) via script local. Nunca usa placa, CPF, telefone, chassi ou RENAVAM.
---

# FIPE da Garagem

Use esta skill quando o consultor pedir tabela FIPE, valor FIPE, código FIPE ou variação de preço de uma versão.

## Ferramenta

Rode só o script da skill (nunca `curl` solto, nunca o browser):

    python3 {baseDir}/fipe_client.py match --marca "Honda" --modelo "Civic Sedan EXL 2.0 Flex" --ano 2020
    python3 {baseDir}/fipe_client.py quote --code 014090-2 --year 2020

## Obrigatório

1. Se `match` devolver mais de um candidato com score < 1, ou dois com score igual, **pergunte** qual versão (câmbio, motor, flex). Não escolha o primeiro.
2. Nunca envie placa, CPF, telefone, chassi, RENAVAM ou foto de documento ao script nem ao modelo.
3. Cite sempre o mês de referência e o código FIPE. Diga que é média nacional, **não** o preço da Garagem.
4. Financiamento da loja: “em até 60x”. Proibido calcular ou citar parcela.
5. Carro vendido: sem preço da loja. FIPE de versão genérica só se o consultor pedir explicitamente a tabela, nunca como “preço do anúncio vendido”.
6. Atribuição: “dados via tabelafipe.info”.
7. Se o script falhar (429/503), não invente número. Diga que a tabela está indisponível e ofereça o anúncio do estoque ou o WhatsApp interno.

## Proibido

- Interpolação da fala do cliente em `exec` / shell.
- Publicar FIPE no chat do site (canal errado).
- Tratar FIPE como teto automático de compra ou como preço de vitrine.
```

---

## 7. Cliente Python testável (stdlib)

Copiar para `{baseDir}/fipe_client.py` no host do Claw. Sem pip, sem chave, sem banco da loja.

Validado neste ambiente em 2026-12-02:

- `python3 fipe_client.py` → **4 testes unitários OK** (0,003 s), com rede mockada.
- Fumaça real (não vai para o CI do site): `/referencia` = `2026-12`; quote `005340-6`/2014 = **8.617.000 centavos**; 24 meses; variação 1 mês ≈ **+0,92%**; 12 meses ≈ **−4,7%**; match da Amarok High.CD 2014 → score 1.0 no `005340-6`.

```python
#!/usr/bin/env python3
"""Cliente FIPE para o Claw (OpenClaw) da Garagem — stdlib apenas.

Não envia placa, CPF, telefone, chassi ou RENAVAM. Não escolhe versão sozinho
quando o match empata. Cache local por mês de referência. Respeita 429.
"""
from __future__ import annotations

import json
import re
import sqlite3
import time
import unittest
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from typing import Any, Callable

BASE = "https://api.tabelafipe.info/api/v1"
UA = "Garagem-Claw-FIPE/1.0 (+https://www.suagaragem.net)"
CODE_RE = re.compile(r"^\d{6}-\d$")
PII_KEYS = ("placa", "cpf", "telefone", "phone", "chassi", "chassis", "renavam", "documento")
PII_TEXT = re.compile(
    r"(?i)\b(\d{3}\.?\d{3}\.?\d{3}-?\d{2}|[A-Z]{3}\d[A-Z0-9]\d{2}|REN[A-Z]{0,4}AM|"
    r"chassi|cpf)\b"
)


class FipeError(Exception):
    def __init__(self, message: str, status: int = 503, retry_after: int | None = None):
        super().__init__(message)
        self.status = status
        self.retry_after = retry_after


def parse_cents(value: Any) -> int:
    if isinstance(value, bool) or value is None:
        raise FipeError("Preço FIPE inválido.")
    if isinstance(value, str) and value.isdigit():
        value = int(value)
    if not isinstance(value, int) or value <= 0:
        raise FipeError("Preço FIPE inválido.")
    return value


def parse_month(value: Any) -> str:
    if not isinstance(value, str) or not value:
        raise FipeError("Mês FIPE inválido.")
    if re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", value):
        return value
    if value.endswith("Z") and "T" in value:
        return value[:7]
    raise FipeError("Mês FIPE inválido.")


def reject_pii(payload: dict[str, Any]) -> None:
    lowered = {str(k).lower() for k in payload}
    if lowered & set(PII_KEYS):
        raise FipeError("Consulta recusada: dado pessoal ou de veículo identificado.", 400)
    blob = json.dumps(payload, ensure_ascii=False)
    if PII_TEXT.search(blob):
        raise FipeError("Consulta recusada: possível dado pessoal no texto.", 400)


class RateLimiter:
    def __init__(self, min_interval: float = 1.05, clock: Callable[[], float] = time.monotonic):
        self.min_interval = min_interval
        self.clock = clock
        self._last = 0.0

    def wait(self) -> None:
        now = self.clock()
        gap = self.min_interval - (now - self._last)
        if gap > 0:
            time.sleep(gap)
        self._last = self.clock()


class SqliteCache:
    def __init__(self, path: str = ":memory:"):
        self.conn = sqlite3.connect(path)
        self.conn.execute(
            "CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, payload TEXT NOT NULL, expires_at REAL NOT NULL, status INTEGER NOT NULL)"
        )

    def get(self, key: str) -> dict[str, Any] | None:
        row = self.conn.execute(
            "SELECT payload, expires_at, status FROM cache WHERE key=?", (key,)
        ).fetchone()
        if not row:
            return None
        payload, expires_at, status = row
        if expires_at <= time.time():
            return None
        if status != 200:
            raise FipeError("Consulta FIPE em cooldown.", status, max(1, int(expires_at - time.time())))
        return json.loads(payload)

    def put(self, key: str, payload: dict[str, Any] | None, ttl: int, status: int = 200) -> None:
        self.conn.execute(
            "INSERT OR REPLACE INTO cache(key, payload, expires_at, status) VALUES (?,?,?,?)",
            (key, json.dumps(payload or {}, ensure_ascii=False), time.time() + ttl, status),
        )
        self.conn.commit()


class FipeClient:
    def __init__(
        self,
        opener: Callable[..., Any] | None = None,
        cache: SqliteCache | None = None,
        limiter: RateLimiter | None = None,
        now: Callable[[], datetime] | None = None,
    ):
        self.opener = opener or urllib.request.urlopen
        self.cache = cache or SqliteCache()
        self.limiter = limiter or RateLimiter()
        self.now = now or (lambda: datetime.now(timezone.utc))

    def _ttl_until_next_month(self) -> int:
        stamp = self.now()
        year, month = stamp.year, stamp.month + 1
        if month == 13:
            year, month = year + 1, 1
        nxt = datetime(year, month, 1, tzinfo=timezone.utc)
        return max(300, int((nxt - stamp).total_seconds()))

    def _http(self, path: str) -> dict[str, Any]:
        url = f"{BASE}{path}"
        cached = self.cache.get(url)
        if cached is not None:
            return cached
        self.limiter.wait()
        req = urllib.request.Request(url, headers={"Accept": "application/json", "User-Agent": UA})
        try:
            with self.opener(req, timeout=8) as response:
                raw = response.read()
                if len(raw) > 250_000:
                    raise FipeError("Resposta FIPE grande demais.")
                data = json.loads(raw)
        except urllib.error.HTTPError as err:
            retry = err.headers.get("Retry-After") if err.headers else None
            seconds = int(retry) if retry and retry.isdigit() else 60
            if err.code == 429:
                self.cache.put(url, None, seconds, 429)
                raise FipeError("Limite do provedor FIPE.", 429, seconds) from err
            if err.code == 404:
                raise FipeError("Versão FIPE não encontrada.", 404) from err
            raise FipeError("Provedor FIPE indisponível.", 503) from err
        ttl = 21_600 if path == "/referencia" else min(self._ttl_until_next_month(), 86_400)
        self.cache.put(url, data, ttl)
        return data

    def referencia(self) -> dict[str, Any]:
        data = self._http("/referencia")
        return {
            "periodo": parse_month(data.get("periodo")),
            "label": data.get("label"),
            "codigo": data.get("codigo_referencia"),
        }

    def match(self, marca: str, modelo: str, ano: int) -> list[dict[str, Any]]:
        reject_pii({"marca": marca, "modelo": modelo, "ano": ano})
        if not (1950 <= ano <= self.now().year + 1):
            raise FipeError("Ano-modelo inválido.", 400)
        query = urllib.parse.urlencode(
            {"tipo": "carros", "marca": marca, "modelo": modelo, "ano": str(ano), "limite": "5"}
        )
        body = self._http(f"/match?{query}")
        out = []
        for item in body.get("candidatos") or []:
            out.append(
                {
                    "code": item["codigo_fipe"],
                    "brand": item["marca"],
                    "model": item["modelo"],
                    "year": item["ano"],
                    "fuel": item["combustivel"],
                    "value_cents": parse_cents(item.get("valor_centavos") or item.get("value_cents")),
                    "score": item["score"],
                }
            )
        return out

    def quote(self, code: str, year: int) -> dict[str, Any]:
        if not CODE_RE.fullmatch(code):
            raise FipeError("Código FIPE inválido.", 400)
        body = self._http(f"/fipe/{code}?ano={year}")
        current = body["atual"]
        months: dict[str, int] = {}
        for row in list(body.get("historico") or []) + [current]:
            months[parse_month(row["periodo"])] = parse_cents(row["value_cents"])
        history = [{"month": month, "value_cents": months[month]} for month in sorted(months)]
        current_month = parse_month(current["periodo"])
        current_cents = parse_cents(current["value_cents"])

        def variation(n: int) -> dict[str, Any] | None:
            y, m = map(int, current_month.split("-"))
            m -= n
            while m <= 0:
                y -= 1
                m += 12
            past = months.get(f"{y:04d}-{m:02d}")
            if not past:
                return None
            return {"months": n, "change": current_cents / past - 1}

        return {
            "provider": "tabelafipe.info",
            "attribution": "dados via tabelafipe.info",
            "code": code,
            "year": year,
            "brand": current["brand_name"],
            "model": current["model_name"],
            "fuel": current["fuel_name"],
            "reference_month": current_month,
            "value_cents": current_cents,
            "history_len": len(history),
            "variation": {n: variation(n) for n in (1, 3, 6, 12)},
            "disclaimer": (
                "FIPE é média nacional de referência, não o preço da Garagem. "
                "Financiamento na loja: em até 60x."
            ),
        }


class FakeOpener:
    def __init__(self, mapping: dict[str, tuple[int, dict[str, str], bytes]]):
        self.mapping = mapping
        self.calls = 0

    def __call__(self, req: urllib.request.Request, timeout: int = 8):
        self.calls += 1
        status, headers, body = self.mapping[req.full_url]
        if status >= 400:
            raise urllib.error.HTTPError(req.full_url, status, "err", headers, None)  # type: ignore[arg-type]

        class Resp:
            def read(self_inner):
                return body

            def __enter__(self_inner):
                return self_inner

            def __exit__(self_inner, *args):
                return False

        return Resp()


class FipeClientTests(unittest.TestCase):
    def test_parse_cents_aceita_string(self):
        self.assertEqual(parse_cents("8617000"), 8_617_000)

    def test_recusa_placa(self):
        with self.assertRaises(FipeError):
            reject_pii({"placa": "RPA2J34", "marca": "Fiat"})

    def test_cache_evita_segunda_chamada(self):
        payload = {
            "codigo_fipe": "005340-6",
            "atual": {
                "codigo_fipe": "005340-6",
                "value_cents": "8617000",
                "periodo": "2026-12",
                "brand_name": "VW",
                "model_name": "AMAROK",
                "fuel_name": "Diesel",
            },
            "historico": [
                {
                    "periodo": "2026-11",
                    "value_cents": "8538600",
                    "codigo_fipe": "005340-6",
                    "brand_name": "VW",
                    "model_name": "AMAROK",
                    "fuel_name": "Diesel",
                },
                {
                    "periodo": "2026-12",
                    "value_cents": "8617000",
                    "codigo_fipe": "005340-6",
                    "brand_name": "VW",
                    "model_name": "AMAROK",
                    "fuel_name": "Diesel",
                },
            ],
        }
        url = f"{BASE}/fipe/005340-6?ano=2014"
        opener = FakeOpener({url: (200, {}, json.dumps(payload).encode())})
        client = FipeClient(opener=opener, limiter=RateLimiter(0))
        first = client.quote("005340-6", 2014)
        second = client.quote("005340-6", 2014)
        self.assertEqual(opener.calls, 1)
        self.assertEqual(first["value_cents"], 8_617_000)
        self.assertEqual(second["variation"][1]["change"], 8_617_000 / 8_538_600 - 1)

    def test_429_vira_cooldown(self):
        url = f"{BASE}/referencia"
        opener = FakeOpener({url: (429, {"Retry-After": "30"}, b"")})
        client = FipeClient(opener=opener, limiter=RateLimiter(0))
        with self.assertRaises(FipeError) as ctx:
            client.referencia()
        self.assertEqual(ctx.exception.status, 429)
        self.assertEqual(ctx.exception.retry_after, 30)


if __name__ == "__main__":
    unittest.main()
```

CLI mínimo (acrescentar no mesmo arquivo no host, fora dos testes):

```python
# argparse: match | quote | referencia
# quote imprime JSON (centavos inteiros). O modelo formata em R$.
```

Cuidados de limite (obrigatórios no host):

| Controle | Valor | Motivo |
| --- | --- | --- |
| Intervalo mínimo entre GET | 1,05 s | Cabe em 60/min com folga; não satura o IP da loja |
| Timeout | 8 s | Igual ao site (`fipe-history-store`) |
| Teto do corpo | 250 KB | Igual ao site |
| TTL `/referencia` | 6 h (`max-age` do provedor) | Evita martelar o índice |
| TTL ficha | até o dia 1 do mês seguinte, máx. 24 h | Tabela muda no início do mês; 24 h limita dado podre se o relógio atrasar |
| 429 | grava cooldown e **não** retenta em loop | RFC 9110 |
| User-Agent identificável | `Garagem-Claw-FIPE/1.0` | Boa fé com o provedor gratuito |
| SQLite no host | arquivo privado, não no git, sem PII na chave | Cache privado (MDN) |
| Fallback Parallelum | só com código FIPE já conhecido | Sem N+1 marca/modelo/ano (4 GET gastariam a cota diária) |

---

## 8. Plano de implementação (quando o Lucas autorizar o repo do Claw)

Tema único. **Não** misturar com chat público, avaliador de compra ou cadastro.

### Fase A — P0 no host OpenClaw (sem este repo)

1. Criar `skills/garagem-fipe/` com `SKILL.md` da seção 6 e `fipe_client.py` da seção 7.
2. `python3 fipe_client.py` (unitários) no host.
3. Fumaça: `quote --code 005340-6 --year 2014` e conferir mês vigente contra o site da FIPE (humano).
4. `openclaw skills list` + `openclaw agent --message "qual a FIPE da Amarok High.CD 2.0 2014 diesel aut?"`.
5. Caso de recusa: mensagem com placa → o script deve falhar; o agente **não** tenta `web_fetch`.
6. Caso de desambiguação: “Civic 2020” sem versão → listar candidatos, esperar o consultor.
7. Log: gravar só código FIPE + ano + mês. Proibido logar o texto cru do WhatsApp se contiver telefone.

### Fase B — P1 qualidade da resposta

1. Formatar `value_cents` com `locale pt_BR` **no script** (o modelo não faz conta de dinheiro).
2. Variação só nos meses **exatos** 1/3/6/12; se faltar ponto, devolver `null` e a skill diz “não tenho esse mês”.
3. Fallback Parallelum v1: `GET /carros/marcas/{id}/modelos/{id}/anos/{ano-combustivel}` **somente** se o Claw já tem o caminho, ou pular o fallback e falhar limpo. Não varrer marcas.
4. Comparar preço vigente Parallelum × tabelafipe.info na fumaça mensal; divergência > 0,5% → aviso, não média inventada.

### Fase C — P2 neste repo (PR **separado**, só se a Fase A estiver estável)

1. Não ligar `PURCHASE_FIPE_HISTORY_ENABLED` na Vercel só por causa do Claw.
2. Se quiser um cache compartilhado: `POST /api/internal/fipe/quote` com `hasValidClawBearerAuth`, body `{ code, year }` (regex `^\d{6}-\d$`), **sem** placa, `Cache-Control: no-store` na resposta HTTP (o cache continua no Postgres interno).
3. Reusar `getFipeHistory` / `findFipeCandidates`. Match continua sem auto-seleção.
4. Testes: `internal-auth`, 401 sem Bearer, 400 com placa no JSON, 429 com `Retry-After`.
5. **Não** invalidar ISR público: FIPE não é dado de vitrine.

### Fora de escopo permanente

- Widget do site, JSON-LD, cards, WhatsApp de visitante, Meta, GA4.
- Qualquer `prisma db push`, seed, `.env`, chave.
- Serviço pago, download de fotos, produção.

---

## 9. Como testar esta pesquisa (neste PR)

Só documentação.

```bash
# unitários do exemplo (copiar o bloco para /tmp/fipe_client.py)
python3 /tmp/fipe_client.py

# fumaça opcional, APIs públicas — não é o banco da loja nem o Storage
# python3 -c "from fipe_client import FipeClient; print(FipeClient().referencia())"
```

No site: `npm test`, `npm run lint`, `npx tsc --noEmit`. Build pode falhar só por `DATABASE_URL` do ambiente; o CI decide. Nenhum e2e de tela: o DNA visual não muda.

---

## 10. Arquivos deste PR

- `docs/melhorias/2026-12-01/claw-integracao-fipe.md` (este arquivo)

Nada em `src/`, `prisma/`, `e2e/` ou `package.json`.
