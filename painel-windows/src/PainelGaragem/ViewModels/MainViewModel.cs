using System;
using System.Collections.ObjectModel;
using System.ComponentModel;
using System.Runtime.CompilerServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Media;
using System.Windows.Threading;
using PainelGaragem.Models;
using PainelGaragem.Services;

namespace PainelGaragem.ViewModels;

/// <summary>
/// Estado observável da tela principal do Painel de controle Garagem.
/// Nunca exibe ou registra tokens, placas, clientes ou preços de compra.
/// </summary>
public sealed class MainViewModel : INotifyPropertyChanged, IDisposable
{
    private static readonly SolidColorBrush RedAccentBrush = CreateFrozenBrush("#E8181C");
    private static readonly SolidColorBrush RedSoftBgBrush = CreateFrozenBrush("#2B1113");
    private static readonly SolidColorBrush GreenDotBrush = CreateFrozenBrush("#22C55E");
    private static readonly SolidColorBrush GreenSoftBgBrush = CreateFrozenBrush("#11261A");
    private static readonly SolidColorBrush GreenBorderBrush = CreateFrozenBrush("#1E4D31");
    private static readonly SolidColorBrush NeutralBgBrush = CreateFrozenBrush("#1C1C22");
    private static readonly SolidColorBrush NeutralBorderBrush = CreateFrozenBrush("#34343E");
    private static readonly SolidColorBrush CreamBrush = CreateFrozenBrush("#F7F5F2");
    private static readonly SolidColorBrush MutedBrush = CreateFrozenBrush("#A8A8B2");

    private readonly PainelConfig _config;
    private readonly MetricsService _metricsService;
    private readonly DispatcherTimer _refreshTimer;
    private readonly DispatcherTimer _clockTimer;
    private readonly DispatcherTimer _feedbackTimer;
    private readonly SemaphoreSlim _refreshLock = new(1, 1);
    private readonly CancellationTokenSource _cts = new();

    private string _clockText = string.Empty;
    private string _modeBadgeText = "MODO DEMO";
    private Brush _modeDotBrush = RedAccentBrush;
    private Brush _modeBadgeBackground = RedSoftBgBrush;
    private Brush _modeBadgeBorder = RedAccentBrush;
    private Visibility _offlineBannerVisibility = Visibility.Collapsed;
    private string _offlineBannerText = string.Empty;

    private string _anunciadosNoSiteText = "—";
    private string _estoqueTotalText = "—";
    private string _estoquePropriosText = "Próprios: —";
    private string _estoqueConsignadosText = "Consignados: —";
    private string _valorVendaEstoqueText = "—";

    private string _vendasMesQuantidadeText = "—";
    private string _vendasMesUnidadeText = "vendas";
    private string _vendasMesValorText = "—";
    private string _vendasMesReferenciaText = string.Empty;

    private string _emPreparacaoTotalText = "—";
    private string _emPreparacaoProntosText = "Prontos: —";
    private string _emPreparacaoEmPreparoText = "Em preparo: —";

    private string _reservadosText = "—";
    private string _paradosMais30DiasText = "—";

    private string _whatsappValorText = "—";
    private string _whatsappStatusBadge = "EM BREVE";
    private string _whatsappSubtitulo = "Aguardando integração somente leitura";
    private Brush _whatsappValorBrush = MutedBrush;

    private string _anunciosSiteText = "—";
    private string _anunciosFacebookText = "—";
    private string _anunciosFacebookBadge = "EM BREVE";
    private string _anunciosOlxText = "—";
    private string _anunciosOlxBadge = "EM BREVE";
    private string _anunciosInstagramText = "—";
    private string _anunciosInstagramBadge = "EM BREVE";

    private string _lastUpdatedText = "Última atualização: aguardando leitura";
    private string _footerNoteText = "Modo demonstração (dados fictícios)";
    private string _launcherFeedbackText = string.Empty;
    private Visibility _launcherFeedbackVisibility = Visibility.Collapsed;
    private bool _isRefreshing;

    public MainViewModel(PainelConfig config)
    {
        _config = config;
        _metricsService = new MetricsService(config);
        Shortcuts = new ObservableCollection<LauncherShortcutConfig>(config.Atalhos);

        UpdateClock();
        _vendasMesReferenciaText = TimeService.FormatMonthReference(null, TimeService.NowSaoPaulo());

        _clockTimer = new DispatcherTimer
        {
            Interval = TimeSpan.FromSeconds(15)
        };
        _clockTimer.Tick += (_, _) => UpdateClock();

        _refreshTimer = new DispatcherTimer
        {
            Interval = TimeSpan.FromSeconds(config.GetClampedRefreshSeconds())
        };
        _refreshTimer.Tick += async (_, _) => await RefreshAsync();

        _feedbackTimer = new DispatcherTimer
        {
            Interval = TimeSpan.FromSeconds(4)
        };
        _feedbackTimer.Tick += (_, _) =>
        {
            _feedbackTimer.Stop();
            LauncherFeedbackVisibility = Visibility.Collapsed;
            LauncherFeedbackText = string.Empty;
        };
    }

