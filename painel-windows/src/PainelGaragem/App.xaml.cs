using System;
using System.Threading;
using System.Windows;
using PainelGaragem.Services;
using PainelGaragem.ViewModels;

namespace PainelGaragem;

public partial class App : Application
{
    private const string MutexName = @"Local\PainelControleGaragem_SingleInstance";
    private const string RestoreEventName = @"Local\PainelControleGaragem_RestoreEvent";

    private Mutex? _singleInstanceMutex;
    private EventWaitHandle? _restoreEvent;
    private RegisteredWaitHandle? _restoreRegistration;
    private MainViewModel? _viewModel;
    private MainWindow? _mainWindow;
    private TrayIconService? _trayIcon;
    private bool _hintShown;

    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);

        _singleInstanceMutex = new Mutex(initiallyOwned: true, MutexName, out var createdNew);
        if (!createdNew)
        {
            // Já existe um painel aberto (provavelmente minimizado na bandeja): apenas restaura.
            SignalExistingInstanceToRestore();
            Shutdown(0);
            return;
        }

        _restoreEvent = new EventWaitHandle(false, EventResetMode.AutoReset, RestoreEventName);
        _restoreRegistration = ThreadPool.RegisterWaitForSingleObject(
            _restoreEvent,
            (_, _) => Dispatcher.Invoke(RestorePanelWindow),
            null,
            Timeout.Infinite,
            executeOnlyOnce: false);

        var config = ConfigService.Load(e.Args);
        _viewModel = new MainViewModel(config);

        _mainWindow = new MainWindow(
            _viewModel,
            config.TelaCheia,
            onRequestDesktop: HideToDesktop,
            onRequestExit: ExitApplication);

        _trayIcon = new TrayIconService(
            onRestorePanel: () => Dispatcher.Invoke(RestorePanelWindow),
            onShowDesktop: () => Dispatcher.Invoke(HideToDesktop),
            onRefreshNow: () => Dispatcher.Invoke(() => _ = _viewModel.RefreshAsync()),
            onExit: () => Dispatcher.Invoke(ExitApplication));

        MainWindow = _mainWindow;
        _mainWindow.Show();
        _viewModel.Start();
    }

    private void HideToDesktop()
    {
        if (_mainWindow == null) return;
        _mainWindow.Hide();
        if (!_hintShown)
        {
            _hintShown = true;
            _trayIcon?.ShowReturnHint();
        }
    }

    private void RestorePanelWindow()
    {
        if (_mainWindow == null) return;
        _mainWindow.RestoreToPanel();
    }

    private void ExitApplication()
    {
        if (_mainWindow != null)
        {
            _mainWindow.AllowClose = true;
            _mainWindow.Close();
        }
        Shutdown(0);
    }

    private static void SignalExistingInstanceToRestore()
    {
        try
        {
            using var existingEvent = EventWaitHandle.OpenExisting(RestoreEventName);
            existingEvent.Set();
        }
        catch
        {
            // Se o evento ainda não estiver aberto, apenas encerra sem erro.
        }
    }

    protected override void OnExit(ExitEventArgs e)
    {
        _restoreRegistration?.Unregister(null);
        _restoreEvent?.Dispose();
        _trayIcon?.Dispose();
        _viewModel?.Dispose();
        _singleInstanceMutex?.Dispose();
        base.OnExit(e);
    }
}
