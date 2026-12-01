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
/// Item de atalho preparado para exibição no lançador com ícone vetorial consistente.
/// </summary>
public sealed class LauncherShortcutItem
{
    public LauncherShortcutItem(LauncherShortcutConfig config, Geometry? iconGeometry)
    {
        Config = config;
        IconGeometry = iconGeometry;
    }

    public LauncherShortcutConfig Config { get; }

    public string Nome => Config.Nome;

    public string Descricao => string.IsNullOrWhiteSpace(Config.Descricao) ? Config.Nome : Config.Descricao!;

    public Geometry? IconGeometry { get; }
}

/// <summary>
/// Estado observável da tela principal do Painel de controle Garagem.
/// Nunca exibe ou registra tokens, placas, clientes ou preços de compra.
/// </summary>
public sealed class MainViewModel : INotifyPropertyChanged, IDisposable
{
    private static readonly SolidColorBrush RedAccentBrush = CreateFrozenBrush("#E8181C");
    private static readonly SolidColorBrush RedSoftBgBrush = CreateFrozenBrush("#2A1114");
    private static readonly SolidColorBrush RedBorderBrush = CreateFrozenBrush("#6A1B1E");
    private static readonly SolidColorBrush GreenDotBrush = CreateFrozenBrush("#22C55E");
    private static readonly SolidColorBrush GreenSoftBgBrush = CreateFrozenBrush("#102418");
    private static readonly SolidColorBrush GreenBorderBrush = CreateFrozenBrush("#1E4E31");
    private static readonly SolidColorBrush NeutralBgBrush = CreateFrozenBrush("#191920");
    private static readonly SolidColorBrush NeutralBorderBrush = CreateFrozenBrush("#2E2E3A");
    private static readonly SolidColorBrush CreamBrush = CreateFrozenBrush("#F7F5F2");
    private static readonly SolidColorBrush MutedBrush = CreateFrozenBrush("#A6A6B2");
    private static readonly SolidColorBrush SubtleBrush = CreateFrozenBrush("#727280");
    private static readonly SolidColorBrush ToastOkBgBrush = CreateFrozenBrush("#181A22");
    private static readonly SolidColorBrush ToastOkBorderBrush = CreateFrozenBrush("#343848");
    private static readonly SolidColorBrush ToastWarnBgBrush = CreateFrozenBrush("#2A1215");
    private static readonly SolidColorBrush ToastWarnBorderBrush = CreateFrozenBrush("#8C1E22");

    private readonly PainelConfig _config;
    private readonly MetricsService _metricsService;
    private readonly DispatcherTimer _refreshTimer;
    private readonly DispatcherTimer _clockTimer;
    private readonly DispatcherTimer _feedbackTimer;
    private readonly SemaphoreSlim _refreshLock = new(1, 1);
    private readonly CancellationTokenSource _cts = new();

    private bool _hasInitialPayload;
    private bool _isOffline;
    private bool _isStatusPulseActive;

    private string _clockText = string.Empty;
    private string _clockTimeText = "--:--";
    private string _clockDateText = string.Empty;
    private string _modeBadgeText = "MODO DEMO";
    private Brush _modeDotBrush = RedAccentBrush;
    private Brush _modeBadgeBackground = NeutralBgBrush;
    private Brush _modeBadgeBorder = NeutralBorderBrush;
    private Visibility _offlineBannerVisibility = Visibility.Collapsed;
    private string _offlineBannerText = string.Empty;

    private string _anunciadosNoSiteText = "—";
    private string _estoqueTotalText = "—";
    private string _estoquePropriosText = "Próprios: —";
    private string _estoqueConsignadosText = "Consignados: —";
    private GridLength _estoquePropriosRatio = new(1, GridUnitType.Star);
    private GridLength _estoqueConsignadosRatio = new(0, GridUnitType.Star);
    private Visibility _estoqueBarVisibility = Visibility.Collapsed;

    private string _valorVendaEstoqueText = "—";
    private string _valorVendaEstoqueNumeroText = "—";
    private Visibility _valorVendaPrefixoVisibility = Visibility.Collapsed;

    private string _vendasMesQuantidadeText = "—";
    private string _vendasMesUnidadeText = "vendas";
    private string _vendasMesValorText = "—";
    private string _vendasMesReferenciaText = string.Empty;