    public event PropertyChangedEventHandler? PropertyChanged;

    public ObservableCollection<LauncherShortcutConfig> Shortcuts { get; }

    public bool MinimizeOnAppLaunch => _config.MinimizarAoAbrirApp;

    public string ClockText
    {
        get => _clockText;
        private set => SetField(ref _clockText, value);
    }

    public string ModeBadgeText
    {
        get => _modeBadgeText;
        private set => SetField(ref _modeBadgeText, value);
    }

    public Brush ModeDotBrush
    {
        get => _modeDotBrush;
        private set => SetField(ref _modeDotBrush, value);
    }

    public Brush ModeBadgeBackground
    {
        get => _modeBadgeBackground;
        private set => SetField(ref _modeBadgeBackground, value);
    }

    public Brush ModeBadgeBorder
    {
        get => _modeBadgeBorder;
        private set => SetField(ref _modeBadgeBorder, value);
    }

    public Visibility OfflineBannerVisibility
    {
        get => _offlineBannerVisibility;
        private set => SetField(ref _offlineBannerVisibility, value);
    }

    public string OfflineBannerText
    {
        get => _offlineBannerText;
        private set => SetField(ref _offlineBannerText, value);
    }

    public string AnunciadosNoSiteText
    {
        get => _anunciadosNoSiteText;
        private set => SetField(ref _anunciadosNoSiteText, value);
    }

    public string EstoqueTotalText
    {
        get => _estoqueTotalText;
        private set => SetField(ref _estoqueTotalText, value);
    }

    public string EstoquePropriosText
    {
        get => _estoquePropriosText;
        private set => SetField(ref _estoquePropriosText, value);
    }

    public string EstoqueConsignadosText
    {
        get => _estoqueConsignadosText;
        private set => SetField(ref _estoqueConsignadosText, value);
    }

    public string ValorVendaEstoqueText
    {
        get => _valorVendaEstoqueText;
        private set => SetField(ref _valorVendaEstoqueText, value);
    }

    public string VendasMesQuantidadeText
    {
        get => _vendasMesQuantidadeText;
        private set => SetField(ref _vendasMesQuantidadeText, value);
    }

    public string VendasMesUnidadeText
    {
        get => _vendasMesUnidadeText;
        private set => SetField(ref _vendasMesUnidadeText, value);
    }

    public string VendasMesValorText
    {
        get => _vendasMesValorText;
        private set => SetField(ref _vendasMesValorText, value);
    }

    public string VendasMesReferenciaText
    {
        get => _vendasMesReferenciaText;
        private set => SetField(ref _vendasMesReferenciaText, value);
    }

    public string EmPreparacaoTotalText
    {
        get => _emPreparacaoTotalText;
        private set => SetField(ref _emPreparacaoTotalText, value);
    }

    public string EmPreparacaoProntosText
    {
        get => _emPreparacaoProntosText;
        private set => SetField(ref _emPreparacaoProntosText, value);
    }

    public string EmPreparacaoEmPreparoText
    {
        get => _emPreparacaoEmPreparoText;
        private set => SetField(ref _emPreparacaoEmPreparoText, value);
    }

    public string ReservadosText
    {
        get => _reservadosText;
        private set => SetField(ref _reservadosText, value);
    }

    public string ParadosMais30DiasText
    {
        get => _paradosMais30DiasText;
        private set => SetField(ref _paradosMais30DiasText, value);
    }

    public string WhatsappValorText
    {
        get => _whatsappValorText;
        private set => SetField(ref _whatsappValorText, value);
    }

    public string WhatsappStatusBadge
    {
        get => _whatsappStatusBadge;
        private set => SetField(ref _whatsappStatusBadge, value);
    }

    public string WhatsappSubtitulo
    {
        get => _whatsappSubtitulo;
        private set => SetField(ref _whatsappSubtitulo, value);
    }

    public Brush WhatsappValorBrush
    {
        get => _whatsappValorBrush;
        private set => SetField(ref _whatsappValorBrush, value);
    }

    public string AnunciosSiteText
    {
        get => _anunciosSiteText;
        private set => SetField(ref _anunciosSiteText, value);
    }

