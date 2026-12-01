using System;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using PainelGaragem.Models;
using PainelGaragem.Services;

namespace PainelGaragem.Tests;

internal static class Program
{
    private const string ValidPayloadJson1 = """
        {
          "versao": 1,
          "modo": "ao_vivo",
          "fusoHorario": "America/Sao_Paulo",
          "atualizadoEm": "2026-11-30T18:30:00-03:00",
          "anunciadosNoSite": 28,
          "estoque": { "total": 28, "proprios": 23, "consignados": 5 },
          "emPreparacao": { "total": 6, "emPreparo": 3, "prontos": 2, "postados": 1 },
          "valorVendaEstoque": 1845000.00,
          "vendasNoMes": { "mesReferencia": "2026-11", "quantidade": 9, "valorTotal": 612000.00 },
          "vendasPorMes": [
            { "mes": "2026-06", "quantidade": 6 },
            { "mes": "2026-11", "quantidade": 9 }
          ],
          "ultimosAnunciados": [],
          "reservados": 2,
          "paradosMais30Dias": 4,
          "whatsapp": { "aguardandoResposta": null, "status": "em_breve" },
          "anuncios": {
            "site": { "quantidade": 28, "status": "ativo" },
            "facebook": { "quantidade": null, "status": "em_breve" },
            "olx": { "quantidade": null, "status": "em_breve" },
            "instagram": { "quantidade": null, "status": "em_breve" }
          }
        }
        """;

    private const string ValidPayloadJson2 = """
        {
          "versao": 1,
          "modo": "ao_vivo",
          "fusoHorario": "America/Sao_Paulo",
          "atualizadoEm": "2026-11-30T19:00:00-03:00",
          "anunciadosNoSite": 31,
          "estoque": { "total": 31, "proprios": 25, "consignados": 6 },
          "emPreparacao": { "total": 4, "emPreparo": 2, "prontos": 1, "postados": 1 },
          "valorVendaEstoque": 2010000.00,
          "vendasNoMes": { "mesReferencia": "2026-11", "quantidade": 10, "valorTotal": 698000.00 },
          "vendasPorMes": [
            { "mes": "2026-06", "quantidade": 6 },
            { "mes": "2026-11", "quantidade": 10 }
          ],
          "ultimosAnunciados": [],
          "reservados": 1,
          "paradosMais30Dias": 3,
          "whatsapp": { "aguardandoResposta": null, "status": "em_breve" },
          "anuncios": {
            "site": { "quantidade": 31, "status": "ativo" },
            "facebook": { "quantidade": null, "status": "em_breve" },
            "olx": { "quantidade": null, "status": "em_breve" },
            "instagram": { "quantidade": null, "status": "em_breve" }
          }
        }
        """;

    private sealed class SequenceHttpHandler : HttpMessageHandler
    {
        private readonly Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> _responder;

        public SequenceHttpHandler(Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> responder)
        {
            _responder = responder;
        }

