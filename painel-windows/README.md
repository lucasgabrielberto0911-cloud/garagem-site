# Painel de controle Garagem (Windows WPF .NET 8)

Aplicativo nativo em tela cheia para o monitor do notebook da loja (`DESKTOP-4SL8TQC`), feito em **WPF (.NET 8, self-contained x64)** — sem navegador/Chromium, sem Electron/Tauri, sem chamadas de IA e sem substituir o `explorer.exe`.

## O que a tela mostra

- **Cabeçalho:** logo oficial da Garagem (com reflexo suave vermelho/branco que pausa ao minimizar/ocultar/economia de energia), título **Painel de controle Garagem**, relógio e data grandes e tabulares em `America/Sao_Paulo`, indicador de conexão (`MODO DEMO` / `AO VIVO` / `OFFLINE`), botão **Atualizar** (`F5`) e botão **Área de trabalho** (`Esc` ou `F11`).
- **Cards principais:**
  - **Carros anunciados no site** (`status = "disponivel"` e `historical = false`)
  - **Carros no estoque** com quebra **Próprios** vs **Consignados**
  - **Valor de venda do estoque** em `R$` (somente próprios disponíveis; consignados nunca entram no valor)
  - **Vendas no mês** (quantidade + soma de `salePrice`, mês em `America/Sao_Paulo`)
- **Cards operacionais:**
  - **Carros em preparação** (total + **Prontos** vs **Em preparo**)
  - **Atenção no estoque** (totais de **Reservados** e **Parados +30 dias**, sem placas nem lista individual)
  - **WhatsApp — esperando resposta** (visível como **EM BREVE**, com `—`, pronto para receber inteiro quando aprovado)
- **Anúncios por plataforma:** **Site** (ativo) e **Facebook / Marketplace**, **OLX** e **Instagram (`@suagaragem1`)** marcados como **EM BREVE**.
- **Rodapé + lançador discreto:** horário da última atualização em Brasília e atalhos configuráveis no canto direito (**Arquivos**, **Edge**, **WhatsApp**, **Telegram**). Só abre aplicativos já instalados; se algum não existir, mostra aviso discreto sem travar.
- **Modo offline elegante:** se `GET /api/painel-loja` falhar (rede, timeout, 401/503, token ausente ou JSON inválido), mantém os últimos números recebidos sem piscar nem apagar a tela, exibe a faixa offline no vermelho da Garagem com o horário da última atualização boa em Brasília e botão **Tentar novamente**, voltando suavemente ao estado **AO VIVO** quando a API responder.

## Como voltar ao Windows (e voltar ao painel)

- **Ir para o Windows:** clique em **Área de trabalho** ou pressione `Esc` ou `F11`. O painel é escondido sem fechar e sem mexer em Edge, Grok Bot, Tailscale ou OpenClaw.
- **Voltar ao painel:** clique no ícone da **Garagem** na bandeja do sistema (perto do relógio) ou abra o atalho **Painel Garagem** na Área de trabalho (instância única — apenas traz a tela de volta).
- **Encerrar de vez:** clique com o botão direito no ícone da bandeja → **Fechar painel** (ou `Ctrl+Shift+Q`).

## Como compilar e rodar o demo no Windows

Pré-requisito na máquina de build (Windows 10/11 x64): [.NET 8 SDK](https://dotnet.microsoft.com/download/dotnet/8.0).

```powershell
# 1) Rodar direto em modo demo (dados fictícios em demo\metricas-demo.json)
dotnet run --project .\src\PainelGaragem\PainelGaragem.csproj -- --demo

# Opcional: abrir em janela normal para avaliação rápida
dotnet run --project .\src\PainelGaragem\PainelGaragem.csproj -- --demo --janela

# Opcional: validar visual do modo offline com dados fictícios (somente teste/CI)
dotnet run --project .\src\PainelGaragem\PainelGaragem.csproj -- --offline-demo --janela

# Rodar testes unitários de serviços, fuso horário e fallback offline (Windows/.NET 8)
dotnet run --project .\tests\PainelGaragem.Tests\PainelGaragem.Tests.csproj -c Release

# 2) Gerar o executável único self-contained x64 (não exige .NET instalado no notebook da loja)
.\scripts\publicar-windows.ps1
```

O executável sai em `publish\win-x64\PainelGaragem.exe` acompanhado da pasta `demo\metricas-demo.json`. Sem arquivo de configuração local, ele abre sempre em **modo demo**.

## Como ligar o modo ao vivo (somente após aprovação e deploy da API)

1. No servidor/Vercel do `garagem-site`, configure a variável de ambiente:
   - `PAINEL_LOJA_TOKEN` — token aleatório exclusivo do painel (não usar senha do admin; nunca commitar no Git).
2. Na máquina Windows (fora do repositório), copie `config\painel.exemplo.json` para:
   - `%LOCALAPPDATA%\Garagem\PainelControle\painel.json` (por usuário) **ou**
   - `%ProgramData%\Garagem\PainelControle\painel.json` (por máquina)
3. Altere `"modo": "ao_vivo"`, confirme `"apiUrl": "https://www.suagaragem.net/api/painel-loja"` e informe `"apiToken"` (ou defina a variável de ambiente do Windows `PAINEL_LOJA_TOKEN`).
4. O intervalo de atualização padrão é **45 s** (limitado entre 30 s e 300 s). Nenhuma chamada a modelo de IA é feita.

## Atalhos e autostart (documentados, NÃO instalados)

Os scripts abaixo ficam prontos para uso **somente após o ok do Lucas**:

```powershell
# Criar apenas o atalho na Área de trabalho (sem autostart)
.\scripts\instalar-atalhos.ps1 -ExePath "C:\PainelGaragem\PainelGaragem.exe" -ModoDemo

# Ativar abertura automática no logon (pasta Inicializar do usuário — sem tocar no explorer.exe)
.\scripts\instalar-atalhos.ps1 -ExePath "C:\PainelGaragem\PainelGaragem.exe" -AtivarAutostart

# Remover os atalhos
.\scripts\remover-atalhos.ps1
```

## O que falta de aprovação (ok do Lucas)

1. **Aprovação visual no modo demo** (layout, cards, atalhos do lançador e volta para a Área de trabalho).
2. **Merge e deploy da rota `GET /api/painel-loja`** no `garagem-site` + criação da variável de ambiente `PAINEL_LOJA_TOKEN` na Vercel.
3. **Instalação no notebook `DESKTOP-4SL8TQC`** (cópia do `.exe` publicado, configuração local do `painel.json` fora do git e autorização para ativar o autostart na pasta Inicializar).
4. **Contagem de WhatsApp esperando resposta (fase futura):** depende de aprovação do Lucas e de um hook somente leitura no OpenClaw/plugin WhatsApp que entregue apenas o inteiro de conversas aguardando retorno (sem nomes, números, mensagens, scrape ou modelo de IA).
5. **Canais Facebook/Marketplace, OLX e Instagram:** mantidos como **EM BREVE** por não haver fonte oficial simples e segura (scrape/login automatizado proibidos).
