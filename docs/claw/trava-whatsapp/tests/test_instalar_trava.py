# -*- coding: utf-8 -*-
import json
import tempfile
import unittest
from pathlib import Path

import instalar_trava as it


class TestInstalarTrava(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.oc = self.root / ".openclaw"
        self.ws = self.oc / "workspace"
        self.ws.mkdir(parents=True)
        self.dst = self.root / "oc-setup" / "trava-whatsapp"

        # Arquivos simulados do notebook (openclaw.json e .env devem ficar intocados)
        self.agents_orig = "# AGENTS antigo\n\nRegra anterior do workspace.\n"
        (self.ws / "AGENTS.md").write_text(self.agents_orig, encoding="utf-8")
        self.oc_json_orig = '{"channels":{"whatsapp":{"dmPolicy":"disabled"}}}\n'
        (self.oc / "openclaw.json").write_text(self.oc_json_orig, encoding="utf-8")
        self.env_orig = "TOKEN_FICTICIO=nao-tocar\n"
        (self.oc / ".env").write_text(self.env_orig, encoding="utf-8")

    def test_dry_run_nao_altera_nada(self):
        res = it.instalar(openclaw_dir=self.oc, destino=self.dst, dry_run=True)
        self.assertTrue(res["ok"])
        self.assertEqual(res["modo"], "dry-run")
        self.assertEqual((self.ws / "AGENTS.md").read_text(encoding="utf-8"), self.agents_orig)
        self.assertFalse(self.dst.exists())

    def test_aplicar_faz_backup_insere_no_topo_e_rollback_restaura(self):
        res = it.instalar(
            openclaw_dir=self.oc,
            destino=self.dst,
            dry_run=False,
            pular_testes=True,
        )
        self.assertTrue(res["ok"], res)
        self.assertEqual(res["modo"], "aplicado")

        # Bloco foi inserido no TOPO do AGENTS.md e preservou o conteudo anterior
        agents_depois = (self.ws / "AGENTS.md").read_text(encoding="utf-8")
        self.assertTrue(agents_depois.startswith(it.MARCADOR_INI))
        self.assertIn("Regra anterior do workspace.", agents_depois)
        self.assertLess(
            agents_depois.index("em até 60x"),
            agents_depois.index("Regra anterior do workspace."),
        )

        # openclaw.json e .env NUNCA sao tocados
        self.assertEqual((self.oc / "openclaw.json").read_text(encoding="utf-8"), self.oc_json_orig)
        self.assertEqual((self.oc / ".env").read_text(encoding="utf-8"), self.env_orig)

        # Manifesto de backup existe
        bak_dir = Path(res["bak_dir"])
        self.assertTrue((bak_dir / "manifesto.json").is_file())
        manifesto = json.loads((bak_dir / "manifesto.json").read_text(encoding="utf-8"))
        self.assertTrue(manifesto["registros"])

        # Idempotencia: rodar de novo nao duplica o bloco no AGENTS.md
        res2 = it.instalar(
            openclaw_dir=self.oc,
            destino=self.dst,
            dry_run=False,
            pular_testes=True,
        )
        self.assertTrue(res2["ok"])
        agents_dup = (self.ws / "AGENTS.md").read_text(encoding="utf-8")
        self.assertEqual(agents_dup.count(it.MARCADOR_INI), 1)
        self.assertEqual(agents_dup.count(it.MARCADOR_FIM), 1)

        # Rollback do primeiro backup restaura AGENTS.md exatamente ao estado original
        rb = it.rollback(bak_dir)
        self.assertTrue(rb["ok"], rb)
        self.assertEqual((self.ws / "AGENTS.md").read_text(encoding="utf-8"), self.agents_orig)
        self.assertFalse((self.dst / "redigir_entrada.py").exists())


if __name__ == "__main__":
    unittest.main()
