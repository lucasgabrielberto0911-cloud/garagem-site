using System;
using System.Collections.Generic;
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
/// Barra mensal do mini gráfico de vendas (somente totais agregados, sem lista nem cliente).
/// </summary>
public sealed class MonthlySalesBarItem
{
    public string MesChave { get; init; } = string.Empty;
    public string MesAbrev { get; init; } = "—";
    public int Quantidade { get; init; }
    public string QuantidadeText { get; init; } = "0";
    public bool IsCurrentMonth { get; init; }
    public GridLength BarEmptyRatio { get; init; } = new(1, GridUnitType.Star);
    public GridLength BarFillRatio { get; init; } = new(0.1, GridUnitType.Star);
    public Brush BarBrush { get; init; } = Brushes.Gray;
    public Brush CountBrush { get; init; } = Brushes.White;
    public Brush LabelBrush { get; init; } = Brushes.Gray;
}

/// <summary>
/// Card de vitrine dos últimos carros anunciados (apenas dados públicos do site, sem placa ou PII).
/// </summary>
public sealed class RecentVehicleItem : INotifyPropertyChanged
{
    private ImageSource? _fotoSource;

    public string Id { get; init; } = string.Empty;
    public string Titulo { get; init; } = string.Empty;
    public string Subtitulo { get; init; } = string.Empty;
    public string AnoBadge { get; init; } = string.Empty;
    public Visibility AnoBadgeVisibility => string.IsNullOrWhiteSpace(AnoBadge) ? Visibility.Collapsed : Visibility.Visible;
    public string PrecoText { get; init; } = string.Empty;
    public string? FotoUrl { get; init; }
    public Geometry? SilhouetteGeometry { get; init; }
    public string CategoriaLabel { get; init; } = "VITRINE";

    public ImageSource? FotoSource
    {
        get => _fotoSource;
        set
        {
            if (ReferenceEquals(_fotoSource, value)) return;
            _fotoSource = value;
            PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(nameof(FotoSource)));
            PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(nameof(FotoVisibility)));
            PropertyChanged?.Invoke(this, new PropertyChangedEventArgs(nameof(PlaceholderVisibility)));
        }
    }

    public Visibility FotoVisibility => _fotoSource != null ? Visibility.Visible : Visibility.Collapsed;
    public Visibility PlaceholderVisibility => _fotoSource == null ? Visibility.Visible : Visibility.Collapsed;

    public event PropertyChangedEventHandler? PropertyChanged;
}

/// <summary>
/// Estado observável da tela principal do Painel de controle Garagem.
/// Nunca exibe ou registra tokens, placas, chassi, telefones, clientes ou preços de compra.
/// </summary>
public sealed class MainViewModel : INotifyPropertyChanged, IDisposable
{
    // 10 passos x 38 ms = 380 ms (~26 fps), só ativo quando algum valor realmente muda.
    private const int NumberAnimationSteps = 10;

    private static readonly SolidColorBrush RedAccentBrush = CreateFrozenBrush("#E8181C");
    private static readonly SolidColorBrush RedHaloBrush = CreateFrozenBrush("#4AE8181C");
    private static readonly SolidColorBrush RedSoftBgBrush = CreateFrozenBrush("#2E1014");
    private static readonly SolidColorBrush RedBorderBrush = CreateFrozenBrush("#A81D22");
    private static readonly SolidColorBrush ParadosAlertBorderBrush = CreateFrozenBrush("#5E1B20");
    private static readonly SolidColorBrush ParadosNormalBorderBrush = CreateFrozenBrush("#242430");
    private static readonly SolidColorBrush GreenDotBrush = CreateFrozenBrush("#22C55E");
    private static readonly SolidColorBrush GreenHaloBrush = CreateFrozenBrush("#4422C55E");
    private static readonly SolidColorBrush GreenSoftBgBrush = CreateFrozenBrush("#0E2618");
    private static readonly SolidColorBrush GreenBorderBrush = CreateFrozenBrush("#236840");
    private static readonly SolidColorBrush DemoBgBrush = CreateFrozenBrush("#1B1B25");
    private static readonly SolidColorBrush DemoBorderBrush = CreateFrozenBrush("#3B3B4D");
    private static readonly SolidColorBrush NeutralBgBrush = CreateFrozenBrush("#191921");
    private static readonly SolidColorBrush NeutralBorderBrush = CreateFrozenBrush("#323240");
    private static readonly SolidColorBrush CreamBrush = CreateFrozenBrush("#F7F5F2");
    private static readonly SolidColorBrush WhiteBrush = CreateFrozenBrush("#FFFFFF");
    private static readonly SolidColorBrush MutedBrush = CreateFrozenBrush("#B6B6C4");
    private static readonly SolidColorBrush SubtleBrush = CreateFrozenBrush("#8E8E9E");
    private static readonly SolidColorBrush ChartBarBrush = CreateFrozenBrush("#56566B");
    private static readonly SolidColorBrush ChartZeroBrush = CreateFrozenBrush("#292935");
    private static readonly SolidColorBrush ToastOkBgBrush = CreateFrozenBrush("#181A24");
    private static readonly SolidColorBrush ToastOkBorderBrush = CreateFrozenBrush("#383C50");
    private static readonly SolidColorBrush ToastWarnBgBrush = CreateFrozenBrush("#2C1216");
    private static readonly SolidColorBrush ToastWarnBorderBrush = CreateFrozenBrush("#942024");