    public string AnunciosFacebookText
    {
        get => _anunciosFacebookText;
        private set => SetField(ref _anunciosFacebookText, value);
    }

    public string AnunciosFacebookBadge
    {
        get => _anunciosFacebookBadge;
        private set => SetField(ref _anunciosFacebookBadge, value);
    }

    public string AnunciosOlxText
    {
        get => _anunciosOlxText;
        private set => SetField(ref _anunciosOlxText, value);
    }

    public string AnunciosOlxBadge
    {
        get => _anunciosOlxBadge;
        private set => SetField(ref _anunciosOlxBadge, value);
    }

    public string AnunciosInstagramText
    {
        get => _anunciosInstagramText;
        private set => SetField(ref _anunciosInstagramText, value);
    }

    public string AnunciosInstagramBadge
    {
        get => _anunciosInstagramBadge;
        private set => SetField(ref _anunciosInstagramBadge, value);
    }

    public string LastUpdatedText
    {
        get => _lastUpdatedText;
        private set => SetField(ref _lastUpdatedText, value);
    }

    public string FooterNoteText
    {
        get => _footerNoteText;
        private set => SetField(ref _footerNoteText, value);
    }

    public string LauncherFeedbackText
    {
        get => _launcherFeedbackText;
        private set => SetField(ref _launcherFeedbackText, value);
    }

    public Visibility LauncherFeedbackVisibility
    {
        get => _launcherFeedbackVisibility;
        private set => SetField(ref _launcherFeedbackVisibility, value);
    }

    public bool IsRefreshing
    {
        get => _isRefreshing;
        private set => SetField(ref _isRefreshing, value);
    }

    public void Start()
    {
        _clockTimer.Start();
        _refreshTimer.Start();
        _ = RefreshAsync();
    }

    public async Task RefreshAsync()
    {
        if (!await _refreshLock.WaitAsync(0))
        {
            return;
        }

        try
        {
            IsRefreshing = true;
            var result = await _metricsService.FetchAsync(_cts.Token);
            ApplyResult(result);
        }
        catch (OperationCanceledException)
        {
            // Encerramento normal do app.
        }
        finally
        {
            IsRefreshing = false;
            _refreshLock.Release();
        }
    }

    public void ShowLauncherFeedback(string message)
    {
        if (string.IsNullOrWhiteSpace(message)) return;
        LauncherFeedbackText = message;
        LauncherFeedbackVisibility = Visibility.Visible;
        _feedbackTimer.Stop();
        _feedbackTimer.Start();
    }

    private void UpdateClock()
    {
        ClockText = TimeService.FormatHeaderClock(TimeService.NowSaoPaulo());
    }

    private void ApplyResult(MetricsFetchResult result)
    {
        if (result.Payload != null)
        {
            ApplyPayload(result.Payload);
        }

        if (result.IsOffline)
        {
            ModeBadgeText = "OFFLINE";
            ModeDotBrush = RedAccentBrush;
            ModeBadgeBackground = RedSoftBgBrush;
            ModeBadgeBorder = RedAccentBrush;

            var lastTime = TimeService.FormatUpdatedAt(result.LastUpdatedAt);
            OfflineBannerText = result.Payload != null
                ? $"OFFLINE — {result.StatusNote} Exibindo últimos números de {lastTime} (Brasília)."
                : $"OFFLINE — {result.StatusNote} Aguardando primeira conexão.";
            OfflineBannerVisibility = Visibility.Visible;
        }
        else if (result.IsDemo)
        {
            ModeBadgeText = "MODO DEMO";
            ModeDotBrush = RedAccentBrush;
            ModeBadgeBackground = NeutralBgBrush;
            ModeBadgeBorder = NeutralBorderBrush;
            OfflineBannerVisibility = Visibility.Collapsed;
            OfflineBannerText = string.Empty;
        }
        else
        {
            ModeBadgeText = "AO VIVO";
            ModeDotBrush = GreenDotBrush;
            ModeBadgeBackground = GreenSoftBgBrush;
            ModeBadgeBorder = GreenBorderBrush;
            OfflineBannerVisibility = Visibility.Collapsed;
            OfflineBannerText = string.Empty;
        }

        LastUpdatedText = result.LastUpdatedAt.HasValue
            ? $"Última atualização: {TimeService.FormatUpdatedAt(result.LastUpdatedAt)} (Brasília)"
            : "Última atualização: aguardando primeira leitura";

        FooterNoteText = result.StatusNote;
    }

