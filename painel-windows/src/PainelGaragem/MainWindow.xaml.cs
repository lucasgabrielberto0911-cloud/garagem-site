using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Imaging;
using System.Windows.Shapes;
using System.Windows.Threading;
using Microsoft.Win32;
using PainelGaragem.Services;
using PainelGaragem.ViewModels;

namespace PainelGaragem;

public partial class MainWindow : Window
{
    private static readonly TimeSpan LogoSheenInitialDelay = TimeSpan.FromSeconds(5.2);
    private static readonly TimeSpan LogoSheenInterval = TimeSpan.FromSeconds(10);
    private static readonly TimeSpan LogoSheenDuration = TimeSpan.FromMilliseconds(1350);
    private const double LogoSheenStartX = -0.85;
    private const double LogoSheenEndX = 0.85;

    private readonly MainViewModel _viewModel;
    private readonly bool _fullscreenPreferred;
    private readonly Action _onRequestDesktop;
    private readonly Action _onRequestExit;
    private readonly Dictionary<string, UIElement> _metricTargets;
    private readonly DispatcherTimer _logoSheenTimer;
    private Storyboard? _logoSheenStoryboard;
    private bool _logoSheenInitialized;
    private bool _logoSheenFirstSweepDone;
    private bool _logoSheenPlaying;
    private bool _isSystemSuspended;
    private bool _entrancePlayed;
    private bool _disposed;

    [StructLayout(LayoutKind.Sequential)]
    private struct SYSTEM_POWER_STATUS
    {
        public byte ACLineStatus;
        public byte BatteryFlag;
        public byte BatteryLifePercent;
        public byte SystemStatusFlag;
        public int BatteryLifeTime;
        public int BatteryFullLifeTime;
    }

