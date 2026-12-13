using System;
using System.Collections.Generic;
using System.IO;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Media.Imaging;
using PainelGaragem.Models;

namespace PainelGaragem.Services;

public enum MetricsFetchFailureKind
{
    None = 0,
    NotConfigured,
    Unauthorized,
    ServiceUnavailable,
    HttpError,
    Timeout,
    NetworkError,
    InvalidPayload,
    DemoReadError
}

public sealed class MetricsFetchResult
{
    public bool Success { get; init; }
    public bool IsDemo { get; init; }
    public bool IsOffline { get; init; }
    public MetricsFetchFailureKind FailureKind { get; init; }
    public PainelMetricsPayload? Payload { get; init; }
    public DateTimeOffset? LastUpdatedAt { get; init; }
    public string StatusNote { get; init; } = string.Empty;
}

/// <summary>
/// Valida a integridade estrutural do JSON de agregados antes de aceitar uma atualização,
/// evitando que respostas parciais, HTML de portal cativo ou `{}` zerem os indicadores em tela.
/// </summary>
public static class PainelMetricsValidator
{
    public static bool TryValidate(
        PainelMetricsPayload? payload,
        out DateTimeOffset updatedAt,
        out string? errorReason)
    {
        updatedAt = default;
        errorReason = null;

        if (payload == null)
        {
            errorReason = "Resposta vazia da API da loja.";
            return false;
        }

        if (payload.Versao != 1)
        {
            errorReason = "Versão de indicadores incompatível com este painel.";
            return false;
        }

        var parsedTimestamp = TimeService.ParseToSaoPaulo(payload.AtualizadoEm);
        if (!parsedTimestamp.HasValue)
        {
            errorReason = "Resposta sem carimbo de atualização válido.";
            return false;
        }

        if (payload.Estoque == null ||
            payload.EmPreparacao == null ||
            payload.VendasNoMes == null ||
            payload.Anuncios == null ||
            payload.Anuncios.Site == null ||
            payload.Anuncios.Facebook == null ||
            payload.Anuncios.Olx == null ||
            payload.Anuncios.Instagram == null ||
            payload.Whatsapp == null)
        {
            errorReason = "Estrutura de indicadores incompleta.";
            return false;
        }

        if (payload.AnunciadosNoSite < 0 ||
            payload.Estoque.Total < 0 ||
            payload.Estoque.Proprios < 0 ||
            payload.Estoque.Consignados < 0 ||
            payload.ValorVendaEstoque < 0 ||
            payload.VendasNoMes.Quantidade < 0 ||
            payload.VendasNoMes.ValorTotal < 0 ||
            payload.EmPreparacao.Total < 0 ||
            payload.Reservados < 0 ||
            payload.ParadosMais30Dias < 0)
        {
            errorReason = "Indicadores inválidos recebidos da loja.";
            return false;
        }

        updatedAt = parsedTimestamp.Value;
        return true;
    }
}

