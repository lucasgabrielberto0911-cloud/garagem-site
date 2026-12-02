#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Instalador seguro da trava do WhatsApp do Claw (com backup imutavel e rollback).

Regras duras deste instalador:
- Padrao e `--dry-run`: sem `--aplicar`, nao escreve nada em disco.
- NUNCA toca em `openclaw.json`, `.env`, `gateway.cmd`, `GATEWAY.lock`.
- NUNCA reinicia o gateway, NUNCA ativa o WhatsApp, NUNCA envia mensagem.
- Faz BACKUP imutavel (com manifesto SHA-256) ANTES de copiar ou alterar `AGENTS.md`.
- Insere `AGENTS-topo.fragment.md` no TOPO do `AGENTS.md` de forma idempotente.
- Roda a suite `unittest` no destino instalado; se algum teste falhar, faz rollback automatico.
- `--rollback [dir-backup]` restaura integralmente o estado anterior (por padrao usa o ultimo backup).

Uso:
  python instalar_trava.py --dry-run
  python instalar_trava.py --aplicar
  python instalar_trava.py --rollback
"""
from __future__ import annotations

import argparse
import datetime
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
MARCADOR_INI = "<!-- INICIO:GARAGEM-TRAVA-TOPO -->"
MARCADOR_FIM = "<!-- FIM:GARAGEM-TRAVA-TOPO -->"

ARQUIVOS_PACOTE = [
    "AGENTS-topo.fragment.md",
    "redigir_entrada.py",
    "validar_saida.py",
    "fluxo_aprovacao.py",
    "instalar_trava.py",
    "config-sugerida.md",
    "LEIA-TRAVA.md",
]


def _sha256(path: Path) -> str | None:
    if not path.is_file():
        return None
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _caminhos_padrao() -> tuple[Path, Path]:
    if os.name == "nt":
        home = Path.home()
        return home / ".openclaw", home / "oc-setup" / "trava-whatsapp"
    return Path.home() / ".openclaw", HERE / "_staging_local"


def aplicar_fragmento_topo(conteudo_atual: str, fragmento: str) -> str:
    """Insere ou substitui o bloco fixo no TOPO do AGENTS.md sem duplicar."""
    bloco = fragmento.strip()
    if MARCADOR_INI not in bloco or MARCADOR_FIM not in bloco:
        bloco = f"{MARCADOR_INI}\n{bloco}\n{MARCADOR_FIM}"

    padrao = re.compile(
        re.escape(MARCADOR_INI) + r".*?" + re.escape(MARCADOR_FIM),
        re.S,
    )
    if padrao.search(conteudo_atual):
        sem_antigo = padrao.sub("", conteudo_atual).lstrip("\r\n")
        return bloco + ("\n\n" + sem_antigo if sem_antigo else "\n")

    limpo = conteudo_atual.lstrip("\r\n")
    if not limpo:
        return bloco + "\n"
    return bloco + "\n\n" + limpo


def _backup_arquivo(src: Path, bak_root: Path, chave: str) -> dict[str, Any]:
    if not src.exists():
        return {"origem": str(src), "existia": False, "sha256_antes": None, "backup_rel": None}
    rel = f"files/{chave}"
    dst = bak_root / rel
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, dst)
    return {
        "origem": str(src),
        "existia": True,
        "sha256_antes": _sha256(src),
        "backup_rel": rel,
    }


def _rodar_testes(destino: Path) -> tuple[bool, str]:
    r = subprocess.run(
        [sys.executable, "-m", "unittest", "discover", "-s", "tests", "-v"],
        cwd=str(destino),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=120,
    )
    saida = (r.stdout or "") + (r.stderr or "")
    return r.returncode == 0, saida


def instalar(
    *,
    openclaw_dir: Path,
    destino: Path,
    dry_run: bool = True,
    pular_testes: bool = False,
) -> dict[str, Any]:
    """Instala pacote + bloco de topo no AGENTS.md com backup previo e rollback automatico em falha."""
    agents_path = openclaw_dir / "workspace" / "AGENTS.md"
    frag_src = HERE / "AGENTS-topo.fragment.md"
    if not frag_src.is_file():
        return {"ok": False, "motivo": f"fragmento ausente: {frag_src}"}

    fragmento = frag_src.read_text(encoding="utf-8")
    agents_atual = agents_path.read_text(encoding="utf-8", errors="replace") if agents_path.is_file() else ""
    agents_novo = aplicar_fragmento_topo(agents_atual, fragmento)

    plano = {
        "dry_run": dry_run,
        "openclaw_dir": str(openclaw_dir),
        "destino": str(destino),
        "agents_path": str(agents_path),
        "agents_existia": agents_path.is_file(),
        "arquivos_pacote": list(ARQUIVOS_PACOTE),
        "toca_openclaw_json": False,
        "toca_env": False,
        "reinicia_gateway": False,
        "ativa_whatsapp": False,
    }
    if dry_run:
        return {"ok": True, "modo": "dry-run", "plano": plano}

    ts = datetime.datetime.now().strftime("%Y%m%d-%H%M%S-%f")
    bak_dir = destino / "bak" / f"trava-{ts}"
    bak_dir.mkdir(parents=True, exist_ok=True)

    registros: list[dict[str, Any]] = []

    # 1. Backup do AGENTS.md antes de alterar
    registros.append(_backup_arquivo(agents_path, bak_dir, "AGENTS.md"))

    # 2. Backup dos arquivos ja existentes no destino antes de copiar
    for nome in ARQUIVOS_PACOTE:
        registros.append(_backup_arquivo(destino / nome, bak_dir, f"destino/{nome}"))

    tests_src = HERE / "tests"
    tests_dst = destino / "tests"
    if tests_src.is_dir():
        for arq in sorted(tests_src.iterdir()):
            if arq.is_file() and arq.suffix == ".py":
                registros.append(
                    _backup_arquivo(tests_dst / arq.name, bak_dir, f"destino/tests/{arq.name}")
                )

    manifesto = {
        "versao": 1,
        "criado_em": datetime.datetime.now().isoformat(timespec="seconds"),
        "bak_dir": str(bak_dir),
        "openclaw_dir": str(openclaw_dir),
        "destino": str(destino),
        "registros": registros,
    }
    manifesto_path = bak_dir / "manifesto.json"
    manifesto_path.write_text(json.dumps(manifesto, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    # 3. Aplica bloco no TOPO do AGENTS.md
    agents_path.parent.mkdir(parents=True, exist_ok=True)
    agents_path.write_text(agents_novo, encoding="utf-8")

    # 4. Copia arquivos do pacote e testes
    destino.mkdir(parents=True, exist_ok=True)
    for nome in ARQUIVOS_PACOTE:
        src = HERE / nome
        if src.is_file():
            shutil.copy2(src, destino / nome)

    if tests_src.is_dir():
        tests_dst.mkdir(parents=True, exist_ok=True)
        for arq in sorted(tests_src.iterdir()):
            if arq.is_file() and arq.suffix == ".py":
                shutil.copy2(arq, tests_dst / arq.name)

    # 5. Valida com unittest no destino; se falhar, executa rollback automatico
    if not pular_testes and tests_dst.is_dir():
        testes_ok, saida = _rodar_testes(destino)
        if not testes_ok:
            rb = rollback(bak_dir)
            return {
                "ok": False,
                "motivo": "testes_falharam_rollback_executado",
                "rollback": rb,
                "saida_testes": saida[-1500:],
            }

    return {
        "ok": True,
        "modo": "aplicado",
        "bak_dir": str(bak_dir),
        "manifesto": str(manifesto_path),
        "agents_sha256_depois": _sha256(agents_path),
        "plano": plano,
    }


def _achar_ultimo_backup(destino: Path) -> Path | None:
    bak_root = destino / "bak"
    if not bak_root.is_dir():
        return None
    candidatos = sorted(
        [p for p in bak_root.iterdir() if p.is_dir() and (p / "manifesto.json").is_file()],
        key=lambda p: p.name,
    )
    return candidatos[-1] if candidatos else None


def rollback(bak_dir: Path) -> dict[str, Any]:
    """Restaura exatamente o estado anterior registrado no manifesto.json."""
    manifesto_path = bak_dir / "manifesto.json"
    if not manifesto_path.is_file():
        return {"ok": False, "motivo": f"manifesto ausente em {bak_dir}"}

    manifesto = json.loads(manifesto_path.read_text(encoding="utf-8"))
    restaurados = 0
    removidos = 0
    erros: list[str] = []

    for reg in manifesto.get("registros") or []:
        origem = Path(reg["origem"])
        if reg.get("existia"):
            bak_file = bak_dir / reg["backup_rel"]
            if not bak_file.is_file():
                erros.append(f"backup ausente para {origem}")
                continue
            origem.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(bak_file, origem)
            if _sha256(origem) != reg.get("sha256_antes"):
                erros.append(f"sha256 divergente apos restaurar {origem}")
                continue
            restaurados += 1
        else:
            if origem.exists():
                origem.unlink()
                removidos += 1

    return {
        "ok": len(erros) == 0,
        "bak_dir": str(bak_dir),
        "restaurados": restaurados,
        "removidos": removidos,
        "erros": erros,
    }


def main(argv: list[str] | None = None) -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    oc_def, dst_def = _caminhos_padrao()
    parser = argparse.ArgumentParser(description="Instalador seguro da trava WhatsApp do Claw.")
    parser.add_argument("--dry-run", action="store_true", help="Mostra o plano sem alterar arquivos (padrao)")
    parser.add_argument("--aplicar", action="store_true", help="Faz backup e instala o pacote + bloco AGENTS.md")
    parser.add_argument("--rollback", nargs="?", const="AUTO", default=None, help="Reverte o ultimo backup (ou pasta informada)")
    parser.add_argument("--openclaw-dir", default=str(oc_def), help="Pasta ~/.openclaw")
    parser.add_argument("--destino", default=str(dst_def), help="Pasta de staging da trava")
    parser.add_argument("--pular-testes", action="store_true", help="Nao roda unittest ao final (apenas para diagnostico)")
    args = parser.parse_args(argv)

    openclaw_dir = Path(args.openclaw_dir)
    destino = Path(args.destino)

    if args.rollback is not None:
        alvo = _achar_ultimo_backup(destino) if args.rollback == "AUTO" else Path(args.rollback)
        if not alvo:
            print("ERRO: nenhum backup encontrado para rollback.")
            return 1
        res = rollback(alvo)
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0 if res.get("ok") else 1

    dry_run = not args.aplicar
    res = instalar(
        openclaw_dir=openclaw_dir,
        destino=destino,
        dry_run=dry_run,
        pular_testes=args.pular_testes,
    )
    print(json.dumps(res, ensure_ascii=False, indent=2))
    return 0 if res.get("ok") else 1


if __name__ == "__main__":
    raise SystemExit(main())
