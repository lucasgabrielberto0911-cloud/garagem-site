# Configuração sugerida para `openclaw.json` (SOMENTE REFERÊNCIA / DIFF)

> **ESTADO: NÃO APLICADO.**
> Nenhum arquivo `openclaw.json`, `.env` ou serviço do gateway foi lido ou alterado.
> Aplique estes trechos **somente depois** da aprovação expressa do Lucas, fazendo backup datado de `C:\Users\lucas\.openclaw\openclaw.json` e rodando `openclaw config validate` + `openclaw security audit`.

## 0. Conferência obrigatória ANTES de editar no notebook

```powershell
# 1. Backup datado do openclaw.json (sem imprimir segredos)
Copy-Item "$env:USERPROFILE\.openclaw\openclaw.json" "$env:USERPROFILE\oc-setup\trava-whatsapp\bak\openclaw.json.bak-$(Get-Date -Format yyyyMMdd-HHmmss)"

# 2. Auditoria de referência (somente leitura)
openclaw security audit
openclaw memory status
openclaw doctor
```

---

## 1. DIFF — Isolamento de sessão e memória (P0)

Evita mistura de histórico entre clientes (o padrão `session.dmScope: "main"` junta todas as DMs) e impede que conversas de clientes vazem para outros atendimentos ou para embeddings externos.

```diff
 {
+  "session": {
+    "dmScope": "per-channel-peer"
+  },
+  "memory": {
+    "search": {
+      "provider": "none",
+      "sources": ["memory"],
+      "rememberAcrossConversations": false
+    }
+  },
+  "plugins": {
+    "entries": {
+      "memory-core": {
+        "config": {
+          "dreaming": {
+            "enabled": false
+          }
+        }
+      }
+    }
+  }
 }
```

Notas:
- `session.dmScope: "per-channel-peer"` isola cada remetente por canal (recomendado em `openclaw security audit` e na doc de sessões do OpenClaw). Se houver múltiplas contas WhatsApp no futuro, subir para `"per-account-channel-peer"`.
- `memory.search.rememberAcrossConversations: false` e `sources: ["memory"]` (sem `"sessions"`) impedem busca cruzada entre transcripts de clientes diferentes.
- `memory.search.provider: "none"` evita enviar texto de diário para API externa de embeddings até o corpus ser auditado.
- `dreaming.enabled: false` permanece desligado até o ensaio com marcador falso (`TESTE-MEMORIA-NAO-PROMOVER`) comprovar que DM de cliente não promove para `MEMORY.md`.

---

## 2. DIFF — Agente dedicado `garagem-whatsapp` com lista curta de tools (P0)

Separa o agente que atende clientes do agente pessoal do Lucas (`main`). Sem shell (`exec`), sem escrita de disco (`write`, `edit`, `apply_patch`), sem browser, sem cron e sem `message` direto ao cliente.

```diff
 {
   "agents": {
     "entries": {
+      "garagem-whatsapp": {
+        "tools": {
+          "profile": "minimal",
+          "deny": [
+            "group:runtime",
+            "group:fs",
+            "group:ui",
+            "group:automation",
+            "group:nodes",
+            "group:web",
+            "group:media",
+            "message",
+            "sessions_send",
+            "sessions_spawn"
+          ],
+          "sessions": {
+            "visibility": "self"
+          }
+        },
+        "session": {
+          "dmScope": "per-channel-peer"
+        },
+        "memory": {
+          "search": {
+            "rememberAcrossConversations": false
+          }
+        }
+      }
     }
   },
+  "tools": {
+    "agentToAgent": {
+      "allow": []
+    }
+  }
 }
```

Notas:
- Em OpenClaw, `deny` sempre vence `allow` (e `write` e `apply_patch` são IDs separados — por isso negamos `group:fs` inteiro).
- O agente `garagem-whatsapp` **não** pode combinar `allow` e `alsoAllow` no mesmo escopo (o validador rejeita). Por isso usamos `profile: "minimal"` + `deny` explícito (e quando o plugin de rascunho/estoque for registrado, adicionar apenas as ferramentas concretas de leitura de estoque + `rascunho_cliente` em `alsoAllow`).
- `tools.agentToAgent.allow: []` e `visibility: "self"` fecham o achado `security.trust_model.cross_agent_session_access_default` do `openclaw security audit`.

---

## 3. DIFF — Aprovações `allow-once` no Telegram do Lucas (P0)

Encaminha aprovações de plugin e execução exclusivamente para a DM do Lucas no Telegram, com botões inline habilitados e sem opção `allow-always`.

Substitua `<ID_NUMERICO_DO_LUCAS>` pelo ID numérico real do Lucas no Telegram **apenas no notebook local** (nunca commitar no Git).

```diff
 {
+  "commands": {
+    "ownerAllowFrom": ["<ID_NUMERICO_DO_LUCAS>"]
+  },
+  "approvals": {
+    "plugin": {
+      "enabled": true,
+      "mode": "targets",
+      "targets": [
+        {
+          "channel": "telegram",
+          "to": "<ID_NUMERICO_DO_LUCAS>"
+        }
+      ]
+    }
+  },
   "channels": {
     "telegram": {
+      "capabilities": {
+        "inlineButtons": "dm"
+      },
+      "execApprovals": {
+        "enabled": true,
+        "approvers": ["<ID_NUMERICO_DO_LUCAS>"],
+        "target": "dm"
+      }
     }
   }
 }
```

Notas da documentação oficial atual do OpenClaw:
- No hook `before_tool_call`, configurar `requireApproval` com `allowedDecisions: ["allow-once", "deny"]` (omitir `"allow-always"`) e `timeoutMs: 600000` (10 min).
- O campo legado `timeoutBehavior` foi **depreciado e ignorado** no runtime atual: aprovações sem resposta **falham fechadas (deny)** por padrão no timeout. Não incluir `timeoutBehavior` no config novo.
- Como rede de segurança dupla, `message_sending` cancela (`{ cancel: true }`) qualquer saída para WhatsApp de cliente que não carregue a aprovação `allow-once` com hash válido daquela mensagem.

---

## 4. DIFF — Canal WhatsApp continua DESLIGADO até o OK final do Lucas

Não alterar `dmPolicy` para `"open"` nem `"pairing"` nesta etapa. Manter a postura somente-escuta/desligado já validada no notebook:

```diff
 {
   "channels": {
     "whatsapp": {
       "dmPolicy": "disabled",
       "sendReadReceipts": false,
+      "groupPolicy": "allowlist"
     }
   }
 }
```

---

## 5. Validação obrigatória DEPOIS de aplicar no notebook

```powershell
openclaw config validate
openclaw security audit
openclaw doctor
```

Se `openclaw config validate` falhar: **restaurar imediatamente o backup** de `openclaw.json` e **não** reiniciar o gateway.
Se passar e o Lucas autorizar o reinício: usar **somente** `python C:\Users\lucas\oc-setup\s35\force_restart_gateway.py` (respeitando `GATEWAY.lock`).
