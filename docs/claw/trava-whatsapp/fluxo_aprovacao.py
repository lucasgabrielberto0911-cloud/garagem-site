#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Fluxo de aprovacao allow-once por mensagem no Telegram antes de qualquer envio WhatsApp.

Reaproveita e estende `/workspace/oc-s35-whatsapp/fila_aprovacao.py`:
- O modelo so gera RASCUNHO; nunca chama envio direto ao cliente.
- Entrada do cliente passa por `redigir_entrada.py` antes de montar o resumo do card.
- Rascunho passa por `validar_saida.py` (falha fechada) antes de virar pedido de aprovacao.
- Card no Telegram tem botoes inline SOMENTE com `allow-once` (Aprovar uma vez) e `deny` (Negar).
  `allow-always` e explicitamente proibido e recusado.
- Hash SHA-256 congela o texto exato aprovado: o texto enviado e bit-a-bit o texto aprovado.
- Timeout NAO ENVIA (falha fechada: expira e bloqueia envio).
- Destino travado: resposta vai EXCLUSIVAMENTE para o numero/JID de onde veio a mensagem do cliente.
- Modo padrao e `deliver=False` (`--dry-run`): nada e enviado de verdade sem autorizacao explicita.
- Sem IDs reais nem telefones reais hardcoded no codigo (Telegram ID lido de parametro ou env).
"""
from __future__ import annotations

import hashlib
import importlib.util
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable

from redigir_entrada import redigir_texto
from validar_saida import validar_rascunho

HERE = Path(__file__).resolve().parent
TZ = timezone(timedelta(hours=-3))
HORA_INI = 8
HORA_FIM = 20
TTL_PADRAO_SEGUNDOS = 600  # 10 min (alinhado ao teto do OpenClaw)
TTL_MAX_SEGUNDOS = 600


def _carregar_fila_aprovacao():
    """Carrega `fila_aprovacao.py` do oc-s35 se estiver disponivel no host."""
    candidatos = [
        HERE / "fila_aprovacao.py",
        HERE.parent / "oc-s35-whatsapp" / "fila_aprovacao.py",
        Path(r"C:\Users\lucas\oc-setup\s35\fila_aprovacao.py") if os.name == "nt" else Path("/workspace/oc-s35-whatsapp/fila_aprovacao.py"),
    ]
    for cand in candidatos:
        if cand.is_file():
            try:
                spec = importlib.util.spec_from_file_location("_garagem_fila_aprovacao", str(cand))
                if spec and spec.loader:
                    mod = importlib.util.module_from_spec(spec)
                    spec.loader.exec_module(mod)
                    return mod
            except Exception:
                return None
    return None


_FILA_BASE = _carregar_fila_aprovacao()


def agora_sp() -> datetime:
    return datetime.now(TZ)


def dentro_horario(dt: datetime | None = None) -> bool:
    dt = dt or agora_sp()
    if _FILA_BASE is not None and hasattr(_FILA_BASE, "dentro_horario"):
        return bool(_FILA_BASE.dentro_horario(dt))
    return HORA_INI <= dt.hour < HORA_FIM


def jid_eh_dm(jid: str) -> bool:
    j = str(jid or "").strip()
    if _FILA_BASE is not None and hasattr(_FILA_BASE, "jid_kind"):
        return _FILA_BASE.jid_kind(j) == "dm"
    return j.endswith("@lid") or j.endswith("@s.whatsapp.net")


def resolver_destino_origem(origem_jid: str, auth_dir: Path | None = None) -> tuple[str, str]:
    """Resolve destino exclusivamente a partir do JID de origem (reaproveita fila_aprovacao.py)."""
    j = str(origem_jid or "").strip()
    if not jid_eh_dm(j):
        return ("", "nao-dm")
    if _FILA_BASE is not None and hasattr(_FILA_BASE, "resolver_destino"):
        return _FILA_BASE.resolver_destino(j, auth_dir=auth_dir)
    if j.endswith("@s.whatsapp.net"):
        user = j.split("@")[0].split(":")[0]
        if user.isdigit():
            return ("+" + user, "jid-e164")
    if j.endswith("@lid"):
        return (j, "jid")
    return ("", "sem-destino")


def destino_meta_seguro(target: str, origem: str) -> dict[str, Any]:
    """Metadado seguro de destino para logs/estado (NUNCA inclui o numero)."""
    if _FILA_BASE is not None and hasattr(_FILA_BASE, "destino_ok_log"):
        return dict(_FILA_BASE.destino_ok_log(target, origem))
    if not target:
        return {"tem_destino": False, "origem": origem}
    kind = "e164" if str(target).startswith("+") or str(target).isdigit() else "jid"
    return {"tem_destino": True, "origem": origem, "tipo": kind, "tam": len(str(target))}


def hash_texto(texto: str) -> str:
    """Hash SHA-256 canonico do texto congelado para aprovacao allow-once."""
    return hashlib.sha256(texto.encode("utf-8")).hexdigest()


def hash_destino(destino: str) -> str:
    """Hash opaco do destino para auditoria sem gravar telefone em texto claro nos logs."""
    return hashlib.sha256(destino.strip().encode("utf-8")).hexdigest()[:16]


def _openclaw_bin() -> str:
    if _FILA_BASE is not None and hasattr(_FILA_BASE, "openclaw_bin"):
        return str(_FILA_BASE.openclaw_bin())
    env = os.environ.get("OPENCLAW_BIN")
    if env:
        return env
    for cand in (
        shutil.which("openclaw"),
        shutil.which("openclaw.cmd"),
    ):
        if cand and os.path.isfile(cand):
            return cand
    return "openclaw"


def _transporte_cli_openclaw(
    channel: str,
    target: str,
    text: str,
    *,
    deliver: bool,
    buttons: list[list[dict[str, str]]] | None = None,
) -> dict[str, Any]:
    """Transporte padrao via CLI do OpenClaw. Com deliver=False, usa --dry-run obrigatorio."""
    if not target:
        return {"ok": False, "motivo": "sem_destino", "dry": True}
    cmd = [
        _openclaw_bin(),
        "message",
        "send",
        "--channel",
        channel,
        "--target",
        target,
        "--message",
        text,
        "--json",
    ]
    if buttons and channel == "telegram":
        cmd += ["--buttons", json.dumps(buttons, ensure_ascii=False)]
    if not deliver:
        cmd.append("--dry-run")
    try:
        r = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=45,
        )
    except Exception as exc:
        return {"ok": False, "motivo": type(exc).__name__, "dry": not deliver}
    out = (r.stdout or "") + (r.stderr or "")
    # Nunca devolve stdout cru (pode ecoar telefone/target)
    return {"ok": r.returncode == 0, "rc": r.returncode, "dry": not deliver, "bytes": len(out)}


TransportFn = Callable[..., dict[str, Any]]


class FluxoAprovacaoTrava:
    """Gerencia rascunhos, cards Telegram com botoes e envio allow-once travado por hash e origem."""

    def __init__(
        self,
        state_dir: Path | str,
        *,
        lucas_telegram_id: str | None = None,
        auth_dir: Path | None = None,
        transport: TransportFn | None = None,
        clock: Callable[[], datetime] | None = None,
    ) -> None:
        self.state_dir = Path(state_dir)
        self.state_dir.mkdir(parents=True, exist_ok=True)
        self.fila_path = self.state_dir / "fila-trava.json"
        self.audit_path = self.state_dir / "auditoria-trava.jsonl"
        self.lucas_telegram_id = str(
            lucas_telegram_id if lucas_telegram_id is not None else os.environ.get("CLAW_LUCAS_TELEGRAM_ID", "")
        ).strip()
        self.auth_dir = auth_dir
        self.transport: TransportFn = transport or _transporte_cli_openclaw
        self.clock: Callable[[], datetime] = clock or agora_sp

    def _carregar_fila(self) -> dict[str, Any]:
        if not self.fila_path.exists():
            return {"versao": 1, "itens": []}
        return json.loads(self.fila_path.read_text(encoding="utf-8"))

    def _salvar_fila(self, data: dict[str, Any]) -> None:
        self.fila_path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.fila_path.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        tmp.replace(self.fila_path)

    def _registrar_auditoria(self, evento: str, **campos: Any) -> None:
        """Grava log estruturado sem telefone, sem PII e sem texto completo do cliente."""
        reg = {
            "ts": self.clock().isoformat(timespec="seconds"),
            "evento": evento,
            **campos,
        }
        with self.audit_path.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps(reg, ensure_ascii=False) + "\n")

    def criar_rascunho(
        self,
        *,
        origem_jid: str,
        mensagem_cliente: str,
        rascunho_texto: str,
        estoque: list[dict[str, Any]] | None,
        vehicle_id: str | None = None,
        veiculo_citado: str | None = None,
        genero: str = "neutro",
        equip_ok: list[str] | None = None,
        fotos_ordenadas: list[str] | None = None,
        ttl_segundos: int = TTL_PADRAO_SEGUNDOS,
        origem_numero_explicito: str | None = None,
    ) -> dict[str, Any]:
        """Cria um rascunho congelado para aprovacao. Nao envia nada ao WhatsApp."""
        # 1. Bloqueia qualquer canal que nao seja DM 1:1 (recusa grupo, status, broadcast)
        if not jid_eh_dm(origem_jid):
            self._registrar_auditoria("rascunho_bloqueado_nao_dm", motivo="somente_dm_1_para_1")
            return {
                "ok": False,
                "status": "bloqueado_canal",
                "motivo": "somente mensagens 1:1 (DM) podem gerar rascunho; grupos e status sao bloqueados",
                "enviado": False,
            }

        # 2. Resolve destino EXCLUSIVAMENTE do envelope de origem (nunca do texto do modelo)
        destino, origem_tipo = resolver_destino_origem(origem_jid, auth_dir=self.auth_dir)
        if origem_numero_explicito and not destino:
            # Aceita numero vindo do envelope do transporte apenas quando JID nao trouxe E.164
            limpo = re.sub(r"[^\d+]", "", origem_numero_explicito)
            if limpo:
                destino = limpo
                origem_tipo = "envelope-transporte"
        if not destino:
            self._registrar_auditoria("rascunho_bloqueado_sem_destino")
            return {
                "ok": False,
                "status": "bloqueado_destino",
                "motivo": "nao foi possivel resolver o numero de origem da mensagem",
                "enviado": False,
            }

        # 3. Redige entrada do cliente para resumo seguro do card (sem guardar PII)
        entrada_red = redigir_texto(mensagem_cliente or "")
        resumo_entrada = entrada_red.texto.strip()[:220]

        # 4. Valida rascunho com falha fechada ANTES de oferecer aprovacao
        val = validar_rascunho(
            rascunho_texto,
            estoque=estoque,
            vehicle_id=vehicle_id,
            veiculo_citado=veiculo_citado,
            genero=genero,
            equip_ok=equip_ok,
        )
        if not val.aprovado:
            self._registrar_auditoria(
                "rascunho_bloqueado_validacao",
                destino_hash=hash_destino(destino),
                n_erros=len(val.erros),
                erros=val.erros[:6],
            )
            return {
                "ok": False,
                "status": "bloqueado_validacao",
                "erros": val.erros,
                "avisos": val.avisos,
                "categorias_pii_entrada": entrada_red.categorias_removidas,
                "enviado": False,
            }

        texto_congelado = rascunho_texto.strip()
        agora = self.clock()
        ttl = max(30, min(int(ttl_segundos), TTL_MAX_SEGUNDOS))
        expira_em = agora + timedelta(seconds=ttl)
        aprovacao_id = secrets.token_hex(6)
        sha = hash_texto(texto_congelado)

        item = {
            "aprovacao_id": aprovacao_id,
            "status": "pendente",
            "allow_once_usado": False,
            "criado_em": agora.isoformat(timespec="seconds"),
            "expira_em": expira_em.isoformat(timespec="seconds"),
            "origem_jid": origem_jid,
            "destino_origem": destino,
            "destino_hash": hash_destino(destino),
            "destino_meta": destino_meta_seguro(destino, origem_tipo),
            "resumo_cliente_redigido": resumo_entrada,
            "categorias_pii_entrada": entrada_red.categorias_removidas,
            "texto_congelado": texto_congelado,
            "texto_hash": sha,
            "vehicle_id": vehicle_id,
            "veiculo_citado": veiculo_citado,
            "genero": genero,
            "equip_ok": list(equip_ok or []),
            "estoque_snapshot": list(estoque) if isinstance(estoque, list) else None,
            "fotos_ordenadas": list(fotos_ordenadas or [])[:6],
            "avisos": val.avisos,
            "enviado": False,
        }

        fila = self._carregar_fila()
        fila["itens"].append(item)
        self._salvar_fila(fila)
        self._registrar_auditoria(
            "rascunho_criado",
            aprovacao_id=aprovacao_id,
            destino_hash=item["destino_hash"],
            texto_hash=sha[:12],
            expira_em=item["expira_em"],
            categorias_pii_entrada=item["categorias_pii_entrada"],
        )
        return {
            "ok": True,
            "status": "pendente",
            "aprovacao_id": aprovacao_id,
            "texto_hash": sha,
            "expira_em": item["expira_em"],
            "card": self.montar_card_telegram(item),
            "enviado": False,
        }

    def montar_card_telegram(self, item: dict[str, Any]) -> dict[str, Any]:
        """Monta texto + botoes inline do Telegram (SOMENTE allow-once e deny; zero PII/telefone)."""
        aprov_id = item["aprovacao_id"]
        hash_curto = item["texto_hash"][:12]
        linhas = [
            f"Rascunho WhatsApp #{aprov_id} (NAO enviado — aguarda sua aprovacao)",
            f"Cliente disse (redigido): {item.get('resumo_cliente_redigido') or '(sem resumo)'}",
        ]
        if item.get("categorias_pii_entrada"):
            cats = ", ".join(item["categorias_pii_entrada"])
            linhas.append(f"Dado pessoal removido antes da IA ({cats}) — ficou so no WhatsApp.")
        if item.get("veiculo_citado"):
            linhas.append(f"Veiculo: {item['veiculo_citado']}")
        linhas += [
            "",
            "Texto congelado para envio:",
            item["texto_congelado"],
            "",
        ]
        if item.get("fotos_ordenadas"):
            linhas.append(f"Fotos na ordem da ficha ({len(item['fotos_ordenadas'])}):")
            for idx, foto in enumerate(item["fotos_ordenadas"], 1):
                linhas.append(f"  {idx}. {foto}")
            linhas.append("")
        linhas += [
            f"Hash SHA-256: {hash_curto} | Expira em: {item['expira_em']} (timeout NAO envia)",
            "Destino travado no numero de origem da conversa.",
        ]

        # Somente allow-once e deny — NUNCA allow-always!
        botoes = [
            [
                {
                    "text": "Aprovar uma vez (enviar)",
                    "callback_data": f"trava:allow-once:{aprov_id}:{hash_curto}",
                },
                {
                    "text": "Negar",
                    "callback_data": f"trava:deny:{aprov_id}:{hash_curto}",
                },
            ]
        ]
        return {
            "texto": "\n".join(linhas),
            "buttons": botoes,
            "allowed_decisions": ["allow-once", "deny"],
        }

    def enviar_card_telegram(
        self,
        aprovacao_id: str,
        *,
        deliver: bool = False,
    ) -> dict[str, Any]:
        """Envia o card de aprovacao para o Telegram do Lucas (dry-run por padrao)."""
        if not self.lucas_telegram_id:
            return {
                "ok": False,
                "motivo": "lucas_telegram_id_nao_configurado",
                "enviado": False,
            }
        fila = self._carregar_fila()
        item = next((x for x in fila["itens"] if x["aprovacao_id"] == aprovacao_id), None)
        if not item:
            return {"ok": False, "motivo": "aprovacao_nao_encontrada", "enviado": False}
        if item["status"] != "pendente":
            return {"ok": False, "motivo": f"status_nao_pendente:{item['status']}", "enviado": False}

        card = self.montar_card_telegram(item)
        res = self.transport(
            "telegram",
            self.lucas_telegram_id,
            card["texto"],
            deliver=deliver,
            buttons=card["buttons"],
        )
        self._registrar_auditoria(
            "card_telegram_despachado",
            aprovacao_id=aprovacao_id,
            deliver=deliver,
            ok=bool(res.get("ok")),
        )
        return {"ok": bool(res.get("ok")), "card": card, "transporte": res, "deliver": deliver}

    def expirar_pendentes(self) -> list[str]:
        """Expira itens vencidos garantindo que timeout NUNCA envia."""
        agora = self.clock()
        fila = self._carregar_fila()
        expirados: list[str] = []
        mudou = False
        for item in fila["itens"]:
            if item.get("status") != "pendente":
                continue
            expira_em = datetime.fromisoformat(item["expira_em"])
            if agora >= expira_em:
                item["status"] = "expirado"
                item["allow_once_usado"] = True
                item["enviado"] = False
                item["decidido_em"] = agora.isoformat(timespec="seconds")
                expirados.append(item["aprovacao_id"])
                mudou = True
                self._registrar_auditoria(
                    "aprovacao_expirada_sem_envio",
                    aprovacao_id=item["aprovacao_id"],
                )
        if mudou:
            self._salvar_fila(fila)
        return expirados

    def processar_decisao(
        self,
        *,
        aprovacao_id: str,
        decisao: str,
        aprovador_id: str,
        hash_esperado: str | None = None,
        destino_solicitado: str | None = None,
        texto_editado: str | None = None,
        deliver: bool = False,
    ) -> dict[str, Any]:
        """Processa decisao do Lucas no Telegram com trava allow-once, hash e destino."""
        # 1. Verifica autorizacao do aprovador (somente o Lucas)
        if not self.lucas_telegram_id or str(aprovador_id).strip() != self.lucas_telegram_id:
            self._registrar_auditoria(
                "decisao_recusada_aprovador",
                aprovacao_id=aprovacao_id,
            )
            return {
                "ok": False,
                "motivo": "aprovador_nao_autorizado",
                "enviado": False,
            }

        dec = (decisao or "").strip().lower()
        # 2. Bloqueia explicitamente allow-always
        if dec == "allow-always":
            self._registrar_auditoria(
                "decisao_recusada_allow_always",
                aprovacao_id=aprovacao_id,
            )
            return {
                "ok": False,
                "motivo": "allow_always_proibido: aprovacao e estritamente allow-once por mensagem",
                "enviado": False,
            }

        if dec not in ("allow-once", "deny", "editar"):
            return {
                "ok": False,
                "motivo": f"decisao_invalida:{dec}",
                "enviado": False,
            }

        fila = self._carregar_fila()
        item = next((x for x in fila["itens"] if x["aprovacao_id"] == aprovacao_id), None)
        if not item:
            return {"ok": False, "motivo": "aprovacao_nao_encontrada", "enviado": False}

        # 3. Allow-once: recusa replay ou item ja finalizado
        if item.get("allow_once_usado") or item.get("status") != "pendente":
            self._registrar_auditoria(
                "decisao_recusada_ja_usada",
                aprovacao_id=aprovacao_id,
                status_atual=item.get("status"),
            )
            return {
                "ok": False,
                "motivo": f"aprovacao_ja_consumida_ou_encerrada:{item.get('status')}",
                "enviado": False,
            }

        # 4. Timeout: NUNCA envia apos expirar (falha fechada)
        agora = self.clock()
        expira_em = datetime.fromisoformat(item["expira_em"])
        if agora >= expira_em:
            item["status"] = "expirado"
            item["allow_once_usado"] = True
            item["enviado"] = False
            item["decidido_em"] = agora.isoformat(timespec="seconds")
            self._salvar_fila(fila)
            self._registrar_auditoria("decisao_recusada_timeout", aprovacao_id=aprovacao_id)
            return {
                "ok": False,
                "motivo": "timeout_expirado: aprovacao venceu e nada foi enviado",
                "status": "expirado",
                "enviado": False,
            }

        # 5. Negar
        if dec == "deny":
            item["status"] = "negado"
            item["allow_once_usado"] = True
            item["enviado"] = False
            item["decidido_em"] = agora.isoformat(timespec="seconds")
            self._salvar_fila(fila)
            self._registrar_auditoria("aprovacao_negada", aprovacao_id=aprovacao_id)
            return {"ok": True, "status": "negado", "enviado": False}

        # 6. Edicao pelo Lucas: passa pela mesma validacao deterministica e nunca volta a IA
        if dec == "editar":
            if not texto_editado or not texto_editado.strip():
                return {"ok": False, "motivo": "texto_editado_vazio", "enviado": False}
            val_edit = validar_rascunho(
                texto_editado,
                estoque=item.get("estoque_snapshot"),
                vehicle_id=item.get("vehicle_id"),
                veiculo_citado=item.get("veiculo_citado"),
                genero=item.get("genero") or "neutro",
                equip_ok=item.get("equip_ok") or [],
            )
            if not val_edit.aprovado:
                return {
                    "ok": False,
                    "motivo": "texto_editado_reprovado",
                    "erros": val_edit.erros,
                    "enviado": False,
                }
            texto_final = texto_editado.strip()
            novo_hash = hash_texto(texto_final)
            item["texto_congelado"] = texto_final
            item["texto_hash"] = novo_hash
            item["editado_pelo_lucas"] = True
            # Edicao congela o novo texto e exige confirmacao explicita ou prossegue se chamado com allow-once
            self._salvar_fila(fila)
            self._registrar_auditoria(
                "rascunho_editado_pelo_lucas",
                aprovacao_id=aprovacao_id,
                texto_hash=novo_hash[:12],
            )
            return {
                "ok": True,
                "status": "pendente",
                "texto_hash": novo_hash,
                "card": self.montar_card_telegram(item),
                "enviado": False,
            }

        # 7. Aprovacao allow-once: verifica integridade do texto pelo hash SHA-256
        texto_congelado = item["texto_congelado"]
        hash_atual = hash_texto(texto_congelado)
        if hash_atual != item["texto_hash"]:
            item["status"] = "bloqueado_adulterado"
            item["allow_once_usado"] = True
            self._salvar_fila(fila)
            self._registrar_auditoria("bloqueio_hash_arquivo_adulterado", aprovacao_id=aprovacao_id)
            return {
                "ok": False,
                "motivo": "hash_divergente_em_disco: texto foi alterado apos congelamento",
                "enviado": False,
            }

        if hash_esperado:
            esp = hash_esperado.strip().lower()
            if not (hash_atual == esp or hash_atual.startswith(esp) and len(esp) >= 12):
                self._registrar_auditoria("bloqueio_hash_callback_divergente", aprovacao_id=aprovacao_id)
                return {
                    "ok": False,
                    "motivo": "hash_divergente: o texto aprovado no botao nao bate com o rascunho congelado",
                    "enviado": False,
                }

        # 8. Trava de destino: resposta SOMENTE para o numero de onde veio a mensagem
        destino_travado = item["destino_origem"]
        if destino_solicitado is not None and destino_solicitado.strip() != destino_travado:
            self._registrar_auditoria("bloqueio_destino_divergente", aprovacao_id=aprovacao_id)
            return {
                "ok": False,
                "motivo": "destino_divergente: resposta so pode ir para o numero de origem da conversa",
                "enviado": False,
            }

        # 9. Revalidacao deterministica (defesa em profundidade)
        val_final = validar_rascunho(
            texto_congelado,
            estoque=item.get("estoque_snapshot"),
            vehicle_id=item.get("vehicle_id"),
            veiculo_citado=item.get("veiculo_citado"),
            genero=item.get("genero") or "neutro",
            equip_ok=item.get("equip_ok") or [],
        )
        if not val_final.aprovado:
            item["status"] = "bloqueado_revalidacao"
            item["allow_once_usado"] = True
            self._salvar_fila(fila)
            return {
                "ok": False,
                "motivo": "revalidacao_falhou",
                "erros": val_final.erros,
                "enviado": False,
            }

        # 10. Horario comercial quando deliver=True (herdado de fila_aprovacao.py)
        if deliver and not dentro_horario(agora):
            self._registrar_auditoria("bloqueio_fora_horario", aprovacao_id=aprovacao_id)
            return {
                "ok": False,
                "motivo": f"fora do horario da loja ({HORA_INI}h-{HORA_FIM}h); nada foi enviado",
                "enviado": False,
            }

        # 11. Consome allow-once ANTES do envio para impedir duplo disparo
        item["allow_once_usado"] = True
        item["decidido_em"] = agora.isoformat(timespec="seconds")
        self._salvar_fila(fila)

        envio = self.transport(
            "whatsapp",
            destino_travado,
            texto_congelado,
            deliver=deliver,
        )
        ok_envio = bool(envio.get("ok"))
        item["status"] = "enviado" if (deliver and ok_envio) else ("simulado" if ok_envio else "falhou")
        item["enviado"] = bool(deliver and ok_envio)
        item["envio_hash_confirmado"] = hash_atual
        item["transporte"] = {k: v for k, v in envio.items() if k != "target"}
        self._salvar_fila(fila)

        self._registrar_auditoria(
            "aprovacao_allow_once_executada",
            aprovacao_id=aprovacao_id,
            status=item["status"],
            deliver=deliver,
            texto_hash=hash_atual[:12],
            destino_hash=item["destino_hash"],
        )
        return {
            "ok": ok_envio,
            "status": item["status"],
            "deliver": deliver,
            "enviado": item["enviado"],
            "texto_enviado": texto_congelado,
            "texto_hash": hash_atual,
            "destino_hash": item["destino_hash"],
            "transporte": item["transporte"],
        }