/// <summary>
/// Lê exclusivamente o JSON de agregados (arquivo demo local ou GET /api/painel-loja).
/// Sem Prisma, sem Supabase, sem chamada a modelo de IA e sem imprimir token.
/// </summary>
public sealed class MetricsService : IDisposable
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
        ReadCommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true
    };

    private const int MaxCoverCacheEntries = 16;
    private const long MaxCoverBytes = 2 * 1024 * 1024;

    private readonly PainelConfig _config;
    private readonly HttpClient _httpClient;
    private readonly string _snapshotPath;
    private readonly bool _persistSnapshot;
    private readonly object _coverCacheLock = new();
    private readonly Dictionary<string, BitmapImage> _coverCache = new(StringComparer.Ordinal);
    private PainelMetricsPayload? _lastKnownPayload;
    private DateTimeOffset? _lastKnownTimestamp;

    public MetricsService(
        PainelConfig config,
        HttpMessageHandler? httpHandler = null,
        string? snapshotPathOverride = null)
    {
        _config = config;
        _persistSnapshot = snapshotPathOverride == null || !string.IsNullOrWhiteSpace(snapshotPathOverride);
        _snapshotPath = snapshotPathOverride == null
            ? ConfigService.LastSnapshotPath
            : snapshotPathOverride;

        _httpClient = httpHandler != null
            ? new HttpClient(httpHandler, disposeHandler: false)
            : new HttpClient();
        _httpClient.Timeout = TimeSpan.FromSeconds(12);
        _httpClient.DefaultRequestHeaders.Accept.Add(
            new MediaTypeWithQualityHeaderValue("application/json"));
        _httpClient.DefaultRequestHeaders.UserAgent.ParseAdd("PainelControleGaragem/1.0");

        if (_config.IsLiveMode)
        {
            TryRestoreLastSnapshot();
        }
    }

    public async Task<MetricsFetchResult> FetchAsync(CancellationToken cancellationToken)
    {
        if (_config.SimularOfflineDemo)
        {
            return await FetchOfflineDemoAsync(cancellationToken).ConfigureAwait(false);
        }

        if (!_config.IsLiveMode)
        {
            return await FetchDemoAsync(cancellationToken).ConfigureAwait(false);
        }

        return await FetchLiveAsync(cancellationToken).ConfigureAwait(false);
    }

    /// <summary>
    /// Carrega capa pública de vitrine exclusivamente em modo ao vivo, no mesmo domínio da API,
    /// com cache em memória (sem baixar novamente a cada refresh de 30-45 s) e fallback silencioso.
    /// </summary>
    public async Task<BitmapImage?> LoadVehicleCoverAsync(string? fotoUrl, CancellationToken cancellationToken)
    {
        if (!_config.IsLiveMode || string.IsNullOrWhiteSpace(fotoUrl))
        {
            return null;
        }

        if (!TryResolveSameOriginPhotoUri(fotoUrl, out var targetUri) || targetUri == null)
        {
            return null;
        }

        var cacheKey = targetUri.AbsoluteUri;
        lock (_coverCacheLock)
        {
            if (_coverCache.TryGetValue(cacheKey, out var cached))
            {
                return cached;
            }
        }

        try
        {
            using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            timeoutCts.CancelAfter(TimeSpan.FromSeconds(8));

            using var request = new HttpRequestMessage(HttpMethod.Get, targetUri);
            request.Headers.Accept.Clear();
            request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("image/jpeg"));
            request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("image/png"));
            request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("image/*"));

            using var response = await _httpClient
                .SendAsync(request, HttpCompletionOption.ResponseHeadersRead, timeoutCts.Token)
                .ConfigureAwait(false);

            if (!response.IsSuccessStatusCode)
            {
                return null;
            }

            if (response.Content.Headers.ContentLength is > MaxCoverBytes)
            {
                return null;
            }

            var bytes = await response.Content
                .ReadAsByteArrayAsync(timeoutCts.Token)
                .ConfigureAwait(false);

            if (bytes.Length == 0 || bytes.Length > MaxCoverBytes)
            {
                return null;
            }

            using var stream = new MemoryStream(bytes, writable: false);
            var bitmap = new BitmapImage();
            bitmap.BeginInit();
            bitmap.CacheOption = BitmapCacheOption.OnLoad;
            bitmap.DecodePixelWidth = 300;
            bitmap.StreamSource = stream;
            bitmap.EndInit();
            bitmap.Freeze();

            lock (_coverCacheLock)
            {
                if (_coverCache.Count >= MaxCoverCacheEntries)
                {
                    _coverCache.Clear();
                }
                _coverCache[cacheKey] = bitmap;
            }

            return bitmap;
        }
        catch
        {
            return null;
        }
    }

    private bool TryResolveSameOriginPhotoUri(string rawPhotoUrl, out Uri? resolvedUri)
    {
        resolvedUri = null;
        if (!TryValidateApiUrl(_config.ApiUrl, out var apiUri) || apiUri == null)
        {
            return false;
        }

        var trimmed = rawPhotoUrl.Trim();
        Uri? candidate;
        if (trimmed.StartsWith("/", StringComparison.Ordinal))
        {
            if (!Uri.TryCreate(apiUri, trimmed, out candidate))
            {
                return false;
            }
        }
        else if (!Uri.TryCreate(trimmed, UriKind.Absolute, out candidate))
        {
            return false;
        }

        if (candidate == null)
        {
            return false;
        }

        var sameOrigin =
            string.Equals(candidate.Scheme, apiUri.Scheme, StringComparison.OrdinalIgnoreCase) &&
            string.Equals(candidate.Host, apiUri.Host, StringComparison.OrdinalIgnoreCase) &&
            candidate.Port == apiUri.Port;

        if (!sameOrigin)
        {
            return false;
        }

        var path = candidate.AbsolutePath;
        var allowedPath =
            path.StartsWith("/api/catalog-jpg/", StringComparison.OrdinalIgnoreCase) ||
            path.StartsWith("/fotos/", StringComparison.OrdinalIgnoreCase) ||
            path.StartsWith("/branding/", StringComparison.OrdinalIgnoreCase);

        if (!allowedPath)
        {
            return false;
        }

        resolvedUri = candidate;
        return true;
    }

    private async Task<MetricsFetchResult> FetchOfflineDemoAsync(CancellationToken cancellationToken)
    {
        if (_lastKnownPayload == null)
        {
            var demoLoaded = await FetchDemoAsync(cancellationToken).ConfigureAwait(false);
            if (demoLoaded.Payload != null)
            {
                _lastKnownPayload = demoLoaded.Payload;
                _lastKnownTimestamp = demoLoaded.LastUpdatedAt;
            }
        }

        return BuildFallbackResult(
            isDemo: false,
            failureKind: MetricsFetchFailureKind.NetworkError,
            note: "Sem conexão com o servidor da loja.");
    }

    private async Task<MetricsFetchResult> FetchDemoAsync(CancellationToken cancellationToken)
    {
        var demoPath = ResolveDemoPath();
        try
        {
            if (!File.Exists(demoPath))
            {
                return BuildFallbackResult(
                    isDemo: true,
                    failureKind: MetricsFetchFailureKind.DemoReadError,
                    note: "Arquivo de demonstração não encontrado.");
            }

            var json = await File.ReadAllTextAsync(demoPath, cancellationToken).ConfigureAwait(false);
            var payload = JsonSerializer.Deserialize<PainelMetricsPayload>(json, JsonOptions);
            if (!PainelMetricsValidator.TryValidate(payload, out var updated, out var validationError))
            {
                return BuildFallbackResult(
                    isDemo: true,
                    failureKind: MetricsFetchFailureKind.InvalidPayload,
                    note: validationError ?? "Arquivo de demonstração inválido.");
            }

            _lastKnownPayload = payload;
            _lastKnownTimestamp = updated;

            return new MetricsFetchResult
            {
                Success = true,
                IsDemo = true,
                IsOffline = false,
                FailureKind = MetricsFetchFailureKind.None,
                Payload = payload,
                LastUpdatedAt = updated,
                StatusNote = "Modo demonstração (dados fictícios)"
            };
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch
        {
            return BuildFallbackResult(
                isDemo: true,
                failureKind: MetricsFetchFailureKind.DemoReadError,
                note: "Não foi possível ler o arquivo de demonstração.");
        }
    }

    private async Task<MetricsFetchResult> FetchLiveAsync(CancellationToken cancellationToken)
    {
        if (!TryValidateApiUrl(_config.ApiUrl, out var apiUri) || apiUri == null)
        {
            return BuildFallbackResult(
                isDemo: false,
                failureKind: MetricsFetchFailureKind.NotConfigured,
                note: "Endereço da loja ainda não configurado (HTTPS obrigatório).");
        }

        var token = _config.ApiToken?.Trim();
        if (string.IsNullOrWhiteSpace(token))
        {
            return BuildFallbackResult(
                isDemo: false,
                failureKind: MetricsFetchFailureKind.NotConfigured,
                note: "Token local do painel não configurado.");
        }

        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, apiUri);
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);

            using var response = await _httpClient
                .SendAsync(request, HttpCompletionOption.ResponseHeadersRead, cancellationToken)
                .ConfigureAwait(false);

            if (!response.IsSuccessStatusCode)
            {
                var statusCode = (int)response.StatusCode;
                var (kind, reason) = statusCode switch
                {
                    401 or 403 => (
                        MetricsFetchFailureKind.Unauthorized,
                        "Acesso recusado pela loja. Confira o token do painel."),
                    503 => (
                        MetricsFetchFailureKind.ServiceUnavailable,
                        "Servidor da loja temporariamente indisponível."),
                    >= 500 => (
                        MetricsFetchFailureKind.ServiceUnavailable,
                        "Instabilidade temporária no servidor da loja."),
                    _ => (
                        MetricsFetchFailureKind.HttpError,
                        $"Não foi possível consultar a loja agora (HTTP {statusCode}).")
                };

                return BuildFallbackResult(isDemo: false, failureKind: kind, note: reason);
            }

            await using var stream = await response.Content
                .ReadAsStreamAsync(cancellationToken)
                .ConfigureAwait(false);

            var payload = await JsonSerializer
                .DeserializeAsync<PainelMetricsPayload>(stream, JsonOptions, cancellationToken)
                .ConfigureAwait(false);

            if (!PainelMetricsValidator.TryValidate(payload, out var updated, out var validationError))
            {
                return BuildFallbackResult(
                    isDemo: false,
                    failureKind: MetricsFetchFailureKind.InvalidPayload,
                    note: validationError ?? "Resposta da loja em formato inesperado.");
            }

            _lastKnownPayload = payload;
            _lastKnownTimestamp = updated;
            if (_persistSnapshot && payload != null)
            {
                TryPersistLastSnapshot(payload);
            }

            return new MetricsFetchResult
            {
                Success = true,
                IsDemo = false,
                IsOffline = false,
                FailureKind = MetricsFetchFailureKind.None,
                Payload = payload,
                LastUpdatedAt = updated,
                StatusNote = $"Atualização automática a cada {_config.GetClampedRefreshSeconds()}s"
            };
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch (OperationCanceledException)
        {
            return BuildFallbackResult(
                isDemo: false,
                failureKind: MetricsFetchFailureKind.Timeout,
                note: "A loja demorou para responder.");
        }
        catch (JsonException)
        {
            return BuildFallbackResult(
                isDemo: false,
                failureKind: MetricsFetchFailureKind.InvalidPayload,
                note: "Não foi possível ler os dados enviados pela loja.");
        }
        catch (HttpRequestException)
        {
            return BuildFallbackResult(
                isDemo: false,
                failureKind: MetricsFetchFailureKind.NetworkError,
                note: "Sem conexão com o servidor da loja.");
        }
        catch
        {
            return BuildFallbackResult(
                isDemo: false,
                failureKind: MetricsFetchFailureKind.NetworkError,
                note: "Não foi possível atualizar os indicadores da loja.");
        }
    }

    private MetricsFetchResult BuildFallbackResult(
        bool isDemo,
        MetricsFetchFailureKind failureKind,
        string note)
    {
        return new MetricsFetchResult
        {
            Success = false,
            IsDemo = isDemo,
            IsOffline = true,
            FailureKind = failureKind,
            Payload = _lastKnownPayload,
            LastUpdatedAt = _lastKnownTimestamp,
            StatusNote = note
        };
    }

    private string ResolveDemoPath()
    {
        if (!string.IsNullOrWhiteSpace(_config.ArquivoDemo))
        {
            var expanded = Environment.ExpandEnvironmentVariables(_config.ArquivoDemo.Trim());
            if (File.Exists(expanded)) return expanded;
        }
        return ConfigService.BundledDemoPath;
    }

    public static bool TryValidateApiUrl(string? rawUrl, out Uri? uri)
    {
        uri = null;
        if (string.IsNullOrWhiteSpace(rawUrl)) return false;
        if (!Uri.TryCreate(rawUrl.Trim(), UriKind.Absolute, out var parsed)) return false;

        var isHttps = string.Equals(parsed.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase);
        var isLocalHttp =
            string.Equals(parsed.Scheme, Uri.UriSchemeHttp, StringComparison.OrdinalIgnoreCase) &&
            (parsed.IsLoopback || string.Equals(parsed.Host, "localhost", StringComparison.OrdinalIgnoreCase));

        if (!isHttps && !isLocalHttp) return false;

        uri = parsed;
        return true;
    }

    private void TryRestoreLastSnapshot()
    {
        try
        {
            if (string.IsNullOrWhiteSpace(_snapshotPath) || !File.Exists(_snapshotPath)) return;
            var json = File.ReadAllText(_snapshotPath);
            var payload = JsonSerializer.Deserialize<PainelMetricsPayload>(json, JsonOptions);
            if (!PainelMetricsValidator.TryValidate(payload, out var updated, out _)) return;

            _lastKnownPayload = payload;
            _lastKnownTimestamp = updated;
        }
        catch
        {
            // Snapshot local ausente ou corrompido é ignorado com segurança.
        }
    }

    private void TryPersistLastSnapshot(PainelMetricsPayload payload)
    {
        try
        {
            var dir = Path.GetDirectoryName(_snapshotPath);
            if (!string.IsNullOrWhiteSpace(dir))
            {
                Directory.CreateDirectory(dir);
            }
            var json = JsonSerializer.Serialize(payload);
            File.WriteAllText(_snapshotPath, json);
        }
        catch
        {
            // Persistência de cache offline é melhor esforço e não impede o painel.
        }
    }

    public void Dispose()
    {
        _httpClient.Dispose();
    }
}
