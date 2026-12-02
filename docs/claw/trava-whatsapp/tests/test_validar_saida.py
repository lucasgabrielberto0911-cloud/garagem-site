# -*- coding: utf-8 -*-
import unittest

import validar_saida as vs


ESTOQUE_EXEMPLO = [
    {
        "id": "veh_compass_2021",
        "title": "Jeep Compass Longitude 2021",
        "status": "disponivel",
        "price": 118900,
        "locationCity": "Colatina",
        "historical": False,
    },
    {
        "id": "veh_onix_vendido",
        "title": "Chevrolet Onix LT 2020",
        "status": "vendido",
        "price": 62900,
        "locationCity": "Serra",
        "historical": False,
    },
]


class TestValidarSaida(unittest.TestCase):
    def test_aprova_rascunho_valido_com_estoque_e_60x(self):
        texto = (
            "O Compass 2021 esta no estoque, 47 mil km, R$ 118.900. "
            "Financiamos em ate 60x. Veja em https://www.suagaragem.net/estoque/compass-2021"
        )
        res = vs.validar_rascunho(
            texto,
            estoque=ESTOQUE_EXEMPLO,
            vehicle_id="veh_compass_2021",
            veiculo_citado="Compass 2021",
            genero="neutro",
        )
        self.assertTrue(res.aprovado, res.erros)

    def test_bloqueia_valor_de_parcela_e_variacoes(self):
        casos = [
            "Fica em 48x de R$ 1.890.",
            "Parcelas de R$ 1.450 no financiamento.",
            "Sai por R$ 1.290/mes com entrada.",
            "Sai por R$ 1.290 por mes.",
            "Entrada de R$ 20.000 e o restante financiado.",
            "Fazemos sem entrada e aprovacao garantida.",
            "Posso fazer uma simulacao de parcelas para voce.",
        ]
        for texto in casos:
            with self.subTest(texto=texto):
                res = vs.validar_rascunho(texto, estoque=ESTOQUE_EXEMPLO)
                self.assertFalse(res.aprovado)
                self.assertTrue(any("parcela" in e or "financiamento" in e for e in res.erros), res.erros)

    def test_bloqueia_financiamento_diferente_de_em_ate_60x(self):
        for ruim in (
            "Financiamos em ate 48x.",
            "Financiamos em ate 72x.",
            "No cartao em ate 18x.",
            "Financiamento em 60x fixas.",
            "Financiamos em 36 meses.",
        ):
            with self.subTest(ruim=ruim):
                res = vs.validar_rascunho(ruim, estoque=ESTOQUE_EXEMPLO)
                self.assertFalse(res.aprovado)
                self.assertTrue(any("financiamento_invalido" in e for e in res.erros), res.erros)

        ok = vs.validar_rascunho("Financiamos em ate 60x. Quer mais detalhes?", estoque=ESTOQUE_EXEMPLO)
        self.assertTrue(ok.aprovado, ok.erros)

    def test_bloqueia_preco_de_carro_vendido_e_aprova_sem_preco(self):
        com_preco = "O Onix LT 2020 ja foi vendido, estava por R$ 62.900."
        r1 = vs.validar_rascunho(
            com_preco,
            estoque=ESTOQUE_EXEMPLO,
            vehicle_id="veh_onix_vendido",
            veiculo_citado="Onix LT 2020",
        )
        self.assertFalse(r1.aprovado)
        self.assertTrue(any("vendido" in e or "preco" in e for e in r1.erros), r1.erros)

        sem_preco = "Esse Onix 2020 ja foi vendido. Posso te mostrar opcoes parecidas no estoque."
        r2 = vs.validar_rascunho(
            sem_preco,
            estoque=ESTOQUE_EXEMPLO,
            vehicle_id="veh_onix_vendido",
            veiculo_citado="Onix LT 2020",
        )
        self.assertTrue(r2.aprovado, r2.erros)

    def test_bloqueia_cidade_do_veiculo_mas_permite_regiao_atendida(self):
        ruim1 = "O carro esta em Serra, podemos agendar."
        r1 = vs.validar_rascunho(ruim1, estoque=ESTOQUE_EXEMPLO)
        self.assertFalse(r1.aprovado)
        self.assertTrue(any("cidade_veiculo_proibida" in e for e in r1.erros), r1.erros)

        # Cidade do cadastro do Compass (Colatina) citada diretamente
        ruim2 = "O Compass 2021 vem de Colatina, R$ 118.900."
        r2 = vs.validar_rascunho(ruim2, estoque=ESTOQUE_EXEMPLO, vehicle_id="veh_compass_2021")
        self.assertFalse(r2.aprovado)
        self.assertTrue(any("cidade_veiculo_proibida" in e for e in r2.erros), r2.erros)

        # Regiao atendida institucional continua permitida
        bom = "Atendemos Linhares, Aracruz e Grande Vitoria. O Compass 2021 sai por R$ 118.900."
        r3 = vs.validar_rascunho(bom, estoque=ESTOQUE_EXEMPLO, vehicle_id="veh_compass_2021")
        self.assertTrue(r3.aprovado, r3.erros)

    def test_bloqueia_dado_pessoal_e_marcador_na_saida(self):
        r1 = vs.validar_rascunho("Anotado seu CPF 123.456.789-09 e placa ABC1D23.", estoque=ESTOQUE_EXEMPLO)
        self.assertFalse(r1.aprovado)
        self.assertTrue(any("dado_pessoal_na_saida" in e for e in r1.erros))
        # Nunca ecoa o dado original na mensagem de erro
        self.assertNotIn("123.456.789-09", " ".join(r1.erros))
        self.assertNotIn("ABC1D23", " ".join(r1.erros))

        r2 = vs.validar_rascunho("Recebi o [cpf removido], obrigado.", estoque=ESTOQUE_EXEMPLO)
        self.assertFalse(r2.aprovado)
        self.assertTrue(any("marcador_redacao_na_saida" in e for e in r2.erros))

    def test_bloqueia_link_fora_de_suagaragem_net(self):
        for link in (
            "Veja aqui https://www.olx.com.br/anuncio/123",
            "Confira em https://webmotors.com.br/carro",
            "Acesse https://suagaragem.net.evil.com/oferta",
            "Fale em wa.me/5527999990000",
        ):
            with self.subTest(link=link):
                res = vs.validar_rascunho(link, estoque=ESTOQUE_EXEMPLO)
                self.assertFalse(res.aprovado)
                self.assertTrue(any("link_fora_dominio" in e for e in res.erros), res.erros)

    def test_bloqueia_carro_ou_preco_fora_do_estoque_e_falha_fechada(self):
        # Preco nao bate com nenhum disponivel
        r1 = vs.validar_rascunho("O Compass 2021 esta por R$ 99.900.", estoque=ESTOQUE_EXEMPLO, vehicle_id="veh_compass_2021")
        self.assertFalse(r1.aprovado)
        self.assertTrue(any("preco_divergente" in e for e in r1.erros), r1.erros)

        # Carro inexistente no estoque fornecido
        r2 = vs.validar_rascunho("Temos o Civic 2022 disponivel!", estoque=ESTOQUE_EXEMPLO, veiculo_citado="Civic 2022")
        self.assertFalse(r2.aprovado)
        self.assertTrue(any("carro_fora_do_estoque" in e for e in r2.erros), r2.erros)

        # Falha fechada: texto vazio e estoque ausente com preco
        self.assertFalse(vs.validar_rascunho("").aprovado)
        r3 = vs.validar_rascunho("Esta por R$ 118.900.", estoque=None)
        self.assertFalse(r3.aprovado)
        self.assertTrue(any("estoque_ausente" in e for e in r3.erros), r3.erros)

    def test_bloqueia_dourado_marca_errada_e_termos_conferir_texto(self):
        casos = [
            ("Fundo dourado com detalhe vermelho", "cor_proibida"),
            ("Bem-vindo a Sua Garagem!", "marca_errada"),
            ("Motor de 185 cv e cambio de 6 marchas", "cv_proibido"),
            ("Tem laudo cautelar aprovado e e consignado", "termo_proibido"),
            ("Esta ha 40 dias no site, fora do catalogo pago", "dado_interno"),
            ("Carro impecavel, todo original e revisado", "estado_nao_confirmado"),
            ("Tem bancos de couro e teto solar", "equipamento_nao_confirmado"),
            ("Oi meu amigo, tudo bem?", "genero_errado"),
        ]
        for texto, trecho_erro in casos:
            with self.subTest(texto=texto):
                res = vs.validar_rascunho(texto, estoque=ESTOQUE_EXEMPLO, genero="mulher")
                self.assertFalse(res.aprovado)
                self.assertTrue(any(trecho_erro in e for e in res.erros), res.erros)


if __name__ == "__main__":
    unittest.main()
