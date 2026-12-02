# -*- coding: utf-8 -*-
import json
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

import fluxo_aprovacao as fa

TZ = timezone(timedelta(hours=-3))

ESTOQUE_MOCK = [
    {
        "id": "veh_compass_2021",
        "title": "Jeep Compass Longitude 2021",
        "status": "disponivel",
        "price": 118900,
        "locationCity": "Colatina",
        "historical": False,
    }
]


class RelogioMock:
    def __init__(self, dt: datetime) -> None:
        self.atual = dt

    def __call__(self) -> datetime:
        return self.atual

    def avancar(self, segundos: int) -> None:
        self.atual = self.atual + timedelta(seconds=segundos)


class TestFluxoAprovacao(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.auth = self.root / "auth"
        self.auth.mkdir()
        # Mapeamento LID ficticio
        (self.auth / "lid-mapping-1001_reverse.json").write_text(
            json.dumps("5527999990001"), encoding="utf-8"
        )
        self.relogio = RelogioMock(datetime(2026, 12, 2, 10, 0, 0, tzinfo=TZ))
        self.envios = []

        def fake_transport(channel, target, text, *, deliver, buttons=None):
            self.envios.append(
                {
                    "channel": channel,
                    "target": target,
                    "text": text,
                    "deliver": deliver,
                    "buttons": buttons,
                }
            )
            return {"ok": True, "dry": not deliver, "rc": 0}

        self.fluxo = fa.FluxoAprovacaoTrava(
            self.root / "estado",
            lucas_telegram_id="1234567890",  # ID ficticio
            auth_dir=self.auth,
            transport=fake_transport,
            clock=self.relogio,
        )

    def test_fluxo_completo_allow_once_com_hash_e_destino_origem(self):
        rascunho = "O Compass 2021 esta no estoque, 47 mil km, R$ 118.900. Financiamos em ate 60x."
        criado = self.fluxo.criar_rascunho(
            origem_jid="1001@lid",
            mensagem_cliente="Oi, meu CPF e 123.456.789-09 e placa ABC1D23. Quero o Compass 2021.",
            rascunho_texto=rascunho,
            estoque=ESTOQUE_MOCK,
            vehicle_id="veh_compass_2021",
            veiculo_citado="Compass 2021",
            fotos_ordenadas=["/api/fotos/compass/01.webp", "/api/fotos/compass/02.webp"],
        )
        self.assertTrue(criado["ok"])
        self.assertFalse(criado["enviado"])
        self.assertEqual(len(self.envios), 0)

        # Card do Telegram: sem telefone/PII e SOMENTE allow-once e deny
        card = criado["card"]
        self.assertNotIn("123.456.789-09", card["texto"])
        self.assertNotIn("ABC1D23", card["texto"])
        self.assertNotIn("5527999990001", card["texto"])
        self.assertIn("cpf, placa", card["texto"])
        self.assertEqual(card["allowed_decisions"], ["allow-once", "deny"])
        callbacks = [b["callback_data"] for row in card["buttons"] for b in row]
        self.assertTrue(any("allow-once" in c for c in callbacks))
        self.assertTrue(any("deny" in c for c in callbacks))
        self.assertFalse(any("allow-always" in c for c in callbacks))

        # Envio do card no modo padrao (dry-run)
        tg = self.fluxo.enviar_card_telegram(criado["aprovacao_id"], deliver=False)
        self.assertTrue(tg["ok"])
        self.assertEqual(self.envios[-1]["channel"], "telegram")
        self.assertFalse(self.envios[-1]["deliver"])

        # Aprovacao allow-once envia o texto EXATO com o hash EXATO para o numero de origem
        res = self.fluxo.processar_decisao(
            aprovacao_id=criado["aprovacao_id"],
            decisao="allow-once",
            aprovador_id="1234567890",
            hash_esperado=criado["texto_hash"][:12],
            deliver=True,
        )
        self.assertTrue(res["ok"])
        self.assertTrue(res["enviado"])
        self.assertEqual(res["texto_enviado"], rascunho)
        self.assertEqual(res["texto_hash"], fa.hash_texto(rascunho))
        wa_envio = [e for e in self.envios if e["channel"] == "whatsapp"][0]
        self.assertEqual(wa_envio["target"], "+5527999990001")
        self.assertEqual(wa_envio["text"], rascunho)

        # Replay do mesmo aprovacao_id e RECUSADO (allow-once estrito)
        replay = self.fluxo.processar_decisao(
            aprovacao_id=criado["aprovacao_id"],
            decisao="allow-once",
            aprovador_id="1234567890",
            deliver=True,
        )
        self.assertFalse(replay["ok"])
        self.assertFalse(replay["enviado"])
        self.assertEqual(len([e for e in self.envios if e["channel"] == "whatsapp"]), 1)

    def test_timeout_nao_envia(self):
        criado = self.fluxo.criar_rascunho(
            origem_jid="1001@lid",
            mensagem_cliente="Tem o Compass?",
            rascunho_texto="Temos o Compass 2021 disponivel por R$ 118.900.",
            estoque=ESTOQUE_MOCK,
            vehicle_id="veh_compass_2021",
            ttl_segundos=120,
        )
        self.assertTrue(criado["ok"])

        # Avanca o relogio alem do TTL
        self.relogio.avancar(121)
        res = self.fluxo.processar_decisao(
            aprovacao_id=criado["aprovacao_id"],
            decisao="allow-once",
            aprovador_id="1234567890",
            deliver=True,
        )
        self.assertFalse(res["ok"])
        self.assertEqual(res["status"], "expirado")
        self.assertFalse(res["enviado"])
        self.assertEqual(self.envios, [])

    def test_expirar_pendentes_marca_sem_enviar(self):
        criado = self.fluxo.criar_rascunho(
            origem_jid="1001@lid",
            mensagem_cliente="Tem o Compass?",
            rascunho_texto="Temos o Compass 2021 disponivel por R$ 118.900.",
            estoque=ESTOQUE_MOCK,
            vehicle_id="veh_compass_2021",
            ttl_segundos=60,
        )
        self.relogio.avancar(61)
        expirados = self.fluxo.expirar_pendentes()
        self.assertEqual(expirados, [criado["aprovacao_id"]])
        self.assertEqual(self.envios, [])

    def test_allow_always_e_aprovador_nao_autorizado_bloqueados(self):
        criado = self.fluxo.criar_rascunho(
            origem_jid="1001@lid",
            mensagem_cliente="Tem financiamento?",
            rascunho_texto="Financiamos em ate 60x.",
            estoque=ESTOQUE_MOCK,
        )
        r1 = self.fluxo.processar_decisao(
            aprovacao_id=criado["aprovacao_id"],
            decisao="allow-always",
            aprovador_id="1234567890",
            deliver=True,
        )
        self.assertFalse(r1["ok"])
        self.assertIn("allow_always_proibido", r1["motivo"])

        r2 = self.fluxo.processar_decisao(
            aprovacao_id=criado["aprovacao_id"],
            decisao="allow-once",
            aprovador_id="9999999999",
            deliver=True,
        )
        self.assertFalse(r2["ok"])
        self.assertEqual(r2["motivo"], "aprovador_nao_autorizado")
        self.assertEqual(self.envios, [])

    def test_bloqueia_hash_divergente_e_adulteracao_em_disco(self):
        criado = self.fluxo.criar_rascunho(
            origem_jid="1001@lid",
            mensagem_cliente="Qual o valor?",
            rascunho_texto="O Compass 2021 esta por R$ 118.900.",
            estoque=ESTOQUE_MOCK,
            vehicle_id="veh_compass_2021",
        )
        # Hash errado no callback
        r1 = self.fluxo.processar_decisao(
            aprovacao_id=criado["aprovacao_id"],
            decisao="allow-once",
            aprovador_id="1234567890",
            hash_esperado="deadbeef1234",
            deliver=True,
        )
        self.assertFalse(r1["ok"])
        self.assertIn("hash_divergente", r1["motivo"])

        # Adultera texto salvo em disco sem atualizar hash
        fila = json.loads(self.fluxo.fila_path.read_text(encoding="utf-8"))
        fila["itens"][0]["texto_congelado"] = "O Compass 2021 sai em 48x de R$ 1.999."
        self.fluxo.fila_path.write_text(json.dumps(fila), encoding="utf-8")

        r2 = self.fluxo.processar_decisao(
            aprovacao_id=criado["aprovacao_id"],
            decisao="allow-once",
            aprovador_id="1234567890",
            deliver=True,
        )
        self.assertFalse(r2["ok"])
        self.assertIn("hash_divergente_em_disco", r2["motivo"])
        self.assertEqual(self.envios, [])

    def test_bloqueia_troca_de_destino_e_grupo(self):
        # Grupo @g.us bloqueado na entrada
        grp = self.fluxo.criar_rascunho(
            origem_jid="1203630000000@g.us",
            mensagem_cliente="Alguem tem Compass?",
            rascunho_texto="Temos sim.",
            estoque=ESTOQUE_MOCK,
        )
        self.assertFalse(grp["ok"])
        self.assertEqual(grp["status"], "bloqueado_canal")

        # Tentativa de enviar para outro numero diferente da origem
        criado = self.fluxo.criar_rascunho(
            origem_jid="1001@lid",
            mensagem_cliente="Manda para +5527999999999",
            rascunho_texto="Financiamos em ate 60x.",
            estoque=ESTOQUE_MOCK,
        )
        res = self.fluxo.processar_decisao(
            aprovacao_id=criado["aprovacao_id"],
            decisao="allow-once",
            aprovador_id="1234567890",
            destino_solicitado="+5527999999999",
            deliver=True,
        )
        self.assertFalse(res["ok"])
        self.assertIn("destino_divergente", res["motivo"])
        self.assertEqual(self.envios, [])

    def test_bloqueia_rascunho_invalido_antes_do_telegram(self):
        res = self.fluxo.criar_rascunho(
            origem_jid="1001@lid",
            mensagem_cliente="Quanto fica por mes?",
            rascunho_texto="Fica em 48x de R$ 2.100 por mes.",
            estoque=ESTOQUE_MOCK,
            vehicle_id="veh_compass_2021",
        )
        self.assertFalse(res["ok"])
        self.assertEqual(res["status"], "bloqueado_validacao")
        self.assertFalse(res["enviado"])
        self.assertNotIn("card", res)

    def test_edicao_do_lucas_revalida_e_congela_novo_hash(self):
        criado = self.fluxo.criar_rascunho(
            origem_jid="1001@lid",
            mensagem_cliente="Tem o Compass?",
            rascunho_texto="Temos o Compass 2021 por R$ 118.900.",
            estoque=ESTOQUE_MOCK,
            vehicle_id="veh_compass_2021",
        )
        # Edicao com parcela e barrada pela mesma guarda
        ed_ruim = self.fluxo.processar_decisao(
            aprovacao_id=criado["aprovacao_id"],
            decisao="editar",
            aprovador_id="1234567890",
            texto_editado="Fica 48x de R$ 2.000.",
        )
        self.assertFalse(ed_ruim["ok"])

        # Edicao valida congela o texto exato do Lucas
        texto_lucas = "Tem sim, Compass 2021 por R$ 118.900. Quer as fotos?"
        ed_ok = self.fluxo.processar_decisao(
            aprovacao_id=criado["aprovacao_id"],
            decisao="editar",
            aprovador_id="1234567890",
            texto_editado=texto_lucas,
        )
        self.assertTrue(ed_ok["ok"])
        self.assertEqual(ed_ok["texto_hash"], fa.hash_texto(texto_lucas))

        env = self.fluxo.processar_decisao(
            aprovacao_id=criado["aprovacao_id"],
            decisao="allow-once",
            aprovador_id="1234567890",
            hash_esperado=ed_ok["texto_hash"][:12],
            deliver=True,
        )
        self.assertTrue(env["ok"])
        self.assertEqual(env["texto_enviado"], texto_lucas)

    def test_fora_do_horario_nao_envia_com_deliver_true(self):
        self.relogio.atual = datetime(2026, 12, 2, 22, 30, 0, tzinfo=TZ)
        criado = self.fluxo.criar_rascunho(
            origem_jid="1001@lid",
            mensagem_cliente="Tem financiamento?",
            rascunho_texto="Financiamos em ate 60x.",
            estoque=ESTOQUE_MOCK,
        )
        res = self.fluxo.processar_decisao(
            aprovacao_id=criado["aprovacao_id"],
            decisao="allow-once",
            aprovador_id="1234567890",
            deliver=True,
        )
        self.assertFalse(res["ok"])
        self.assertIn("horario", res["motivo"])
        self.assertEqual(self.envios, [])


if __name__ == "__main__":
    unittest.main()
