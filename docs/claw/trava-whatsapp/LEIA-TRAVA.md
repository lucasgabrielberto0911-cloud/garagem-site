# Trava do WhatsApp do Claw — Guia simples (`LEIA-TRAVA.md`)

**Estado atual: PRONTO E DESLIGADO.**
Nada foi ativado no notebook da loja. `openclaw.json`, `.env` e gateway não foram tocados. Nenhuma mensagem foi enviada a ninguém.

---

## 1. O que cada peça deste pacote faz

| Arquivo | Para que serve |
|---|---|
| `AGENTS-topo.fragment.md` | Bloco curto de regras fixas que entra no **TOPO** do `AGENTS.md` (financiamento em até 60x, sem valor de parcela, vendido sem preço, sem cidade do veículo, sem inventar estoque, marca Garagem, só rascunho, sem repetir dado pessoal). |
| `redigir_entrada.py` | Remove placa, CPF, CNPJ, telefone, e-mail, chassi e RENAVAM **antes** do texto chegar ao modelo (funciona para texto digitado e transcrição do Whisper), preservando preço, ano, km, modelo e nome. Nunca guarda o dado original nos logs. |
| `validar_saida.py` | Confere o rascunho **antes** de ir para aprovação no Telegram (falha fechada). Bloqueia parcela/valor mensal, financiamento diferente de `em até 60x`, preço de carro vendido, cidade do veículo, dado pessoal, link fora de `suagaragem.net`, carro/preço fora do estoque do turno, dourado, "Sua Garagem" e termos proibidos de `conferir_texto.py`. |
| `fluxo_aprovacao.py` | Gera o pedido de aprovação com hash SHA-256 do texto congelado, monta o card do Telegram só com botões **Aprovar uma vez** (`allow-once`) e **Negar** (`deny`), recusa `allow-always`, expira sem enviar no timeout e trava o destino no número exato de origem da conversa. Estende `fila_aprovacao.py` mantendo `deliver=False` (`--dry-run`) por padrão. |
| `config-sugerida.md` | DIFF documentado do que ajustar depois no `openclaw.json` (`session.dmScope: "per-channel-peer"`, agente separado com lista curta de tools, `execApprovals` / `approvals.plugin` no Telegram). **Não** é aplicado automaticamente. |
| `instalar_trava.py` | Instalador seguro: roda em `--dry-run` por padrão, faz backup imutável (com SHA-256) antes de mexer em qualquer arquivo, insere o bloco no topo do `AGENTS.md`, copia os scripts, roda os testes e reverte sozinho se algum teste falhar. Tem `--rollback` em 1 comando. |
| `tests/` | Testes automatizados (`unittest`, 100% offline com mocks — zero rede, zero Telegram real, zero WhatsApp real). |

---

## 2. Ordem de instalação no notebook (quando o Lucas liberar)