    private string _emPreparacaoTotalText = "—";
    private string _emPreparacaoProntosText = "Prontos: —";
    private string _emPreparacaoEmPreparoText = "Em preparo: —";
    private GridLength _preparacaoProntosRatio = new(1, GridUnitType.Star);
    private GridLength _preparacaoEmPreparoRatio = new(0, GridUnitType.Star);
    private Visibility _preparacaoBarVisibility = Visibility.Collapsed;

    private string _reservadosText = "—";
    private string _paradosMais30DiasText = "—";
    private Brush _paradosAccentBrush = NeutralBorderBrush;

    private string _whatsappValorText = "—";
    private string _whatsappStatusBadge = "EM BREVE";
    private string _whatsappSubtitulo = "Leitura segura sem dados de clientes";
    private Brush _whatsappValorBrush = MutedBrush;
    private Brush _whatsappBadgeBackground = NeutralBgBrush;
    private Brush _whatsappBadgeBorder = NeutralBorderBrush;
    private Brush _whatsappBadgeForeground = MutedBrush;
    private Visibility _whatsappActiveVisibility = Visibility.Collapsed;
    private Visibility _whatsappSoonVisibility = Visibility.Visible;

    private string _anunciosSiteText = "—";
    private string _anunciosFacebookText = "—";
    private string _anunciosFacebookBadge = "EM BREVE";
    private Brush _anunciosFacebookValueBrush = SubtleBrush;
    private string _anunciosOlxText = "—";
    private string _anunciosOlxBadge = "EM BREVE";
    private Brush _anunciosOlxValueBrush = SubtleBrush;
    private string _anunciosInstagramText = "—";
    private string _anunciosInstagramBadge = "EM BREVE";
    private Brush _anunciosInstagramValueBrush = SubtleBrush;

    private string _lastUpdatedText = "Última atualização: aguardando leitura";
    private string _footerNoteText = "Modo demonstração (dados fictícios)";
    private string _launcherFeedbackText = string.Empty;
    private Visibility _launcherFeedbackVisibility = Visibility.Collapsed;
    private Brush _launcherFeedbackBackground = ToastOkBgBrush;
    private Brush _launcherFeedbackBorder = ToastOkBorderBrush;
    private bool _isRefreshing;
    private string _refreshButtonText = "Atualizar";