    private void ApplyPayload(PainelMetricsPayload payload)
    {
        var nowSp = TimeService.NowSaoPaulo();

        AnunciadosNoSiteText = payload.AnunciadosNoSite.ToString("N0", TimeService.PtBr);
        EstoqueTotalText = payload.Estoque.Total.ToString("N0", TimeService.PtBr);
        EstoquePropriosText = $"Próprios: {payload.Estoque.Proprios.ToString("N0", TimeService.PtBr)}";
        EstoqueConsignadosText = $"Consignados: {payload.Estoque.Consignados.ToString("N0", TimeService.PtBr)}";
        ValorVendaEstoqueText = TimeService.FormatCurrencyBrl(payload.ValorVendaEstoque);

        VendasMesQuantidadeText = payload.VendasNoMes.Quantidade.ToString("N0", TimeService.PtBr);
        VendasMesUnidadeText = payload.VendasNoMes.Quantidade == 1 ? "venda" : "vendas";
        VendasMesValorText = TimeService.FormatCurrencyBrl(payload.VendasNoMes.ValorTotal);
        VendasMesReferenciaText = TimeService.FormatMonthReference(payload.VendasNoMes.MesReferencia, nowSp);

        EmPreparacaoTotalText = payload.EmPreparacao.Total.ToString("N0", TimeService.PtBr);
        EmPreparacaoProntosText = $"Prontos: {payload.EmPreparacao.Prontos.ToString("N0", TimeService.PtBr)}";
        EmPreparacaoEmPreparoText = $"Em preparo: {payload.EmPreparacao.EmPreparo.ToString("N0", TimeService.PtBr)}";

        ReservadosText = payload.Reservados.ToString("N0", TimeService.PtBr);
        ParadosMais30DiasText = payload.ParadosMais30Dias.ToString("N0", TimeService.PtBr);

        // Card WhatsApp pronto para receber inteiro no futuro; em_breve enquanto não houver fonte aprovada.
        var whatsappActive =
            string.Equals(payload.Whatsapp.Status, "ativo", StringComparison.OrdinalIgnoreCase) &&
            payload.Whatsapp.AguardandoResposta.HasValue;

        if (whatsappActive)
        {
            var count = payload.Whatsapp.AguardandoResposta!.Value;
            WhatsappValorText = count.ToString("N0", TimeService.PtBr);
            WhatsappStatusBadge = "ATIVO";
            WhatsappSubtitulo = count == 1
                ? "1 conversa aguardando retorno"
                : "Conversas aguardando retorno";
            WhatsappValorBrush = count > 0 ? RedAccentBrush : CreamBrush;
        }
        else
        {
            WhatsappValorText = "—";
            WhatsappStatusBadge = "EM BREVE";
            WhatsappSubtitulo = "Aguardando integração somente leitura";
            WhatsappValorBrush = MutedBrush;
        }

        var siteCount = payload.Anuncios.Site.Quantidade ?? payload.AnunciadosNoSite;
        AnunciosSiteText = siteCount.ToString("N0", TimeService.PtBr);

        ApplyChannel(payload.Anuncios.Facebook, v => AnunciosFacebookText = v, b => AnunciosFacebookBadge = b);
        ApplyChannel(payload.Anuncios.Olx, v => AnunciosOlxText = v, b => AnunciosOlxBadge = b);
        ApplyChannel(payload.Anuncios.Instagram, v => AnunciosInstagramText = v, b => AnunciosInstagramBadge = b);
    }

    private static void ApplyChannel(
        CanalAnuncioResumo channel,
        Action<string> setValue,
        Action<string> setBadge)
    {
        var active =
            string.Equals(channel.Status, "ativo", StringComparison.OrdinalIgnoreCase) &&
            channel.Quantidade.HasValue;

        if (active)
        {
            setValue(channel.Quantidade!.Value.ToString("N0", TimeService.PtBr));
            setBadge("ATIVO");
        }
        else
        {
            setValue("—");
            setBadge("EM BREVE");
        }
    }

    private static SolidColorBrush CreateFrozenBrush(string hex)
    {
        var color = (Color)ColorConverter.ConvertFromString(hex);
        var brush = new SolidColorBrush(color);
        brush.Freeze();
        return brush;
    }

    private void SetField<T>(ref T field, T value, [CallerMemberName] string? propertyName = null)
    {
        if (Equals(field, value)) return;
        field = value;
        PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(propertyName));
    }

    public void Dispose()
    {
        _clockTimer.Stop();
        _refreshTimer.Stop();
        _feedbackTimer.Stop();
        _cts.Cancel();
        _cts.Dispose();
        _refreshLock.Dispose();
        _metricsService.Dispose();
    }
}
