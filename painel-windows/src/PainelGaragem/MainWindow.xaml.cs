using System;
using System.ComponentModel;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using PainelGaragem.Models;
using PainelGaragem.Services;
using PainelGaragem.ViewModels;

namespace PainelGaragem;

public partial class MainWindow : Window
{
    private readonly MainViewModel _viewModel;
    private readonly bool _fullscreenPreferred;
    private readonly Action _onRequestDesktop;
    private readonly Action _onRequestExit;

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
            Width = 1280;
            Height = 760;
            WindowState = WindowState.Normal;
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
        if (sender is not Button { Tag: LauncherShortcutConfig shortcut })
        {
            return;
        }

        var result = AppLauncherService.Launch(shortcut);
        _viewModel.ShowLauncherFeedback(result.Message);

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
            return;
        }

        // Fechar pela barra de título em modo janela apenas devolve para a Área de trabalho;
        // para encerrar de vez, use o menu da bandeja ou Ctrl+Shift+Q.
        e.Cancel = true;
        _onRequestDesktop();
    }
}