    public MainViewModel(PainelConfig config)
    {
        _config = config;
        _metricsService = new MetricsService(config);

        Shortcuts = new ObservableCollection<LauncherShortcutItem>();
        foreach (var shortcut in config.Atalhos)
        {
            Shortcuts.Add(new LauncherShortcutItem(shortcut, ResolveShortcutIcon(shortcut)));
        }

        UpdateClock();
        _vendasMesReferenciaText = TimeService.FormatMonthReference(null, TimeService.NowSaoPaulo());

        // Tick de 1s garante virada de minuto exata e custo quase zero (só notifica quando o texto muda).
        _clockTimer = new DispatcherTimer
        {
            Interval = TimeSpan.FromSeconds(1)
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

    /// <summary>
    /// Disparado apenas quando um indicador muda após a carga inicial (para micro-animação suave).
    /// </summary>
    public event Action<string>? MetricValueChanged;

    /// <summary>
    /// Disparado quando o painel entra ou sai do estado offline.
    /// </summary>
    public event Action<bool>? OfflineStateChanged;

    /// <summary>
    /// Disparado quando uma notificação do lançador é exibida.
    /// </summary>
    public event Action? LauncherFeedbackShown;

    public ObservableCollection<LauncherShortcutItem> Shortcuts { get; }

    public bool MinimizeOnAppLaunch => _config.MinimizarAoAbrirApp;

    public bool IsOffline
    {
        get => _isOffline;
        private set => SetField(ref _isOffline, value);
    }

    public bool IsStatusPulseActive
    {
        get => _isStatusPulseActive;
        private set => SetField(ref _isStatusPulseActive, value);
    }

    public string ClockText
    {
        get => _clockText;
        private set => SetField(ref _clockText, value);
    }

    public string ClockTimeText
    {
        get => _clockTimeText;
        private set => SetField(ref _clockTimeText, value);
    }

    public string ClockDateText
    {
        get => _clockDateText;
        private set => SetField(ref _clockDateText, value);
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
        private set => SetMetricField(ref _anunciadosNoSiteText, value);
    }

    public string EstoqueTotalText
    {
        get => _estoqueTotalText;
        private set => SetMetricField(ref _estoqueTotalText, value);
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

    public GridLength EstoquePropriosRatio
    {
        get => _estoquePropriosRatio;
        private set => SetField(ref _estoquePropriosRatio, value);
    }

    public GridLength EstoqueConsignadosRatio
    {
        get => _estoqueConsignadosRatio;
        private set => SetField(ref _estoqueConsignadosRatio, value);
    }

    public Visibility EstoqueBarVisibility
    {
        get => _estoqueBarVisibility;
        private set => SetField(ref _estoqueBarVisibility, value);
    }

    public string ValorVendaEstoqueText
    {
        get => _valorVendaEstoqueText;
        private set => SetField(ref _valorVendaEstoqueText, value);
    }

    public string ValorVendaEstoqueNumeroText
    {
        get => _valorVendaEstoqueNumeroText;
        private set => SetMetricField(ref _valorVendaEstoqueNumeroText, value);
    }

    public Visibility ValorVendaPrefixoVisibility
    {
        get => _valorVendaPrefixoVisibility;
        private set => SetField(ref _valorVendaPrefixoVisibility, value);
    }

    public string VendasMesQuantidadeText
    {
        get => _vendasMesQuantidadeText;
        private set => SetMetricField(ref _vendasMesQuantidadeText, value);
    }

    public string VendasMesUnidadeText
    {
        get => _vendasMesUnidadeText;
        private set => SetField(ref _vendasMesUnidadeText, value);
    }

    public string VendasMesValorText
    {
        get => _vendasMesValorText;
        private set => SetMetricField(ref _vendasMesValorText, value);
    }

    public string VendasMesReferenciaText
    {
        get => _vendasMesReferenciaText;
        private set => SetField(ref _vendasMesReferenciaText, value);
    }

    public string EmPreparacaoTotalText
    {
        get => _emPreparacaoTotalText;
        private set => SetMetricField(ref _emPreparacaoTotalText, value);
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

    public GridLength PreparacaoProntosRatio
    {
        get => _preparacaoProntosRatio;
        private set => SetField(ref _preparacaoProntosRatio, value);
    }

    public GridLength PreparacaoEmPreparoRatio
    {
        get => _preparacaoEmPreparoRatio;
        private set => SetField(ref _preparacaoEmPreparoRatio, value);
    }

    public Visibility PreparacaoBarVisibility
    {
        get => _preparacaoBarVisibility;
        private set => SetField(ref _preparacaoBarVisibility, value);
    }

    public string ReservadosText
    {
        get => _reservadosText;
        private set => SetMetricField(ref _reservadosText, value);
    }

    public string ParadosMais30DiasText
    {
        get => _paradosMais30DiasText;
        private set => SetMetricField(ref _paradosMais30DiasText, value);
    }

    public Brush ParadosAccentBrush
    {
        get => _paradosAccentBrush;
        private set => SetField(ref _paradosAccentBrush, value);
    }

    public string WhatsappValorText
    {
        get => _whatsappValorText;
        private set => SetMetricField(ref _whatsappValorText, value);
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

    public Brush WhatsappBadgeBackground
    {
        get => _whatsappBadgeBackground;
        private set => SetField(ref _whatsappBadgeBackground, value);
    }

    public Brush WhatsappBadgeBorder
    {
        get => _whatsappBadgeBorder;
        private set => SetField(ref _whatsappBadgeBorder, value);
    }

    public Brush WhatsappBadgeForeground
    {
        get => _whatsappBadgeForeground;
        private set => SetField(ref _whatsappBadgeForeground, value);
    }

    public Visibility WhatsappActiveVisibility
    {
        get => _whatsappActiveVisibility;
        private set => SetField(ref _whatsappActiveVisibility, value);
    }

    public Visibility WhatsappSoonVisibility
    {
        get => _whatsappSoonVisibility;
        private set => SetField(ref _whatsappSoonVisibility, value);
    }

    public string AnunciosSiteText
    {
        get => _anunciosSiteText;
        private set => SetMetricField(ref _anunciosSiteText, value);
    }

    public string AnunciosFacebookText
    {
        get => _anunciosFacebookText;
        private set => SetMetricField(ref _anunciosFacebookText, value);
    }

    public string AnunciosFacebookBadge
    {
        get => _anunciosFacebookBadge;
        private set => SetField(ref _anunciosFacebookBadge, value);
    }

    public Brush AnunciosFacebookValueBrush
    {
        get => _anunciosFacebookValueBrush;
        private set => SetField(ref _anunciosFacebookValueBrush, value);
    }

    public string AnunciosOlxText
    {
        get => _anunciosOlxText;
        private set => SetMetricField(ref _anunciosOlxText, value);
    }

    public string AnunciosOlxBadge
    {
        get => _anunciosOlxBadge;
        private set => SetField(ref _anunciosOlxBadge, value);
    }

    public Brush AnunciosOlxValueBrush
    {
        get => _anunciosOlxValueBrush;
        private set => SetField(ref _anunciosOlxValueBrush, value);
    }

    public string AnunciosInstagramText
    {
        get => _anunciosInstagramText;
        private set => SetMetricField(ref _anunciosInstagramText, value);
    }

    public string AnunciosInstagramBadge
    {
        get => _anunciosInstagramBadge;
        private set => SetField(ref _anunciosInstagramBadge, value);
    }

    public Brush AnunciosInstagramValueBrush
    {
        get => _anunciosInstagramValueBrush;
        private set => SetField(ref _anunciosInstagramValueBrush, value);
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

    public Brush LauncherFeedbackBackground
    {
        get => _launcherFeedbackBackground;
        private set => SetField(ref _launcherFeedbackBackground, value);
    }

    public Brush LauncherFeedbackBorder
    {
        get => _launcherFeedbackBorder;
        private set => SetField(ref _launcherFeedbackBorder, value);
    }

    public bool IsRefreshing
    {
        get => _isRefreshing;
        private set
        {
            if (SetField(ref _isRefreshing, value))
            {
                RefreshButtonText = value ? "Atualizando" : "Atualizar";
            }
        }
    }

    public string RefreshButtonText
    {
        get => _refreshButtonText;
        private set => SetField(ref _refreshButtonText, value);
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

    public void ShowLauncherFeedback(string message, bool isError = false)
    {
        if (string.IsNullOrWhiteSpace(message)) return;
        LauncherFeedbackBackground = isError ? ToastWarnBgBrush : ToastOkBgBrush;
        LauncherFeedbackBorder = isError ? ToastWarnBorderBrush : ToastOkBorderBrush;
        LauncherFeedbackText = message;
        LauncherFeedbackVisibility = Visibility.Visible;
        LauncherFeedbackShown?.Invoke();
        _feedbackTimer.Stop();
        _feedbackTimer.Start();
    }

    private void UpdateClock()
    {
        var now = TimeService.NowSaoPaulo();
        ClockTimeText = TimeService.FormatClockTime(now);
        ClockDateText = TimeService.FormatClockDate(now);
        ClockText = TimeService.FormatHeaderClock(now);
    }

    private void ApplyResult(MetricsFetchResult result)
    {
        if (result.Payload != null)
        {
            ApplyPayload(result.Payload);
            _hasInitialPayload = true;
        }

        var wasOffline = IsOffline;

        if (result.IsOffline)
        {
            IsOffline = true;
            IsStatusPulseActive = true;
            ModeBadgeText = "OFFLINE";
            ModeDotBrush = RedAccentBrush;
            ModeBadgeBackground = RedSoftBgBrush;
            ModeBadgeBorder = RedBorderBrush;

            var lastTime = TimeService.FormatUpdatedAt(result.LastUpdatedAt);
            OfflineBannerText = result.Payload != null
                ? $"{result.StatusNote} Mantendo últimos números de {lastTime} (Brasília)."
                : $"{result.StatusNote} Aguardando primeira conexão com a loja.";
            OfflineBannerVisibility = Visibility.Visible;
        }
        else if (result.IsDemo)
        {
            IsOffline = false;
            IsStatusPulseActive = false;
            ModeBadgeText = "MODO DEMO";
            ModeDotBrush = RedAccentBrush;
            ModeBadgeBackground = NeutralBgBrush;
            ModeBadgeBorder = NeutralBorderBrush;
            OfflineBannerVisibility = Visibility.Collapsed;
            OfflineBannerText = string.Empty;
        }
        else
        {
            IsOffline = false;
            IsStatusPulseActive = true;
            ModeBadgeText = "AO VIVO";
            ModeDotBrush = GreenDotBrush;
            ModeBadgeBackground = GreenSoftBgBrush;
            ModeBadgeBorder = GreenBorderBrush;
            OfflineBannerVisibility = Visibility.Collapsed;
            OfflineBannerText = string.Empty;
        }

        if (wasOffline != IsOffline)
        {
            OfflineStateChanged?.Invoke(IsOffline);
        }

        if (result.IsDemo)
        {
            LastUpdatedText = result.LastUpdatedAt.HasValue
                ? $"Referência do demo: {TimeService.FormatUpdatedAt(result.LastUpdatedAt)} (Brasília)"
                : "Referência do demo: dados fictícios";
        }
        else
        {
            LastUpdatedText = result.LastUpdatedAt.HasValue
                ? $"Última atualização: {TimeService.FormatUpdatedAt(result.LastUpdatedAt)} (Brasília)"
                : "Última atualização: aguardando primeira leitura";
        }

        FooterNoteText = result.StatusNote;
    }

    private void ApplyPayload(PainelMetricsPayload payload)
    {
        var nowSp = TimeService.NowSaoPaulo();

        AnunciadosNoSiteText = payload.AnunciadosNoSite.ToString("N0", TimeService.PtBr);
        EstoqueTotalText = payload.Estoque.Total.ToString("N0", TimeService.PtBr);
        EstoquePropriosText = $"{payload.Estoque.Proprios.ToString("N0", TimeService.PtBr)} próprios";
        EstoqueConsignadosText = $"{payload.Estoque.Consignados.ToString("N0", TimeService.PtBr)} consignados";

        var estoqueSum = Math.Max(0, payload.Estoque.Proprios) + Math.Max(0, payload.Estoque.Consignados);
        if (estoqueSum > 0)
        {
            EstoquePropriosRatio = new GridLength(Math.Max(0, payload.Estoque.Proprios), GridUnitType.Star);
            EstoqueConsignadosRatio = new GridLength(Math.Max(0, payload.Estoque.Consignados), GridUnitType.Star);
            EstoqueBarVisibility = Visibility.Visible;
        }
        else
        {
            EstoquePropriosRatio = new GridLength(1, GridUnitType.Star);
            EstoqueConsignadosRatio = new GridLength(0, GridUnitType.Star);
            EstoqueBarVisibility = Visibility.Collapsed;
        }

        ValorVendaEstoqueText = TimeService.FormatCurrencyBrl(payload.ValorVendaEstoque);
        ValorVendaEstoqueNumeroText = TimeService.FormatCurrencyNumber(payload.ValorVendaEstoque);
        ValorVendaPrefixoVisibility = Visibility.Visible;

        VendasMesQuantidadeText = payload.VendasNoMes.Quantidade.ToString("N0", TimeService.PtBr);
        VendasMesUnidadeText = payload.VendasNoMes.Quantidade == 1 ? "venda" : "vendas";
        VendasMesValorText = TimeService.FormatCurrencyBrl(payload.VendasNoMes.ValorTotal);
        VendasMesReferenciaText = TimeService.FormatMonthReference(payload.VendasNoMes.MesReferencia, nowSp);

        EmPreparacaoTotalText = payload.EmPreparacao.Total.ToString("N0", TimeService.PtBr);
        EmPreparacaoProntosText = $"{payload.EmPreparacao.Prontos.ToString("N0", TimeService.PtBr)} prontos";
        EmPreparacaoEmPreparoText = $"{payload.EmPreparacao.EmPreparo.ToString("N0", TimeService.PtBr)} em preparo";

        var prepSum = Math.Max(0, payload.EmPreparacao.Prontos) + Math.Max(0, payload.EmPreparacao.EmPreparo);
        if (prepSum > 0)
        {
            PreparacaoProntosRatio = new GridLength(Math.Max(0, payload.EmPreparacao.Prontos), GridUnitType.Star);
            PreparacaoEmPreparoRatio = new GridLength(Math.Max(0, payload.EmPreparacao.EmPreparo), GridUnitType.Star);
            PreparacaoBarVisibility = Visibility.Visible;
        }
        else
        {
            PreparacaoProntosRatio = new GridLength(1, GridUnitType.Star);
            PreparacaoEmPreparoRatio = new GridLength(0, GridUnitType.Star);
            PreparacaoBarVisibility = Visibility.Collapsed;
        }

        ReservadosText = payload.Reservados.ToString("N0", TimeService.PtBr);
        ParadosMais30DiasText = payload.ParadosMais30Dias.ToString("N0", TimeService.PtBr);
        ParadosAccentBrush = payload.ParadosMais30Dias > 0 ? RedAccentBrush : NeutralBorderBrush;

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
            WhatsappBadgeBackground = RedSoftBgBrush;
            WhatsappBadgeBorder = RedBorderBrush;
            WhatsappBadgeForeground = CreamBrush;
            WhatsappActiveVisibility = Visibility.Visible;
            WhatsappSoonVisibility = Visibility.Collapsed;
        }
        else
        {
            WhatsappValorText = "—";
            WhatsappStatusBadge = "EM BREVE";
            WhatsappSubtitulo = "Leitura segura sem dados de clientes";
            WhatsappValorBrush = MutedBrush;
            WhatsappBadgeBackground = NeutralBgBrush;
            WhatsappBadgeBorder = NeutralBorderBrush;
            WhatsappBadgeForeground = MutedBrush;
            WhatsappActiveVisibility = Visibility.Collapsed;
            WhatsappSoonVisibility = Visibility.Visible;
        }

        var siteCount = payload.Anuncios.Site.Quantidade ?? payload.AnunciadosNoSite;
        AnunciosSiteText = siteCount.ToString("N0", TimeService.PtBr);

        ApplyChannel(
            payload.Anuncios.Facebook,
            v => AnunciosFacebookText = v,
            b => AnunciosFacebookBadge = b,
            br => AnunciosFacebookValueBrush = br);
        ApplyChannel(
            payload.Anuncios.Olx,
            v => AnunciosOlxText = v,
            b => AnunciosOlxBadge = b,
            br => AnunciosOlxValueBrush = br);
        ApplyChannel(
            payload.Anuncios.Instagram,
            v => AnunciosInstagramText = v,
            b => AnunciosInstagramBadge = b,
            br => AnunciosInstagramValueBrush = br);
    }

    private static void ApplyChannel(
        CanalAnuncioResumo channel,
        Action<string> setValue,
        Action<string> setBadge,
        Action<Brush> setBrush)
    {
        var active =
            string.Equals(channel.Status, "ativo", StringComparison.OrdinalIgnoreCase) &&
            channel.Quantidade.HasValue;

        if (active)
        {
            setValue(channel.Quantidade!.Value.ToString("N0", TimeService.PtBr));
            setBadge("ATIVO");
            setBrush(CreamBrush);
        }
        else
        {
            setValue("—");
            setBadge("EM BREVE");
            setBrush(SubtleBrush);
        }
    }

    private static Geometry? ResolveShortcutIcon(LauncherShortcutConfig shortcut)
    {
        var key = "IconAppGeometry";
        var name = (shortcut.Nome ?? string.Empty).Trim().ToLowerInvariant();
        var cmd = (shortcut.Comando ?? string.Empty).Trim().ToLowerInvariant();

        if (name.Contains("arquivo") || name.Contains("pasta") || cmd.Contains("explorer"))
        {
            key = "IconFolderGeometry";
        }
        else if (name.Contains("edge") || name.Contains("navegador") || cmd.Contains("msedge"))
        {
            key = "IconGlobeGeometry";
        }
        else if (name.Contains("whats") || cmd.Contains("whatsapp"))
        {
            key = "IconChatGeometry";
        }
        else if (name.Contains("telegram") || cmd.Contains("telegram") || cmd.StartsWith("tg:", StringComparison.Ordinal))
        {
            key = "IconSendGeometry";
        }

        return Application.Current?.TryFindResource(key) as Geometry;
    }

    private static SolidColorBrush CreateFrozenBrush(string hex)
    {
        var color = (Color)ColorConverter.ConvertFromString(hex);
        var brush = new SolidColorBrush(color);
        brush.Freeze();
        return brush;
    }

    private bool SetField<T>(ref T field, T value, [CallerMemberName] string? propertyName = null)
    {
        if (Equals(field, value)) return false;
        field = value;
        PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(propertyName));
        return true;
    }

    private void SetMetricField(ref string field, string value, [CallerMemberName] string? propertyName = null)
    {
        if (Equals(field, value)) return;
        var shouldAnimate = _hasInitialPayload && field != "—";
        field = value;
        PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(propertyName));
        if (shouldAnimate && propertyName != null)
        {
            MetricValueChanged?.Invoke(propertyName);
        }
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
