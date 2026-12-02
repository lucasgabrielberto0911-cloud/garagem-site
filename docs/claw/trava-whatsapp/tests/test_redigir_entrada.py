# -*- coding: utf-8 -*-
import json
import unittest

import redigir_entrada as re_in


class TestRedigirEntrada(unittest.TestCase):
    def test_redige_todos_os_dados_pessoais_ficticios(self):
        texto = (
            "Oi, sou Joao. Placa ABC1D23 e outra KXZ-4821. "
            "Meu CPF e 123.456.789-09, CNPJ 12.345.678/0001-90, "
            "telefone (27) 99999-0000, email teste.ficticio@exemplo.com, "
            "chassi 9BWZZZ377VT004251 e renavam 00123456789."
        )
        res = re_in.redigir_texto(texto)
        self.assertTrue(res.alterado)
        for sensivel in (
            "ABC1D23",
            "KXZ-4821",
            "123.456.789-09",
            "12.345.678/0001-90",
            "99999-0000",
            "teste.ficticio@exemplo.com",
            "9BWZZZ377VT004251",
            "00123456789",
        ):
            self.assertNotIn(sensivel, res.texto)
        self.assertEqual(
            res.categorias_removidas,
            ["chassi", "cnpj", "cpf", "email", "placa", "renavam", "telefone"],
        )
        # Nome do cliente preservado conforme especificacao
        self.assertIn("Joao", res.texto)

    def test_preserva_preco_ano_km_modelo_e_instagram(self):
        texto = (
            "Oi, sou Maria. Quero saber do Gol 2020, HB20 2022, SUV 2023, "
            "BMW 320i 2021 e Compass 2021/2022 com 47.000 km por R$ 118.900,00 "
            "ou o Onix de 64.900 e 120000 km que vi no @suagaragem1."
        )
        res = re_in.redigir_texto(texto)
        self.assertFalse(res.alterado)
        self.assertEqual(res.categorias_removidas, [])
        self.assertEqual(res.texto, texto)

    def test_preserva_modelos_curtos_com_ano_mas_redige_com_rotulo_placa(self):
        livre = "Tenho um Fox 2018 e um Uno 2015, quero trocar por um Fit 2019 ou Kia 2021."
        r1 = re_in.redigir_texto(livre)
        self.assertFalse(r1.alterado)
        self.assertEqual(r1.texto, livre)

        com_rotulo = "A placa do carro e GOL 2020 e o renavam: 12345678901."
        r2 = re_in.redigir_texto(com_rotulo)
        self.assertTrue(r2.alterado)
        self.assertIn("[placa removida]", r2.texto)
        self.assertIn("[renavam removido]", r2.texto)
        self.assertNotIn("GOL 2020", r2.texto)
        self.assertNotIn("12345678901", r2.texto)

    def test_redige_cpf_e_cnpj_sem_mascara_validos(self):
        # CPF e CNPJ ficticios com digitos verificadores matematicamente validos
        texto = "Documentos ficticios: 52998224725 e 11222333000181 para o HB20 2022."
        res = re_in.redigir_texto(texto)
        self.assertNotIn("52998224725", res.texto)
        self.assertNotIn("11222333000181", res.texto)
        self.assertIn("HB20 2022", res.texto)
        self.assertEqual(res.categorias_removidas, ["cnpj", "cpf"])

    def test_redige_telefone_local_e_com_55(self):
        texto = "Me liga no +55 27 99888-7766 ou 98888-1122 sobre o Creta 2021."
        res = re_in.redigir_texto(texto)
        self.assertNotIn("99888-7766", res.texto)
        self.assertNotIn("98888-1122", res.texto)
        self.assertIn("Creta 2021", res.texto)
        self.assertEqual(res.categorias_removidas, ["telefone"])

    def test_transcricao_whisper_json_e_ditado_espacado(self):
        payload = {
            "ok": True,
            "text": (
                "Fala Lucas, quero ver o Compass 2021 de R$ 118.900. "
                "Meu cpf e 123 456 789 09, a placa A B C 1 D 2 3 "
                "e o telefone 27 9 9999 0000."
            ),
        }
        res = re_in.redigir_transcricao_whisper(payload)
        self.assertTrue(res["ok"])
        self.assertTrue(res["alterado"])
        self.assertIn("Compass 2021", res["text"])
        self.assertIn("R$ 118.900", res["text"])
        self.assertNotIn("123 456 789 09", res["text"])
        self.assertNotIn("A B C 1 D 2 3", res["text"])
        self.assertNotIn("9999 0000", res["text"])
        self.assertEqual(res["categorias_removidas"], ["cpf", "placa", "telefone"])

    def test_transcricao_whisper_payload_invalido_falha_fechada(self):
        res = re_in.redigir_transcricao_whisper({"ok": True})
        self.assertFalse(res["ok"])
        self.assertEqual(res["text"], "")

    def test_nao_vaza_valor_original_em_to_dict(self):
        res = re_in.redigir_texto("CPF 123.456.789-09 placa ABC1D23")
        dump = json.dumps(res.to_dict(), ensure_ascii=False)
        self.assertNotIn("123.456.789-09", dump)
        self.assertNotIn("ABC1D23", dump)


if __name__ == "__main__":
    unittest.main()