        public int CallCount { get; private set; }

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            CallCount++;
            return _responder(request, cancellationToken);
        }
    }

    private static async Task<int> Main()
    {
        var tests = new (string Name, Func<Task> Run)[]
        {
            ("LiveFetch_OfflineFallbacks_And_Recovery", TestLiveFetchOfflineFallbacksAndRecoveryAsync),
            ("MissingToken_And_NonHttpsUrl_Fallback", TestMissingTokenAndInvalidUrlAsync),
            ("Demo_And_OfflineDemo_Config_And_Fetch", TestDemoAndOfflineDemoAsync),
            ("TimeService_AmericaSaoPaulo_Formatting", TestTimeServiceFormattingAsync),
            ("ColdStart_Offline_Restores_PersistedSnapshot", TestColdStartOfflineRestoresSnapshotAsync)
        };

        var passed = 0;
        foreach (var (name, run) in tests)
        {
            try
            {
                await run();
                passed++;
                Console.WriteLine($"[PASS] {name}");
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine($"[FAIL] {name}: {ex.Message}");
                return 1;
            }
        }

        Console.WriteLine($"Todos os {passed} testes do app WPF (serviços e offline) passaram.");
        return 0;
    }

    private static async Task TestLiveFetchOfflineFallbacksAndRecoveryAsync()
    {
        var step = 0;
        using var handler = new SequenceHttpHandler((_, _) =>
        {
            step++;
            return step switch
            {
                1 => Task.FromResult(JsonResponse(HttpStatusCode.OK, ValidPayloadJson1)),
                2 => Task.FromException<HttpResponseMessage>(new HttpRequestException("rede indisponivel")),
                3 => Task.FromException<HttpResponseMessage>(new TaskCanceledException("timeout simulado")),
                4 => Task.FromResult(JsonResponse(HttpStatusCode.Unauthorized, """{"error":"Não autorizado."}""")),
                5 => Task.FromResult(JsonResponse(HttpStatusCode.ServiceUnavailable, """{"error":"Indisponível."}""")),
                6 => Task.FromResult(JsonResponse(HttpStatusCode.OK, "{ json invalido")),
                7 => Task.FromResult(JsonResponse(HttpStatusCode.OK, "{}")),
                8 => Task.FromResult(JsonResponse(HttpStatusCode.OK, ValidPayloadJson2)),
                _ => throw new InvalidOperationException($"Chamada inesperada #{step}")
            };
        });

        var config = new PainelConfig
        {
            Modo = "ao_vivo",
            ApiUrl = "https://loja.test/api/painel-loja",
            ApiToken = "token-ficticio-teste-001"
        };

        using var service = new MetricsService(config, handler, snapshotPathOverride: "");

        // 1) Sucesso inicial ao vivo
        var r1 = await service.FetchAsync(CancellationToken.None);
        AssertTrue(r1.Success && !r1.IsOffline && r1.FailureKind == MetricsFetchFailureKind.None, "r1 deveria ser ao vivo");
        AssertEqual(28, r1.Payload?.AnunciadosNoSite, "r1 anunciadosNoSite");
        AssertEqual(1845000m, r1.Payload?.ValorVendaEstoque, "r1 valorVendaEstoque");
        var firstTimestamp = r1.LastUpdatedAt;
        AssertTrue(firstTimestamp.HasValue, "r1 deve ter LastUpdatedAt");

        // 2..7) Cada falha deve entrar em offline preservando o último snapshot bom e o horário
        var expectedKinds = new[]
        {
            MetricsFetchFailureKind.NetworkError,
            MetricsFetchFailureKind.Timeout,
            MetricsFetchFailureKind.Unauthorized,
            MetricsFetchFailureKind.ServiceUnavailable,
            MetricsFetchFailureKind.InvalidPayload,
            MetricsFetchFailureKind.InvalidPayload
        };

        foreach (var expectedKind in expectedKinds)
        {
            var rFail = await service.FetchAsync(CancellationToken.None);
            AssertTrue(!rFail.Success && rFail.IsOffline, $"Esperado offline para {expectedKind}");
            AssertEqual(expectedKind, rFail.FailureKind, $"FailureKind para {expectedKind}");
            AssertEqual(28, rFail.Payload?.AnunciadosNoSite, $"Preservar anunciadosNoSite em {expectedKind}");
            AssertEqual(1845000m, rFail.Payload?.ValorVendaEstoque, $"Preservar valorVendaEstoque em {expectedKind}");
            AssertEqual(firstTimestamp, rFail.LastUpdatedAt, $"Preservar LastUpdatedAt em {expectedKind}");
            AssertTrue(!string.IsNullOrWhiteSpace(rFail.StatusNote), $"StatusNote não vazio em {expectedKind}");
        }

        // 8) Recuperação suave para ao vivo
        var rRecovered = await service.FetchAsync(CancellationToken.None);
        AssertTrue(rRecovered.Success && !rRecovered.IsOffline && rRecovered.FailureKind == MetricsFetchFailureKind.None, "rRecovered deveria voltar ao vivo");
        AssertEqual(31, rRecovered.Payload?.AnunciadosNoSite, "rRecovered anunciadosNoSite");
        AssertEqual(2010000m, rRecovered.Payload?.ValorVendaEstoque, "rRecovered valorVendaEstoque");
    }

    private static async Task TestMissingTokenAndInvalidUrlAsync()
    {
        using var handler = new SequenceHttpHandler((_, _) =>
            throw new InvalidOperationException("Não deve chamar rede sem configuração válida"));

        using var noTokenService = new MetricsService(
            new PainelConfig { Modo = "ao_vivo", ApiUrl = "https://loja.test/api/painel-loja", ApiToken = "" },
            handler,
            snapshotPathOverride: "");

        var rNoToken = await noTokenService.FetchAsync(CancellationToken.None);
        AssertTrue(!rNoToken.Success && rNoToken.IsOffline, "Token ausente deve cair em offline");
        AssertEqual(MetricsFetchFailureKind.NotConfigured, rNoToken.FailureKind, "FailureKind token ausente");

        using var httpUrlService = new MetricsService(
            new PainelConfig { Modo = "ao_vivo", ApiUrl = "http://loja.test/api/painel-loja", ApiToken = "abc" },
            handler,
            snapshotPathOverride: "");

        var rHttpUrl = await httpUrlService.FetchAsync(CancellationToken.None);
        AssertTrue(!rHttpUrl.Success && rHttpUrl.IsOffline, "HTTP remoto sem TLS deve cair em offline");
        AssertEqual(MetricsFetchFailureKind.NotConfigured, rHttpUrl.FailureKind, "FailureKind HTTP remoto");
        AssertEqual(0, handler.CallCount, "Nenhuma chamada HTTP deve ter sido feita");
    }

    private static async Task TestDemoAndOfflineDemoAsync()
    {
        var demoConfig = ConfigService.Load(new[] { "--demo", "--janela" });
        AssertTrue(!demoConfig.IsLiveMode, "--demo não é ao vivo");
        AssertTrue(!demoConfig.SimularOfflineDemo, "--demo padrão nunca simula offline");
        AssertTrue(!demoConfig.TelaCheia, "--janela desativa tela cheia");

        using var demoService = new MetricsService(demoConfig, snapshotPathOverride: "");
        var demoRes = await demoService.FetchAsync(CancellationToken.None);
        AssertTrue(demoRes.Success && demoRes.IsDemo && !demoRes.IsOffline, "--demo deve carregar online demo");
        AssertTrue(demoRes.Payload != null && demoRes.Payload.AnunciadosNoSite > 0, "--demo deve ter payload");

        var offlineDemoConfig = ConfigService.Load(new[] { "--offline-demo", "--janela" });
        AssertTrue(!offlineDemoConfig.IsLiveMode, "--offline-demo não faz chamada de rede");
        AssertTrue(offlineDemoConfig.SimularOfflineDemo, "--offline-demo ativa flag");

        using var offlineDemoService = new MetricsService(offlineDemoConfig, snapshotPathOverride: "");
        var offlineDemoRes = await offlineDemoService.FetchAsync(CancellationToken.None);
        AssertTrue(!offlineDemoRes.Success && offlineDemoRes.IsOffline, "--offline-demo deve ficar offline");
        AssertTrue(offlineDemoRes.Payload != null && offlineDemoRes.Payload.AnunciadosNoSite > 0, "--offline-demo mantém números do demo");
        AssertTrue(offlineDemoRes.LastUpdatedAt.HasValue, "--offline-demo preserva data/hora");
    }

    private static Task TestTimeServiceFormattingAsync()
    {
        // 2026-12-01T01:30:05Z equivale a 30/11/2026 22:30:05 em America/Sao_Paulo (-03:00)
        var sp = TimeService.ParseToSaoPaulo("2026-12-01T01:30:05Z");
        AssertTrue(sp.HasValue, "ParseToSaoPaulo deve aceitar ISO UTC");
        AssertEqual("22:30", TimeService.FormatClockTime(sp!.Value), "FormatClockTime");
        AssertEqual(":05", TimeService.FormatClockSeconds(sp.Value), "FormatClockSeconds");
        AssertEqual("30/11/2026 às 22:30", TimeService.FormatUpdatedAt(sp), "FormatUpdatedAt");
        AssertEqual("Novembro/2026", TimeService.FormatMonthReference("2026-11", sp.Value), "FormatMonthReference");
        return Task.CompletedTask;
    }

    private static async Task TestColdStartOfflineRestoresSnapshotAsync()
    {
        var tempFile = Path.Combine(Path.GetTempPath(), $"painel-garagem-test-{Guid.NewGuid():N}.json");
        try
        {
            var config = new PainelConfig
            {
                Modo = "ao_vivo",
                ApiUrl = "https://loja.test/api/painel-loja",
                ApiToken = "token-ficticio-teste-001"
            };

            using (var okHandler = new SequenceHttpHandler((_, _) =>
                Task.FromResult(JsonResponse(HttpStatusCode.OK, ValidPayloadJson1))))
            using (var writerService = new MetricsService(config, okHandler, snapshotPathOverride: tempFile))
            {
                var okRes = await writerService.FetchAsync(CancellationToken.None);
                AssertTrue(okRes.Success, "Primeiro fetch deve persistir snapshot");
            }

            using var failHandler = new SequenceHttpHandler((_, _) =>
                Task.FromException<HttpResponseMessage>(new HttpRequestException("sem internet na inicialização")));
            using var readerService = new MetricsService(config, failHandler, snapshotPathOverride: tempFile);

            var coldOffline = await readerService.FetchAsync(CancellationToken.None);
            AssertTrue(!coldOffline.Success && coldOffline.IsOffline, "Cold start sem rede deve ficar offline");
            AssertEqual(28, coldOffline.Payload?.AnunciadosNoSite, "Cold start deve restaurar últimos números");
            AssertTrue(coldOffline.LastUpdatedAt.HasValue, "Cold start deve restaurar horário da última leitura");
        }
        finally
        {
            if (File.Exists(tempFile))
            {
                File.Delete(tempFile);
            }
        }
    }

    private static HttpResponseMessage JsonResponse(HttpStatusCode status, string json)
    {
        return new HttpResponseMessage(status)
        {
            Content = new StringContent(json, Encoding.UTF8, "application/json")
        };
    }

    private static void AssertTrue(bool condition, string message)
    {
        if (!condition)
        {
            throw new InvalidOperationException(message);
        }
    }

    private static void AssertEqual<T>(T expected, T actual, string label)
    {
        if (!Equals(expected, actual))
        {
            throw new InvalidOperationException($"{label}: esperado '{expected}', recebido '{actual}'.");
        }
    }
}