    [DllImport("kernel32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetSystemPowerStatus(out SYSTEM_POWER_STATUS lpSystemPowerStatus);

    public bool AllowClose { get; set; }

    public MainWindow(
        MainViewModel viewModel,
        bool fullscreenPreferred,
        Action onRequestDesktop,
        Action onRequestExit)
    {
        InitializeComponent();

        _viewModel = viewModel;
        _fullscreenPreferred = fullscreenPreferred;
        _onRequestDesktop = onRequestDesktop;
        _onRequestExit = onRequestExit;
        DataContext = _viewModel;

        _metricTargets = new Dictionary<string, UIElement>(StringComparer.Ordinal)
        {
            [nameof(MainViewModel.AnunciadosNoSiteText)] = ValAnunciadosNoSitePill,
            [nameof(MainViewModel.EstoqueTotalText)] = ValEstoqueTotal,
            [nameof(MainViewModel.ValorVendaEstoqueNumeroText)] = ValValorVendaEstoque,
            [nameof(MainViewModel.VendasMesQuantidadeText)] = ValVendasMesQuantidade,
            [nameof(MainViewModel.VendasMesValorText)] = ValVendasMesValor,
            [nameof(MainViewModel.EmPreparacaoTotalText)] = ValEmPreparacaoTotal,
            [nameof(MainViewModel.EmPreparacaoEmPreparoCountText)] = ValEmPreparacaoEmPreparo,
            [nameof(MainViewModel.EmPreparacaoProntosCountText)] = ValEmPreparacaoProntos,
            [nameof(MainViewModel.EmPreparacaoPostadosCountText)] = ValEmPreparacaoPostados,
            [nameof(MainViewModel.ReservadosText)] = ValReservados,
            [nameof(MainViewModel.ParadosMais30DiasText)] = ValParados,
            [nameof(MainViewModel.WhatsappValorText)] = ValWhatsapp,
            [nameof(MainViewModel.AnunciosSiteText)] = ValAnunciosSite,
            [nameof(MainViewModel.AnunciosFacebookText)] = ValAnunciosFacebook,
            [nameof(MainViewModel.AnunciosOlxText)] = ValAnunciosOlx,
            [nameof(MainViewModel.AnunciosInstagramText)] = ValAnunciosInstagram
        };

        _viewModel.PropertyChanged += OnViewModelPropertyChanged;
        _viewModel.MetricValueChanged += OnMetricValueChanged;
        _viewModel.OfflineStateChanged += OnOfflineStateChanged;
        _viewModel.LauncherFeedbackShown += OnLauncherFeedbackShown;

        _logoSheenTimer = new DispatcherTimer(DispatcherPriority.Background, Dispatcher)
        {
            Interval = LogoSheenInitialDelay
        };
        _logoSheenTimer.Tick += OnLogoSheenTimerTick;
        SystemEvents.PowerModeChanged += OnSystemPowerModeChanged;

        InitializeLogoSheenAnimation();
        LoadCroppedBrandLogo();
        ApplyWindowMode(_fullscreenPreferred);
    }

    public void RestoreToPanel()
    {
        ApplyWindowMode(_fullscreenPreferred);
        if (!IsVisible)
        {
            Show();
        }
        if (WindowState == WindowState.Minimized)
        {
            WindowState = _fullscreenPreferred ? WindowState.Maximized : WindowState.Normal;
        }
        Activate();
        Focus();
        UpdateAnimationStates();
    }

    private void ApplyWindowMode(bool fullscreen)
    {
        if (fullscreen)
        {
            WindowStyle = WindowStyle.None;
            ResizeMode = ResizeMode.NoResize;
            WindowState = WindowState.Maximized;
        }
        else
        {
            WindowStyle = WindowStyle.SingleBorderWindow;
            ResizeMode = ResizeMode.CanResize;

            var workArea = SystemParameters.WorkArea;
            var targetWidth = workArea.Width >= 1344 ? 1320.0 : Math.Max(MinWidth, workArea.Width - 24);
            var targetHeight = workArea.Height >= 784 ? 760.0 : Math.Max(MinHeight, workArea.Height - 24);

            Width = targetWidth;
            Height = targetHeight;
            WindowState = WindowState.Normal;
        }
    }

    private void OnWindowLoaded(object sender, RoutedEventArgs e)
    {
        if (!_entrancePlayed)
        {
            _entrancePlayed = true;
            PlayEntranceAnimation();
        }
        UpdateRefreshSpin();
        UpdateAnimationStates();
    }

    private void OnWindowStateChanged(object? sender, EventArgs e)
    {
        UpdateAnimationStates();
    }

    private void OnWindowIsVisibleChanged(object sender, DependencyPropertyChangedEventArgs e)
    {
        UpdateAnimationStates();
    }

    private void OnSystemPowerModeChanged(object sender, PowerModeChangedEventArgs e)
    {
        if (e.Mode == PowerModes.Suspend)
        {
            _isSystemSuspended = true;
        }
        else if (e.Mode == PowerModes.Resume)
        {
            _isSystemSuspended = false;
        }

        if (!_disposed && !Dispatcher.HasShutdownStarted && !Dispatcher.HasShutdownFinished)
        {
            Dispatcher.BeginInvoke(UpdateAnimationStates);
        }
    }

    private bool CanRunUiAnimations()
    {
        return !_disposed
               && IsLoaded
               && IsVisible
               && WindowState != WindowState.Minimized
               && !_isSystemSuspended;
    }

    private void UpdateAnimationStates()
    {
        var canAnimate = CanRunUiAnimations();
        _viewModel.SetAnimationsEnabled(canAnimate);
        UpdateStatusDotPulse();
        UpdateLogoSheenState();
    }

    /// <summary>
    /// Configura um Storyboard leve e isolado apenas na logo oficial (faixa translúcida
    /// branca e vermelha, 30 fps durante o reflexo de 1,35 s e ocioso nos 8,65 s restantes).
    /// </summary>
    private void InitializeLogoSheenAnimation()
    {
        if (BrandLogoSheenBrush.IsFrozen || BrandLogoSheenTransform.IsFrozen)
        {
            return;
        }

        var ease = new SineEase { EasingMode = EasingMode.EaseInOut };
        ease.Freeze();

        var sheenAnimation = new DoubleAnimation(LogoSheenStartX, LogoSheenEndX, LogoSheenDuration)
        {
            EasingFunction = ease,
            FillBehavior = FillBehavior.Stop
        };

        Storyboard.SetTarget(sheenAnimation, BrandLogoSheenOverlay);
        Storyboard.SetTargetProperty(
            sheenAnimation,
            new PropertyPath(
                "(0).(1).(2)",
                Shape.FillProperty,
                Brush.RelativeTransformProperty,
                TranslateTransform.XProperty));

        _logoSheenStoryboard = new Storyboard();
        Timeline.SetDesiredFrameRate(_logoSheenStoryboard, 30);
        _logoSheenStoryboard.Children.Add(sheenAnimation);
        _logoSheenStoryboard.Completed += OnLogoSheenCompleted;
        _logoSheenInitialized = true;
    }

    private bool CanRunLogoSheen()
    {
        return !_disposed
               && _logoSheenInitialized
               && IsLoaded
               && IsVisible
               && WindowState != WindowState.Minimized
               && !_isSystemSuspended
               && !IsWindowsPowerSaverEnabled();
    }

    private static bool IsWindowsPowerSaverEnabled()
    {
        try
        {
            if (GetSystemPowerStatus(out var status))
            {
                // SystemStatusFlag == 1 indica "Economia de energia" ativa no Windows 10/11.
                return status.SystemStatusFlag == 1;
            }
        }
        catch
        {
            // Se o sistema não reportar estado de energia, mantém o comportamento padrão.
        }

        return false;
    }

    private void UpdateLogoSheenState()
    {
        if (!CanRunLogoSheen())
        {
            StopLogoSheenImmediately();
            return;
        }

        if (!_logoSheenTimer.IsEnabled && !_logoSheenPlaying)
        {
            _logoSheenTimer.Interval = _logoSheenFirstSweepDone
                ? LogoSheenInterval
                : LogoSheenInitialDelay;
            _logoSheenTimer.Start();
        }
    }

    private void OnLogoSheenTimerTick(object? sender, EventArgs e)
    {
        if (!CanRunLogoSheen())
        {
            StopLogoSheenImmediately();
            return;
        }

        _logoSheenFirstSweepDone = true;
        if (_logoSheenTimer.Interval != LogoSheenInterval)
        {
            _logoSheenTimer.Interval = LogoSheenInterval;
        }

        PlayLogoSheenOnce();
    }

    private void PlayLogoSheenOnce()
    {
        if (_logoSheenPlaying || _logoSheenStoryboard == null || !CanRunLogoSheen())
        {
            return;
        }

        _logoSheenPlaying = true;
        BrandLogoSheenTransform.X = LogoSheenStartX;
        BrandLogoSheenOverlay.Visibility = Visibility.Visible;
        _logoSheenStoryboard.Begin(this, isControllable: true);
    }

    private void OnLogoSheenCompleted(object? sender, EventArgs e)
    {
        _logoSheenPlaying = false;
        _logoSheenStoryboard?.Remove(this);
        BrandLogoSheenTransform.X = LogoSheenStartX;
        BrandLogoSheenOverlay.Visibility = Visibility.Collapsed;
    }

    private void StopLogoSheenImmediately()
    {
        _logoSheenTimer.Stop();
        if (_logoSheenPlaying && _logoSheenStoryboard != null)
        {
            _logoSheenStoryboard.Stop(this);
            _logoSheenStoryboard.Remove(this);
        }
        _logoSheenPlaying = false;
        BrandLogoSheenTransform.X = LogoSheenStartX;
        BrandLogoSheenOverlay.Visibility = Visibility.Collapsed;
    }

    private void PlayEntranceAnimation()
    {
        var cards = new UIElement[]
        {
            CardEstoque,
            CardValorEstoque,
            CardVendasMes,
            CardPreparacao,
            CardVendasHistorico,
            CardAtencao,
            CardUltimosAnunciados,
            CardCanalSite,
            CardWhatsapp,
            CardCanalFacebook,
            CardCanalOlx,
            CardCanalInstagram
        };

        var ease = new CubicEase { EasingMode = EasingMode.EaseOut };
        ease.Freeze();
        var duration = TimeSpan.FromMilliseconds(320);

        for (var i = 0; i < cards.Length; i++)
        {
            var card = cards[i];
            var delay = TimeSpan.FromMilliseconds(i * 28);

            card.Opacity = 0;
            var fadeAnim = new DoubleAnimation(0, 1, duration)
            {
                BeginTime = delay,
                EasingFunction = ease,
                FillBehavior = FillBehavior.HoldEnd
            };
            Timeline.SetDesiredFrameRate(fadeAnim, 30);
            fadeAnim.Completed += (_, _) =>
            {
                card.Opacity = 1;
                card.BeginAnimation(OpacityProperty, null);
            };
            card.BeginAnimation(OpacityProperty, fadeAnim);

            if (card.RenderTransform is TranslateTransform transform)
            {
                transform.Y = 10;
                var slideAnim = new DoubleAnimation(10, 0, duration)
                {
                    BeginTime = delay,
                    EasingFunction = ease,
                    FillBehavior = FillBehavior.HoldEnd
                };
                Timeline.SetDesiredFrameRate(slideAnim, 30);
                slideAnim.Completed += (_, _) =>
                {
                    transform.Y = 0;
                    transform.BeginAnimation(TranslateTransform.YProperty, null);
                };
                transform.BeginAnimation(TranslateTransform.YProperty, slideAnim);
            }
        }
    }

    private void OnMetricValueChanged(string propertyName)
    {
        if (!_metricTargets.TryGetValue(propertyName, out var target))
        {
            return;
        }

        Dispatcher.BeginInvoke(() =>
        {
            if (!CanRunUiAnimations())
            {
                return;
            }

            var ease = new CubicEase { EasingMode = EasingMode.EaseOut };
            ease.Freeze();
            var duration = TimeSpan.FromMilliseconds(260);

            var fadeAnim = new DoubleAnimation(0.58, 1.0, duration)
            {
                EasingFunction = ease,
                FillBehavior = FillBehavior.HoldEnd
            };
            Timeline.SetDesiredFrameRate(fadeAnim, 30);
            fadeAnim.Completed += (_, _) =>
            {
                target.Opacity = 1.0;
                target.BeginAnimation(OpacityProperty, null);
            };
            target.BeginAnimation(OpacityProperty, fadeAnim);

            if (target.RenderTransform is TranslateTransform transform)
            {
                var slideAnim = new DoubleAnimation(4, 0, duration)
                {
                    EasingFunction = ease,
                    FillBehavior = FillBehavior.HoldEnd
                };
                Timeline.SetDesiredFrameRate(slideAnim, 30);
                slideAnim.Completed += (_, _) =>
                {
                    transform.Y = 0;
                    transform.BeginAnimation(TranslateTransform.YProperty, null);
                };
                transform.BeginAnimation(TranslateTransform.YProperty, slideAnim);
            }
        });
    }

    private void OnOfflineStateChanged(bool isOffline)
    {
        Dispatcher.BeginInvoke(() =>
        {
            UpdateStatusDotPulse();

            if (!isOffline) return;

            var ease = new CubicEase { EasingMode = EasingMode.EaseOut };
            ease.Freeze();
            var duration = TimeSpan.FromMilliseconds(260);

            var fadeAnim = new DoubleAnimation(0, 1, duration)
            {
                EasingFunction = ease,
                FillBehavior = FillBehavior.HoldEnd
            };
            fadeAnim.Completed += (_, _) =>
            {
                OfflineBanner.Opacity = 1;
                OfflineBanner.BeginAnimation(OpacityProperty, null);
            };
            OfflineBanner.BeginAnimation(OpacityProperty, fadeAnim);

            var slideAnim = new DoubleAnimation(-8, 0, duration)
            {
                EasingFunction = ease,
                FillBehavior = FillBehavior.HoldEnd
            };
            slideAnim.Completed += (_, _) =>
            {
                OfflineBannerTransform.Y = 0;
                OfflineBannerTransform.BeginAnimation(TranslateTransform.YProperty, null);
            };
            OfflineBannerTransform.BeginAnimation(TranslateTransform.YProperty, slideAnim);
        });
    }

    private void OnLauncherFeedbackShown()
    {
        Dispatcher.BeginInvoke(() =>
        {
            var ease = new CubicEase { EasingMode = EasingMode.EaseOut };
            ease.Freeze();
            var fadeAnim = new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(200))
            {
                EasingFunction = ease,
                FillBehavior = FillBehavior.HoldEnd
            };
            fadeAnim.Completed += (_, _) =>
            {
                LauncherFeedbackToast.Opacity = 1;
                LauncherFeedbackToast.BeginAnimation(OpacityProperty, null);
            };
            LauncherFeedbackToast.BeginAnimation(OpacityProperty, fadeAnim);
        });
    }

    private void OnViewModelPropertyChanged(object? sender, PropertyChangedEventArgs e)
    {
        if (e.PropertyName == nameof(MainViewModel.IsStatusPulseActive))
        {
            Dispatcher.BeginInvoke(UpdateStatusDotPulse);
        }
        else if (e.PropertyName == nameof(MainViewModel.IsRefreshing))
        {
            Dispatcher.BeginInvoke(UpdateRefreshSpin);
        }
    }

    private void UpdateStatusDotPulse()
    {
        if (_viewModel.IsStatusPulseActive && CanRunUiAnimations())
        {
            var pulse = new DoubleAnimation(1.0, 0.38, TimeSpan.FromMilliseconds(1500))
            {
                AutoReverse = true,
                RepeatBehavior = RepeatBehavior.Forever,
                EasingFunction = new SineEase { EasingMode = EasingMode.EaseInOut }
            };
            Timeline.SetDesiredFrameRate(pulse, 20);
            StatusDot.BeginAnimation(OpacityProperty, pulse);
        }
        else
        {
            StatusDot.BeginAnimation(OpacityProperty, null);
            StatusDot.Opacity = 1.0;
        }
    }

    private void UpdateRefreshSpin()
    {
        if (_viewModel.IsRefreshing && CanRunUiAnimations())
        {
            var spin = new DoubleAnimation(0, 360, TimeSpan.FromMilliseconds(850))
            {
                RepeatBehavior = RepeatBehavior.Forever
            };
            Timeline.SetDesiredFrameRate(spin, 30);
            RefreshIconRotate.BeginAnimation(RotateTransform.AngleProperty, spin);
        }
        else
        {
            RefreshIconRotate.BeginAnimation(RotateTransform.AngleProperty, null);
            RefreshIconRotate.Angle = 0;
        }
    }

    /// <summary>
    /// Recorta automaticamente a margem transparente do logo oficial (wordmark em canvas 1024x1024)
    /// para que a marca Garagem apareça nítida e bem proporcionada no cabeçalho.
    /// </summary>
    private void LoadCroppedBrandLogo()
    {
        try
        {
            var bitmap = new BitmapImage();
            bitmap.BeginInit();
            bitmap.UriSource = new Uri("pack://application:,,,/Assets/logo.png", UriKind.Absolute);
            bitmap.CacheOption = BitmapCacheOption.OnLoad;
            bitmap.EndInit();
            bitmap.Freeze();

            var formatted = new FormatConvertedBitmap(bitmap, PixelFormats.Bgra32, null, 0);
            var width = formatted.PixelWidth;
            var height = formatted.PixelHeight;
            var stride = width * 4;
            var pixels = new byte[stride * height];
            formatted.CopyPixels(pixels, stride, 0);

            var minX = width;
            var minY = height;
            var maxX = -1;
            var maxY = -1;

            for (var y = 0; y < height; y++)
            {
                var rowOffset = y * stride;
                for (var x = 0; x < width; x++)
                {
                    var alpha = pixels[rowOffset + (x * 4) + 3];
                    if (alpha > 24)
                    {
                        if (x < minX) minX = x;
                        if (x > maxX) maxX = x;
                        if (y < minY) minY = y;
                        if (y > maxY) maxY = y;
                    }
                }
            }

            if (maxX > minX && maxY > minY)
            {
                const int pad = 6;
                var cropX = Math.Max(0, minX - pad);
                var cropY = Math.Max(0, minY - pad);
                var cropW = Math.Min(width - cropX, (maxX - minX + 1) + (pad * 2));
                var cropH = Math.Min(height - cropY, (maxY - minY + 1) + (pad * 2));

                var cropped = new CroppedBitmap(bitmap, new Int32Rect(cropX, cropY, cropW, cropH));
                cropped.Freeze();
                BrandLogoImage.Source = cropped;
                BrandLogoSheenMask.ImageSource = cropped;
                return;
            }

            BrandLogoImage.Source = bitmap;
            BrandLogoSheenMask.ImageSource = bitmap;
        }
        catch
        {
            // Mantém a fonte padrão definida no XAML em caso de falha inesperada.
        }
    }

    private void OnShowDesktopClick(object sender, RoutedEventArgs e)
    {
        _onRequestDesktop();
    }

    private async void OnRefreshClick(object sender, RoutedEventArgs e)
    {
        await _viewModel.RefreshAsync();
    }

    private void OnShortcutClick(object sender, RoutedEventArgs e)
    {
        if (sender is not Button { Tag: LauncherShortcutItem shortcutItem })
        {
            return;
        }

        var result = AppLauncherService.Launch(shortcutItem.Config);
        _viewModel.ShowLauncherFeedback(result.Message, isError: !result.Launched);

        if (result.Launched && _viewModel.MinimizeOnAppLaunch)
        {
            _onRequestDesktop();
        }
    }

    private async void OnWindowKeyDown(object sender, KeyEventArgs e)
    {
        if (e.Key == Key.Escape || e.Key == Key.F11)
        {
            e.Handled = true;
            _onRequestDesktop();
            return;
        }

        if (e.Key == Key.F5)
        {
            e.Handled = true;
            await _viewModel.RefreshAsync();
            return;
        }

        if (e.Key == Key.Q && Keyboard.Modifiers == (ModifierKeys.Control | ModifierKeys.Shift))
        {
            e.Handled = true;
            _onRequestExit();
        }
    }

    private void OnWindowClosing(object? sender, CancelEventArgs e)
    {
        if (AllowClose)
        {
            CleanupResources();
            return;
        }

        // Fechar pela barra de título em modo janela apenas devolve para a Área de trabalho;
        // para encerrar de vez, use o menu da bandeja ou Ctrl+Shift+Q.
        e.Cancel = true;
        _onRequestDesktop();
    }

    private void OnWindowClosed(object? sender, EventArgs e)
    {
        CleanupResources();
    }

    private void CleanupResources()
    {
        if (_disposed)
        {
            return;
        }

        _disposed = true;
        _viewModel.SetAnimationsEnabled(false);
        StopLogoSheenImmediately();
        _logoSheenTimer.Tick -= OnLogoSheenTimerTick;
        if (_logoSheenStoryboard != null)
        {
            _logoSheenStoryboard.Completed -= OnLogoSheenCompleted;
        }
        SystemEvents.PowerModeChanged -= OnSystemPowerModeChanged;

        _viewModel.PropertyChanged -= OnViewModelPropertyChanged;
        _viewModel.MetricValueChanged -= OnMetricValueChanged;
        _viewModel.OfflineStateChanged -= OnOfflineStateChanged;
        _viewModel.LauncherFeedbackShown -= OnLauncherFeedbackShown;
    }
}