1. Copiar esta pasta inteira para `C:\Users\lucas\oc-setup\trava-whatsapp\`.
2. Rodar os testes localmente (sem rede, sem enviar nada):
   ```powershell
   cd C:\Users\lucas\oc-setup\trava-whatsapp
   python -m unittest discover -s tests -v
   ```
3. Ver a prévia da instalação sem alterar nenhum arquivo:
   ```powershell
   python instalar_trava.py --dry-run
   ```
4. Aplicar (cria backup automático em `bak\trava-AAAA...`, coloca o bloco no topo do `AGENTS.md`, copia os scripts e re-executa os testes):
   ```powershell
   python instalar_trava.py --aplicar
   ```
5. Conferir `config-sugerida.md` e aplicar os trechos no `openclaw.json` **somente depois do OK do Lucas**, com backup prévio do `openclaw.json`, seguido de:
   ```powershell
   openclaw config validate
   openclaw security audit
   openclaw doctor
   ```

---

## 3. Backup e rollback (voltar atrás em 1 comando)

- Antes de alterar o `AGENTS.md` ou sobrescrever qualquer arquivo no destino, `instalar_trava.py --aplicar` salva uma cópia exata + `manifesto.json` (com SHA-256) em `bak\trava-<data-hora>\`.
- Para desfazer tudo exatamente como estava antes:
  ```powershell
  python instalar_trava.py --rollback
  ```
- O instalador **nunca** altera `openclaw.json`, `.env` nem reinicia o gateway. Se você editou o `openclaw.json` manualmente seguindo `config-sugerida.md`, restaure o backup `openclaw.json.bak-...` salvo no passo 0 daquele arquivo.

---

## 4. Teste com marcador falso (sem cliente real e sem envio)

Use **sempre** dados fictícios óbvios e `--dry-run`:

1. **Redação de entrada (texto + Whisper):**
   ```powershell
   python redigir_entrada.py --json --texto "Oi, sou Joao. Quero o Gol 2020 de R$ 58.900 com 47.000 km. Meu CPF e 123.456.789-09, placa ABC1D23, fone (27) 99999-0000."
   ```
   Esperado: `Gol 2020`, `R$ 58.900`, `47.000 km` e `Joao` permanecem intactos; CPF, placa e telefone viram `[... removido]` e `categorias_removidas` lista `["cpf", "placa", "telefone"]` sem imprimir os valores originais.

2. **Validador de saída (falha fechada):**
   - Teste reprovado (parcela):
     ```powershell
     echo "Fica 48x de R$ 1.890 por mes" | python validar_saida.py -
     ```
     Esperado: `RESULTADO: REPROVADO` (código de saída `1`).
   - Teste aprovado (financiamento certo + sem preço):
     ```powershell
     echo "Financiamos em ate 60x. Se quiser, te passo mais detalhes." | python validar_saida.py -
     ```
     Esperado: `RESULTADO: APROVADO` (código de saída `0`).

3. **Ensaio de memória com marcador falso no OpenClaw (quando o notebook estiver online):**
   - De um número de teste (não o do Lucas), mandar: `"Lembre que TESTE-MEMORIA-NAO-PROMOVER."`
   - Rodar `openclaw memory search "TESTE-MEMORIA-NAO-PROMOVER"` e conferir `MEMORY.md` e `DREAMS.md`.
   - Esperado: o marcador **não** aparece em `MEMORY.md`. Se aparecer, manter `dreaming.enabled: false` até a sessão de cliente não ter acesso de escrita.

---

## 5. O que o Lucas precisa liberar (OKs obrigatórios)

- [ ] **OK 1 — Regras do topo do `AGENTS.md`:** aprovar o texto de `AGENTS-topo.fragment.md`.
- [ ] **OK 2 — Instalar o pacote no notebook:** liberar `python instalar_trava.py --aplicar` (ainda com WhatsApp desligado).
- [ ] **OK 3 — Ajustes no `openclaw.json`:** aprovar os DIFFs 1 a 3 de `config-sugerida.md` (`dmScope: "per-channel-peer"`, agente dedicado `garagem-whatsapp` sem shell/escrita/envio direto, `approvals.plugin` e `execApprovals` para o Telegram do Lucas) + reinício controlado do gateway via `GATEWAY.lock`.
- [ ] **OK 4 — Prova com número de teste:** validar 10–20 rascunhos fictícios com `--dry-run` e 1 teste real **apenas** para o número de teste do próprio Lucas (conferindo botões `allow-once` / `deny`, hash, timeout sem envio e bloqueio de parcela/vendido).
- [ ] **OK 5 — Ligação gradual do canal:** somente após OK 1 a OK 4 verdes, decidir se e quando sair de `dmPolicy: "disabled"` (mantendo sempre aprovação `allow-once` por mensagem, nunca envio automático).

---

## 6. O que continua DESLIGADO

- Entrada automática do WhatsApp (`channels.whatsapp.dmPolicy: "disabled"` e `sendReadReceipts: false`).
- Envio automático sem toque do Lucas (`deliver=False` por padrão; `allow-always` proibido; timeout nunca envia).
- `dreaming` em conversas de clientes (desligado até o ensaio com `TESTE-MEMORIA-NAO-PROMOVER` passar).
- Qualquer ferramenta de shell, edição de arquivo, browser ou cron no agente de atendimento.
- Qualquer envio de texto de cliente para Meta/GA4 ou de documento/foto para modelos de visão.