    private sealed class NumericTransition
    {
        public required string PropertyName { get; init; }
        public required decimal StartValue { get; init; }
        public required decimal EndValue { get; init; }
        public required Func<decimal, string> Formatter { get; init; }
        public required Action<string> ApplyText { get; init; }
        public int CurrentStep { get; set; }
    }

    private readonly PainelConfig _config;
    private readonly MetricsService _metricsService;
    private readonly DispatcherTimer _refreshTimer;
    private readonly DispatcherTimer _clockTimer;
    private readonly DispatcherTimer _feedbackTimer;
    private readonly DispatcherTimer _reconnectedTimer;
    private readonly DispatcherTimer _numberAnimTimer;
    private readonly SemaphoreSlim _refreshLock = new(1, 1);
    private readonly CancellationTokenSource _cts = new();
    private readonly Dictionary<string, decimal> _lastNumericValues = new(StringComparer.Ordinal);
    private readonly Dictionary<string, NumericTransition> _activeTransitions = new(StringComparer.Ordinal);

    private bool _started;
    private bool _hasInitialPayload;
    private bool _animationsEnabled = true;
    private bool _isWindowActive = true;
    private bool _isOffline;
    private bool _isStatusPulseActive;
    private bool _isJustReconnected;
    private long _coverLoadGeneration;

    private string _clockText = string.Empty;
    private string _clockTimeText = "--:--";
    private string _clockSecondsText = ":00";
    private string _clockDateText = string.Empty;
    private string _modeBadgeText = "MODO DEMO";
    private string _modeStatusSubtitle = "Dados fictícios";
    private Brush _modeDotBrush = RedAccentBrush;
    private Brush _modeDotHaloBrush = RedHaloBrush;
    private Brush _modeBadgeBackground = DemoBgBrush;
    private Brush _modeBadgeBorder = DemoBorderBrush;
    private Brush _modeBadgeForeground = CreamBrush;
    private Visibility _offlineIconVisibility = Visibility.Collapsed;
    private Visibility _offlineBannerVisibility = Visibility.Collapsed;
    private string _offlineBannerText = string.Empty;
    private string _offlineHeadlineText = "Sem conexão com a loja — mantendo últimos números";
    private string _offlineDetailText = string.Empty;
    private string _offlineRetryButtonText = "Tentar novamente";

    private string _anunciadosNoSiteText = "—";
    private string _anunciadosNoSitePillText = "— no site";
    private string _estoqueTotalText = "—";
    private string _estoquePropriosText = "— próprios";
    private string _estoqueConsignadosText = "— consignados";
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
    private string _salesSixMonthSummaryText = "Somente totais mensais";
    private Visibility _salesChartVisibility = Visibility.Collapsed;
    private Visibility _salesChartEmptyVisibility = Visibility.Visible;

    private string _emPreparacaoTotalText = "—";
    private string _emPreparacaoEmPreparoCountText = "0";
    private string _emPreparacaoProntosCountText = "0";
    private string _emPreparacaoPostadosCountText = "0";
    private GridLength _preparacaoEmPreparoRatio = new(1, GridUnitType.Star);
    private GridLength _preparacaoProntosRatio = new(0, GridUnitType.Star);
    private GridLength _preparacaoPostadosRatio = new(0, GridUnitType.Star);
    private Visibility _preparacaoBarVisibility = Visibility.Collapsed;

    private string _reservadosText = "—";
    private string _paradosMais30DiasText = "—";
    private Brush _paradosAccentBrush = NeutralBorderBrush;
    private Brush _paradosCardBorderBrush = ParadosNormalBorderBrush;

    private Visibility _recentVehiclesVisibility = Visibility.Collapsed;
    private Visibility _recentVehiclesEmptyVisibility = Visibility.Visible;

    private string _whatsappValorText = "—";
    private string _whatsappStatusBadge = "EM BREVE";
    private Brush _whatsappValorBrush = SubtleBrush;
    private Brush _whatsappBadgeBackground = NeutralBgBrush;
    private Brush _whatsappBadgeBorder = NeutralBorderBrush;
    private Brush _whatsappBadgeForeground = SubtleBrush;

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

