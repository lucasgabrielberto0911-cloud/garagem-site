using System;
using Drawing = System.Drawing;
using WinForms = System.Windows.Forms;
using WpfApp = System.Windows.Application;

namespace PainelGaragem.Services;

/// <summary>
/// Ícone discreto na bandeja do Windows para voltar ao painel com um clique
/// depois de minimizar para a Área de trabalho.
/// </summary>
public sealed class TrayIconService : IDisposable
{
    private readonly WinForms.NotifyIcon _notifyIcon;
    private readonly Drawing.Icon? _ownedIcon;
    private bool _disposed;

    public TrayIconService(
        Action onRestorePanel,
        Action onShowDesktop,
        Action onRefreshNow,
        Action onExit)
    {
        _ownedIcon = LoadBrandIcon();

        var menu = new WinForms.ContextMenuStrip();
        menu.Items.Add("Abrir Painel Garagem", null, (_, _) => onRestorePanel());
        menu.Items.Add("Atualizar números agora", null, (_, _) => onRefreshNow());
        menu.Items.Add("Área de trabalho (esconder)", null, (_, _) => onShowDesktop());
        menu.Items.Add(new WinForms.ToolStripSeparator());
        menu.Items.Add("Fechar painel", null, (_, _) => onExit());

        _notifyIcon = new WinForms.NotifyIcon
        {
            Icon = _ownedIcon ?? Drawing.SystemIcons.Application,
            Text = "Painel de controle Garagem (clique para abrir)",
            Visible = true,
            ContextMenuStrip = menu
        };

        _notifyIcon.MouseClick += (_, e) =>
        {
            if (e.Button == WinForms.MouseButtons.Left)
            {
                onRestorePanel();
            }
        };
        _notifyIcon.DoubleClick += (_, _) => onRestorePanel();
    }

    public void ShowReturnHint()
    {
        if (_disposed) return;
        try
        {
            _notifyIcon.BalloonTipTitle = "Painel de controle Garagem";
            _notifyIcon.BalloonTipText = "Painel minimizado. Clique neste ícone na bandeja para voltar à tela cheia.";
            _notifyIcon.BalloonTipIcon = WinForms.ToolTipIcon.None;
            _notifyIcon.ShowBalloonTip(3000);
        }
        catch
        {
            // Notificações da bandeja são opcionais.
        }
    }

    private static Drawing.Icon? LoadBrandIcon()
    {
        try
        {
            var resourceInfo = WpfApp.GetResourceStream(
                new Uri("pack://application:,,,/Assets/garagem.ico", UriKind.Absolute));
            if (resourceInfo?.Stream != null)
            {
                using var stream = resourceInfo.Stream;
                return new Drawing.Icon(stream);
            }
        }
        catch
        {
            // Fallback seguro para o ícone padrão do Windows.
        }
        return null;
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        _notifyIcon.Visible = false;
        _notifyIcon.ContextMenuStrip?.Dispose();
        _notifyIcon.Dispose();
        _ownedIcon?.Dispose();
    }
}