    public MainViewModel(PainelConfig config, MetricsService? metricsService = null)
    {
        _config = config;
        _metricsService = metricsService ?? new MetricsService(config);

        Shortcuts = new ObservableCollection<LauncherShortcutItem>();
        foreach (var shortcut in config.Atalhos)
        {
            Shortcuts.Add(new LauncherShortcutItem(shortcut, ResolveShortcutIcon(shortcut)));
        }

        MonthlySalesBars = new ObservableCollection<MonthlySalesBarItem>();
        RecentVehicles = new ObservableCollection<RecentVehicleItem>();

        UpdateClock();
        _vendasMesReferenciaText = TimeService.FormatMonthReference(null, TimeService.NowSaoPaulo());

        // Tick de 1s mantém hora e segundos em America/Sao_Paulo sem pulo e pausa ao ocultar/minimizar.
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

        _reconnectedTimer = new DispatcherTimer
        {
            Interval = TimeSpan.FromSeconds(5)
        };
        _reconnectedTimer.Tick += (_, _) =>
        {
            _reconnectedTimer.Stop();
            _isJustReconnected = false;
            if (!IsOffline && _config.IsLiveMode)
            {
                ModeStatusSubtitle = "Conectado";
            }
        };

        // Timer único e parado por padrão (~26 fps, 10 passos = 380 ms) que só roda quando um número muda.
        _numberAnimTimer = new DispatcherTimer(DispatcherPriority.Background)
        {
            Interval = TimeSpan.FromMilliseconds(38)
        };
        _numberAnimTimer.Tick += OnNumberAnimationTick;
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
    /// Disparado quando os dados do gráfico de 6 meses mudam após a carga inicial.
    /// </summary>
    public event Action? SalesChartChanged;

    /// <summary>
    /// Disparado quando a faixa dos últimos anunciados muda após a carga inicial.
    /// </summary>
    public event Action? RecentVehiclesChanged;

    /// <summary>
    /// Disparado quando uma notificação do lançador é exibida.
    /// </summary>
    public event Action? LauncherFeedbackShown;

    public ObservableCollection<LauncherShortcutItem> Shortcuts { get; }

    public ObservableCollection<MonthlySalesBarItem> MonthlySalesBars { get; }

    public ObservableCollection<RecentVehicleItem> RecentVehicles { get; }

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

    public string ClockSecondsText
    {
        get => _clockSecondsText;
        private set => SetField(ref _clockSecondsText, value);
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

    public string ModeStatusSubtitle
    {
        get => _modeStatusSubtitle;
        private set => SetField(ref _modeStatusSubtitle, value);
    }

    public Brush ModeDotBrush
    {
        get => _modeDotBrush;
        private set => SetField(ref _modeDotBrush, value);
    }

    public Brush ModeDotHaloBrush
    {
        get => _modeDotHaloBrush;
        private set => SetField(ref _modeDotHaloBrush, value);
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

    public Brush ModeBadgeForeground
    {
        get => _modeBadgeForeground;
        private set => SetField(ref _modeBadgeForeground, value);
    }

    public Visibility OfflineIconVisibility
    {
        get => _offlineIconVisibility;
        private set => SetField(ref _offlineIconVisibility, value);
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

    public string OfflineHeadlineText
    {
        get => _offlineHeadlineText;
        private set => SetField(ref _offlineHeadlineText, value);
    }

    public string OfflineDetailText
    {
        get => _offlineDetailText;
        private set => SetField(ref _offlineDetailText, value);
    }

    public string OfflineRetryButtonText
    {
        get => _offlineRetryButtonText;
        private set => SetField(ref _offlineRetryButtonText, value);
    }

    public string AnunciadosNoSiteText
    {
        get => _anunciadosNoSiteText;
        private set => SetField(ref _anunciadosNoSiteText, value);
    }

    public string AnunciadosNoSitePillText
    {
        get => _anunciadosNoSitePillText;
        private set => SetField(ref _anunciadosNoSitePillText, value);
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
        private set => SetField(ref _valorVendaEstoqueNumeroText, value);
    }

    public Visibility ValorVendaPrefixoVisibility
    {
        get => _valorVendaPrefixoVisibility;
        private set => SetField(ref _valorVendaPrefixoVisibility, value);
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

    public string SalesSixMonthSummaryText
    {
        get => _salesSixMonthSummaryText;
        private set => SetField(ref _salesSixMonthSummaryText, value);
    }

    public Visibility SalesChartVisibility
    {
        get => _salesChartVisibility;
        private set => SetField(ref _salesChartVisibility, value);
    }

    public Visibility SalesChartEmptyVisibility
    {
        get => _salesChartEmptyVisibility;
        private set => SetField(ref _salesChartEmptyVisibility, value);
    }

    public string EmPreparacaoTotalText
    {
        get => _emPreparacaoTotalText;
        private set => SetField(ref _emPreparacaoTotalText, value);
    }

    public string EmPreparacaoEmPreparoCountText
    {
        get => _emPreparacaoEmPreparoCountText;
        private set => SetField(ref _emPreparacaoEmPreparoCountText, value);
    }

    public string EmPreparacaoProntosCountText
    {
        get => _emPreparacaoProntosCountText;
        private set => SetField(ref _emPreparacaoProntosCountText, value);
    }

    public string EmPreparacaoPostadosCountText
    {
        get => _emPreparacaoPostadosCountText;
        private set => SetField(ref _emPreparacaoPostadosCountText, value);
    }

    public GridLength PreparacaoEmPreparoRatio
    {
        get => _preparacaoEmPreparoRatio;
        private set => SetField(ref _preparacaoEmPreparoRatio, value);
    }

    public GridLength PreparacaoProntosRatio
    {
        get => _preparacaoProntosRatio;
        private set => SetField(ref _preparacaoProntosRatio, value);
    }

    public GridLength PreparacaoPostadosRatio
    {
        get => _preparacaoPostadosRatio;
        private set => SetField(ref _preparacaoPostadosRatio, value);
    }

    public Visibility PreparacaoBarVisibility
    {
        get => _preparacaoBarVisibility;
        private set => SetField(ref _preparacaoBarVisibility, value);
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

    public Brush ParadosAccentBrush
    {
        get => _paradosAccentBrush;
        private set => SetField(ref _paradosAccentBrush, value);
    }

    public Brush ParadosCardBorderBrush
    {
        get => _paradosCardBorderBrush;
        private set => SetField(ref _paradosCardBorderBrush, value);
    }

    public Visibility RecentVehiclesVisibility
    {
        get => _recentVehiclesVisibility;
        private set => SetField(ref _recentVehiclesVisibility, value);
    }

    public Visibility RecentVehiclesEmptyVisibility
    {
        get => _recentVehiclesEmptyVisibility;
        private set => SetField(ref _recentVehiclesEmptyVisibility, value);
    }

    public string WhatsappValorText
    {
        get => _whatsappValorText;
        private set => SetMetricStringField(ref _whatsappValorText, value);
    }

    public string WhatsappStatusBadge
    {
        get => _whatsappStatusBadge;
        private set => SetField(ref _whatsappStatusBadge, value);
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

    public string AnunciosSiteText
    {
        get => _anunciosSiteText;
        private set => SetField(ref _anunciosSiteText, value);
    }

    public string AnunciosFacebookText
    {
        get => _anunciosFacebookText;
        private set => SetMetricStringField(ref _anunciosFacebookText, value);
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
        private set => SetMetricStringField(ref _anunciosOlxText, value);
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
        private set => SetMetricStringField(ref _anunciosInstagramText, value);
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
                OfflineRetryButtonText = value ? "Tentando..." : "Tentar novamente";
                if (IsOffline)
                {
                    ModeStatusSubtitle = value ? "Reconectando..." : "Sem conexão";
                }
            }
        }
    }

    public string RefreshButtonText
    {
        get => _refreshButtonText;
        private set => SetField(ref _refreshButtonText, value);
    }

    /// <summary>
    /// Pausa ou retoma a contagem animada de números conforme a janela está visível/minimizada ou em economia de energia.
    /// Ao pausar, finaliza imediatamente para o valor exato e desliga o timer.
    /// </summary>
    public void SetAnimationsEnabled(bool enabled)
    {
        _animationsEnabled = enabled;
        if (!enabled)
        {
            FlushNumericAnimations();
        }
    }

    /// <summary>
    /// Controla o relógio e as animações de forma independente:
    /// janela minimizada/oculta pausa também o relógio; economia de energia pausa apenas animações.
    /// </summary>
    public void SetWindowActivity(bool isWindowActive, bool animationsEnabled)
    {
        _isWindowActive = isWindowActive;
        SetAnimationsEnabled(animationsEnabled);

        if (!_started)
        {
            return;
        }

        if (_isWindowActive)
        {
            UpdateClock();
            if (!_clockTimer.IsEnabled)
            {
                _clockTimer.Start();
            }
        }
        else if (_clockTimer.IsEnabled)
        {
            _clockTimer.Stop();
        }
    }

    public void Start()
    {
        _started = true;
        UpdateClock();
        if (_isWindowActive)
        {
            _clockTimer.Start();
        }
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
        ClockSecondsText = TimeService.FormatClockSeconds(now);
        ClockDateText = TimeService.FormatClockDate(now);
        ClockText = TimeService.FormatHeaderClock(now);
    }

    private void ApplyResult(MetricsFetchResult result)
    {
        // Quando fica offline já tendo dados em tela, preserva os últimos valores sem redesenhar nem piscar.
        if (result.Payload != null && (!result.IsOffline || !_hasInitialPayload))
        {
            ApplyPayload(result.Payload, isDemo: result.IsDemo || _config.SimularOfflineDemo);
            _hasInitialPayload = true;
        }

        var wasOffline = IsOffline;
        var refreshSeconds = _config.GetClampedRefreshSeconds();

        if (result.IsOffline)
        {
            _reconnectedTimer.Stop();
            _isJustReconnected = false;

            IsOffline = true;
            IsStatusPulseActive = true;
            ModeBadgeText = "OFFLINE";
            ModeStatusSubtitle = IsRefreshing ? "Reconectando..." : "Sem conexão";
            ModeDotBrush = RedAccentBrush;
            ModeDotHaloBrush = RedHaloBrush;
            ModeBadgeBackground = RedSoftBgBrush;
            ModeBadgeBorder = RedBorderBrush;
            ModeBadgeForeground = WhiteBrush;
            OfflineIconVisibility = Visibility.Visible;

            var hasValues = result.Payload != null || _hasInitialPayload;
            var lastTime = TimeService.FormatUpdatedAt(result.LastUpdatedAt);

            OfflineHeadlineText = hasValues
                ? "Sem conexão com a loja — mantendo os últimos números"
                : "Sem conexão com a loja — aguardando a primeira leitura";

            OfflineDetailText = hasValues && result.LastUpdatedAt.HasValue
                ? $"{result.StatusNote} Última atualização boa: {lastTime} (Brasília) · Nova tentativa automática a cada {refreshSeconds}s."
                : $"{result.StatusNote} Nova tentativa automática a cada {refreshSeconds}s.";

            OfflineBannerText = $"{OfflineHeadlineText} · {OfflineDetailText}";
            OfflineBannerVisibility = Visibility.Visible;
        }
        else if (result.IsDemo)
        {
            _reconnectedTimer.Stop();
            _isJustReconnected = false;

            IsOffline = false;
            IsStatusPulseActive = false;
            ModeBadgeText = "MODO DEMO";
            ModeStatusSubtitle = "Dados fictícios";
            ModeDotBrush = RedAccentBrush;
            ModeDotHaloBrush = RedHaloBrush;
            ModeBadgeBackground = DemoBgBrush;
            ModeBadgeBorder = DemoBorderBrush;
            ModeBadgeForeground = CreamBrush;
            OfflineIconVisibility = Visibility.Collapsed;
            OfflineBannerVisibility = Visibility.Collapsed;
            OfflineBannerText = string.Empty;
        }
        else
        {
            IsOffline = false;
            IsStatusPulseActive = true;
            ModeBadgeText = "AO VIVO";
            if (wasOffline)
            {
                _isJustReconnected = true;
                ModeStatusSubtitle = "Reconectado";
                _reconnectedTimer.Stop();
                _reconnectedTimer.Start();
            }
            else if (!_isJustReconnected)
            {
                ModeStatusSubtitle = "Conectado";
            }
            ModeDotBrush = GreenDotBrush;
            ModeDotHaloBrush = GreenHaloBrush;
            ModeBadgeBackground = GreenSoftBgBrush;
            ModeBadgeBorder = GreenBorderBrush;
            ModeBadgeForeground = CreamBrush;
            OfflineIconVisibility = Visibility.Collapsed;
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
        else if (result.IsOffline)
        {
            LastUpdatedText = result.LastUpdatedAt.HasValue
                ? $"Última atualização boa: {TimeService.FormatUpdatedAt(result.LastUpdatedAt)} (Brasília)"
                : "Última atualização boa: aguardando primeira conexão";
        }
        else
        {
            LastUpdatedText = result.LastUpdatedAt.HasValue
                ? $"Última atualização: {TimeService.FormatUpdatedAt(result.LastUpdatedAt)} (Brasília)"
                : "Última atualização: aguardando primeira leitura";
        }

        FooterNoteText = result.IsOffline
            ? $"{result.StatusNote} Nova tentativa automática a cada {refreshSeconds}s"
            : result.StatusNote;
    }

    private void ApplyPayload(PainelMetricsPayload payload, bool isDemo)
    {
        var nowSp = TimeService.NowSaoPaulo();

        UpdateAnimatedInt(
            nameof(AnunciadosNoSiteText),
            payload.AnunciadosNoSite,
            text =>
            {
                AnunciadosNoSiteText = text;
                AnunciadosNoSitePillText = $"{text} no site";
            });

        UpdateAnimatedInt(
            nameof(EstoqueTotalText),
            payload.Estoque.Total,
            text => EstoqueTotalText = text);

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
        UpdateAnimatedDecimal(
            nameof(ValorVendaEstoqueNumeroText),
            payload.ValorVendaEstoque,
            TimeService.FormatCurrencyNumber,
            text => ValorVendaEstoqueNumeroText = text);
        ValorVendaPrefixoVisibility = Visibility.Visible;

        UpdateAnimatedInt(
            nameof(VendasMesQuantidadeText),
            payload.VendasNoMes.Quantidade,
            text => VendasMesQuantidadeText = text);
        VendasMesUnidadeText = payload.VendasNoMes.Quantidade == 1 ? "venda" : "vendas";

        UpdateAnimatedDecimal(
            nameof(VendasMesValorText),
            payload.VendasNoMes.ValorTotal,
            TimeService.FormatCurrencyBrl,
            text => VendasMesValorText = text);
        VendasMesReferenciaText = TimeService.FormatMonthReference(payload.VendasNoMes.MesReferencia, nowSp);

        ApplyMonthlySalesChart(payload);

        var emPreparo = Math.Max(0, payload.EmPreparacao.EmPreparo);
        var prontos = Math.Max(0, payload.EmPreparacao.Prontos);
        var postados = Math.Max(0, payload.EmPreparacao.Postados);
        var prepTotal = payload.EmPreparacao.Total > 0 ? payload.EmPreparacao.Total : emPreparo + prontos + postados;

        UpdateAnimatedInt(
            nameof(EmPreparacaoTotalText),
            prepTotal,
            text => EmPreparacaoTotalText = text);
        UpdateAnimatedInt(
            nameof(EmPreparacaoEmPreparoCountText),
            emPreparo,
            text => EmPreparacaoEmPreparoCountText = text);
        UpdateAnimatedInt(
            nameof(EmPreparacaoProntosCountText),
            prontos,
            text => EmPreparacaoProntosCountText = text);
        UpdateAnimatedInt(
            nameof(EmPreparacaoPostadosCountText),
            postados,
            text => EmPreparacaoPostadosCountText = text);

        var prepSum = emPreparo + prontos + postados;
        if (prepSum > 0)
        {
            PreparacaoEmPreparoRatio = new GridLength(emPreparo, GridUnitType.Star);
            PreparacaoProntosRatio = new GridLength(prontos, GridUnitType.Star);
            PreparacaoPostadosRatio = new GridLength(postados, GridUnitType.Star);
            PreparacaoBarVisibility = Visibility.Visible;
        }
        else
        {
            PreparacaoEmPreparoRatio = new GridLength(1, GridUnitType.Star);
            PreparacaoProntosRatio = new GridLength(0, GridUnitType.Star);
            PreparacaoPostadosRatio = new GridLength(0, GridUnitType.Star);
            PreparacaoBarVisibility = Visibility.Collapsed;
        }

        UpdateAnimatedInt(
            nameof(ReservadosText),
            payload.Reservados,
            text => ReservadosText = text);
        UpdateAnimatedInt(
            nameof(ParadosMais30DiasText),
            payload.ParadosMais30Dias,
            text => ParadosMais30DiasText = text);
        ParadosAccentBrush = payload.ParadosMais30Dias > 0 ? RedAccentBrush : NeutralBorderBrush;
        ParadosCardBorderBrush = payload.ParadosMais30Dias > 0 ? ParadosAlertBorderBrush : ParadosNormalBorderBrush;

        ApplyRecentVehicles(payload, isDemo);

        var whatsappActive =
            string.Equals(payload.Whatsapp.Status, "ativo", StringComparison.OrdinalIgnoreCase) &&
            payload.Whatsapp.AguardandoResposta.HasValue;

        if (whatsappActive)
        {
            var count = payload.Whatsapp.AguardandoResposta!.Value;
            WhatsappValorText = count.ToString("N0", TimeService.PtBr);
            WhatsappStatusBadge = "ATIVO";
            WhatsappValorBrush = count > 0 ? RedAccentBrush : CreamBrush;
            WhatsappBadgeBackground = RedSoftBgBrush;
            WhatsappBadgeBorder = RedBorderBrush;
            WhatsappBadgeForeground = CreamBrush;
        }
        else
        {
            WhatsappValorText = "—";
            WhatsappStatusBadge = "EM BREVE";
            WhatsappValorBrush = SubtleBrush;
            WhatsappBadgeBackground = NeutralBgBrush;
            WhatsappBadgeBorder = NeutralBorderBrush;
            WhatsappBadgeForeground = SubtleBrush;
        }

        var siteCount = payload.Anuncios.Site.Quantidade ?? payload.AnunciadosNoSite;
        UpdateAnimatedInt(
            nameof(AnunciosSiteText),
            siteCount,
            text => AnunciosSiteText = text);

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

    private void ApplyMonthlySalesChart(PainelMetricsPayload payload)
    {
        var series = payload.VendasPorMes;
        if (series == null || series.Count == 0)
        {
            if (MonthlySalesBars.Count > 0)
            {
                MonthlySalesBars.Clear();
            }
            SalesChartVisibility = Visibility.Collapsed;
            SalesChartEmptyVisibility = Visibility.Visible;
            SalesSixMonthSummaryText = "Aguardando série mensal";
            return;
        }

        var currentRef = payload.VendasNoMes.MesReferencia?.Trim();

        // Evita redesenho e piscadas quando a atualização periódica retorna a mesma série.
        var unchanged = MonthlySalesBars.Count == series.Count;
        if (unchanged)
        {
            for (var i = 0; i < series.Count; i++)
            {
                var entry = series[i];
                var existing = MonthlySalesBars[i];
                var qty = Math.Max(0, entry.Quantidade);
                var isCurrent = !string.IsNullOrWhiteSpace(currentRef)
                    ? string.Equals(entry.Mes?.Trim(), currentRef, StringComparison.OrdinalIgnoreCase)
                    : i == series.Count - 1;

                if (!string.Equals(existing.MesChave, entry.Mes ?? string.Empty, StringComparison.Ordinal) ||
                    existing.Quantidade != qty ||
                    existing.IsCurrentMonth != isCurrent)
                {
                    unchanged = false;
                    break;
                }
            }
        }

        if (unchanged)
        {
            SalesChartVisibility = Visibility.Visible;
            SalesChartEmptyVisibility = Visibility.Collapsed;
            return;
        }

        MonthlySalesBars.Clear();

        var maxQty = 1;
        var sumQty = 0;
        for (var i = 0; i < series.Count; i++)
        {
            var qty = Math.Max(0, series[i].Quantidade);
            sumQty += qty;
            if (qty > maxQty) maxQty = qty;
        }

        for (var i = 0; i < series.Count; i++)
        {
            var entry = series[i];
            var qty = Math.Max(0, entry.Quantidade);
            var isCurrent = !string.IsNullOrWhiteSpace(currentRef)
                ? string.Equals(entry.Mes?.Trim(), currentRef, StringComparison.OrdinalIgnoreCase)
                : i == series.Count - 1;

            double fill;
            if (qty <= 0)
            {
                fill = 0.08;
            }
            else
            {
                fill = Math.Clamp((double)qty / maxQty, 0.22, 1.0);
            }

            var empty = Math.Max(0.0, 1.0 - fill);

            MonthlySalesBars.Add(new MonthlySalesBarItem
            {
                MesChave = entry.Mes ?? string.Empty,
                MesAbrev = TimeService.FormatMonthShort(entry.Mes),
                Quantidade = qty,
                QuantidadeText = qty.ToString("N0", TimeService.PtBr),
                IsCurrentMonth = isCurrent,
                BarEmptyRatio = new GridLength(empty, GridUnitType.Star),
                BarFillRatio = new GridLength(fill, GridUnitType.Star),
                BarBrush = isCurrent
                    ? RedAccentBrush
                    : qty > 0
                        ? ChartBarBrush
                        : ChartZeroBrush,
                CountBrush = isCurrent
                    ? WhiteBrush
                    : qty > 0
                        ? CreamBrush
                        : SubtleBrush,
                LabelBrush = isCurrent ? WhiteBrush : MutedBrush
            });
        }

        SalesSixMonthSummaryText = sumQty == 1
            ? $"1 venda em {series.Count} meses"
            : $"{sumQty.ToString("N0", TimeService.PtBr)} vendas em {series.Count} meses";
        SalesChartVisibility = Visibility.Visible;
        SalesChartEmptyVisibility = Visibility.Collapsed;

        if (_hasInitialPayload)
        {
            SalesChartChanged?.Invoke();
        }
    }

    private void ApplyRecentVehicles(PainelMetricsPayload payload, bool isDemo)
    {
        var list = payload.UltimosAnunciados;
        if (list == null || list.Count == 0)
        {
            if (RecentVehicles.Count > 0)
            {
                RecentVehicles.Clear();
            }
            RecentVehiclesVisibility = Visibility.Collapsed;
            RecentVehiclesEmptyVisibility = Visibility.Visible;
            return;
        }

        var count = Math.Min(4, list.Count);
        var prepared = new List<RecentVehicleItem>(count);

        for (var i = 0; i < count; i++)
        {
            var car = list[i];
            var marca = (car.Marca ?? string.Empty).Trim();
            var modelo = (car.Modelo ?? string.Empty).Trim();
            var versao = (car.Versao ?? string.Empty).Trim();

            var titulo = string.IsNullOrWhiteSpace(marca)
                ? modelo
                : $"{AbbreviateBrand(marca)} {modelo}".Trim();
            if (string.IsNullOrWhiteSpace(titulo))
            {
                titulo = "Veículo anunciado";
            }

            var ano = car.AnoModelo > 1900 ? car.AnoModelo.ToString(TimeService.PtBr) : string.Empty;
            var subtitulo = !string.IsNullOrWhiteSpace(versao)
                ? versao
                : !string.IsNullOrWhiteSpace(ano)
                    ? $"Ano {ano}"
                    : "Disponível na vitrine";

            var precoText = car.Preco > 0
                ? TimeService.FormatCurrencyWholeBrl(car.Preco)
                : "Consulte";

            var (geometry, categoryLabel) = ResolveVehicleSilhouette(marca, modelo);
            prepared.Add(new RecentVehicleItem
            {
                Id = car.Id ?? $"car-{i}",
                Titulo = titulo,
                Subtitulo = subtitulo,
                AnoBadge = ano,
                PrecoText = precoText,
                FotoUrl = isDemo ? null : car.FotoUrl,
                SilhouetteGeometry = geometry,
                CategoriaLabel = categoryLabel
            });
        }

        // Se a vitrine não mudou desde o último ciclo, evita Clear/Add e preserva as fotos sem piscar.
        var unchanged = RecentVehicles.Count == prepared.Count;
        if (unchanged)
        {
            for (var i = 0; i < prepared.Count; i++)
            {
                var a = RecentVehicles[i];
                var b = prepared[i];
                if (!string.Equals(a.Id, b.Id, StringComparison.Ordinal) ||
                    !string.Equals(a.Titulo, b.Titulo, StringComparison.Ordinal) ||
                    !string.Equals(a.Subtitulo, b.Subtitulo, StringComparison.Ordinal) ||
                    !string.Equals(a.AnoBadge, b.AnoBadge, StringComparison.Ordinal) ||
                    !string.Equals(a.PrecoText, b.PrecoText, StringComparison.Ordinal) ||
                    !string.Equals(a.FotoUrl, b.FotoUrl, StringComparison.Ordinal))
                {
                    unchanged = false;
                    break;
                }
            }
        }

        if (unchanged)
        {
            RecentVehiclesVisibility = Visibility.Visible;
            RecentVehiclesEmptyVisibility = Visibility.Collapsed;
            return;
        }

        var generation = Interlocked.Increment(ref _coverLoadGeneration);

        // Reutiliza fotos já carregadas em memória quando a lista mantém algum veículo.
        var existingPhotos = new Dictionary<string, ImageSource>(StringComparer.Ordinal);
        foreach (var existing in RecentVehicles)
        {
            if (!string.IsNullOrWhiteSpace(existing.FotoUrl) && existing.FotoSource != null)
            {
                existingPhotos[existing.FotoUrl] = existing.FotoSource;
            }
        }

        RecentVehicles.Clear();

        foreach (var item in prepared)
        {
            if (!isDemo &&
                !string.IsNullOrWhiteSpace(item.FotoUrl) &&
                existingPhotos.TryGetValue(item.FotoUrl, out var cachedSource))
            {
                item.FotoSource = cachedSource;
            }

            RecentVehicles.Add(item);

            if (!isDemo && !string.IsNullOrWhiteSpace(item.FotoUrl) && item.FotoSource == null)
            {
                _ = LoadVehicleCoverForItemAsync(item, generation);
            }
        }

        RecentVehiclesVisibility = Visibility.Visible;
        RecentVehiclesEmptyVisibility = Visibility.Collapsed;

        if (_hasInitialPayload)
        {
            RecentVehiclesChanged?.Invoke();
        }
    }

    private async Task LoadVehicleCoverForItemAsync(RecentVehicleItem item, long generation)
    {
        try
        {
            var bitmap = await _metricsService
                .LoadVehicleCoverAsync(item.FotoUrl, _cts.Token)
                .ConfigureAwait(false);

            if (bitmap == null || _cts.IsCancellationRequested)
            {
                return;
            }

            if (Interlocked.Read(ref _coverLoadGeneration) != generation)
            {
                return;
            }

            var dispatcher = Application.Current?.Dispatcher;
            if (dispatcher == null || dispatcher.HasShutdownStarted)
            {
                return;
            }

            await dispatcher.InvokeAsync(() =>
            {
                if (Interlocked.Read(ref _coverLoadGeneration) == generation)
                {
                    item.FotoSource = bitmap;
                }
            }, DispatcherPriority.Background);
        }
        catch
        {
            // Fallback silencioso para a silhueta padrão do estúdio Garagem.
        }
    }

    private void UpdateAnimatedInt(string propertyName, int targetValue, Action<string> applyText)
    {
        UpdateAnimatedDecimal(
            propertyName,
            targetValue,
            value => Math.Round(value, 0, MidpointRounding.AwayFromZero).ToString("N0", TimeService.PtBr),
            applyText);
    }

    private void UpdateAnimatedDecimal(
        string propertyName,
        decimal targetValue,
        Func<decimal, string> formatter,
        Action<string> applyText)
    {
        var hasPrevious = _lastNumericValues.TryGetValue(propertyName, out var previousValue);
        _lastNumericValues[propertyName] = targetValue;

        if (!_hasInitialPayload || !hasPrevious || previousValue == targetValue || !_animationsEnabled)
        {
            _activeTransitions.Remove(propertyName);
            applyText(formatter(targetValue));
            if (_hasInitialPayload && hasPrevious && previousValue != targetValue)
            {
                MetricValueChanged?.Invoke(propertyName);
            }
            return;
        }

        _activeTransitions[propertyName] = new NumericTransition
        {
            PropertyName = propertyName,
            StartValue = previousValue,
            EndValue = targetValue,
            Formatter = formatter,
            ApplyText = applyText,
            CurrentStep = 0
        };

        MetricValueChanged?.Invoke(propertyName);

        if (!_numberAnimTimer.IsEnabled)
        {
            _numberAnimTimer.Start();
        }
    }

    private void OnNumberAnimationTick(object? sender, EventArgs e)
    {
        if (!_animationsEnabled || _activeTransitions.Count == 0)
        {
            FlushNumericAnimations();
            return;
        }

        List<string>? completed = null;
        foreach (var kvp in _activeTransitions)
        {
            var transition = kvp.Value;
            transition.CurrentStep += 1;

            if (transition.CurrentStep >= NumberAnimationSteps)
            {
                transition.ApplyText(transition.Formatter(transition.EndValue));
                completed ??= new List<string>();
                completed.Add(kvp.Key);
            }
            else
            {
                var progress = (double)transition.CurrentStep / NumberAnimationSteps;
                // QuarticEase Out: desaceleração macia até assentar no valor exato.
                var inv = 1.0 - progress;
                var eased = 1.0 - (inv * inv * inv * inv);
                var current = transition.StartValue + ((transition.EndValue - transition.StartValue) * (decimal)eased);
                transition.ApplyText(transition.Formatter(current));
            }
        }

        if (completed != null)
        {
            foreach (var key in completed)
            {
                _activeTransitions.Remove(key);
            }
        }

        if (_activeTransitions.Count == 0)
        {
            _numberAnimTimer.Stop();
        }
    }

    private void FlushNumericAnimations()
    {
        _numberAnimTimer.Stop();
        if (_activeTransitions.Count == 0)
        {
            return;
        }

        foreach (var transition in _activeTransitions.Values)
        {
            transition.ApplyText(transition.Formatter(transition.EndValue));
        }

        _activeTransitions.Clear();
    }

    private static string AbbreviateBrand(string brand)
    {
        return brand.Equals("Volkswagen", StringComparison.OrdinalIgnoreCase) ? "VW" : brand;
    }

    private static (Geometry? Geometry, string Label) ResolveVehicleSilhouette(string brand, string model)
    {
        var text = $"{brand} {model}".ToLowerInvariant();
        string resourceKey;
        string label;

        if (text.Contains("toro") || text.Contains("hilux") || text.Contains("s10") ||
            text.Contains("ranger") || text.Contains("strada") || text.Contains("saveiro") ||
            text.Contains("amarok") || text.Contains("frontier") || text.Contains("montana"))
        {
            resourceKey = "SilhouettePickupGeometry";
            label = "PICAPE";
        }
        else if (text.Contains("t-cross") || text.Contains("tcross") || text.Contains("compass") ||
                 text.Contains("renegade") || text.Contains("creta") || text.Contains("tracker") ||
                 text.Contains("hr-v") || text.Contains("hrv") || text.Contains("kicks") ||
                 text.Contains("nivus") || text.Contains("pulse") || text.Contains("duster") ||
                 text.Contains("tiggo") || text.Contains("corolla cross") || text.Contains("fastback"))
        {
            resourceKey = "SilhouetteSuvGeometry";
            label = "SUV";
        }
        else if (text.Contains("corolla") || text.Contains("civic") || text.Contains("virtus") ||
                 text.Contains("cronos") || text.Contains("city") || text.Contains("sentra") ||
                 text.Contains("jetta") || text.Contains("cruze") || text.Contains("versa"))
        {
            resourceKey = "SilhouetteSedanGeometry";
            label = "SEDÃ";
        }
        else
        {
            resourceKey = "SilhouetteHatchGeometry";
            label = "HATCH";
        }

        var geometry = Application.Current?.TryFindResource(resourceKey) as Geometry
                       ?? Application.Current?.TryFindResource("IconCarGeometry") as Geometry;
        return (geometry, label);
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

    private void SetMetricStringField(ref string field, string value, [CallerMemberName] string? propertyName = null)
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
        _reconnectedTimer.Stop();
        _numberAnimTimer.Stop();
        _activeTransitions.Clear();
        _cts.Cancel();
        _cts.Dispose();
        _refreshLock.Dispose();
        _metricsService.Dispose();
    }
}
