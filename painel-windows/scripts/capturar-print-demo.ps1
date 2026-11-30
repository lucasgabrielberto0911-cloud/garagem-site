<#
.SYNOPSIS
    Executa o Painel de controle Garagem em modo demo + janela (--demo --janela),
    aguarda a janela renderizar completamente e captura print-demo.png da janela do painel.
.DESCRIPTION
    Pensado para validação visual em Windows (inclusive GitHub Actions windows-latest).
    Usa EnumWindows + PrintWindow(PW_RENDERFULLCONTENT) com fallback para CopyFromScreen
    e valida o conteúdo do PNG para garantir que não capturou uma tela preta ou área de trabalho vazia.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$ExePath,

    [Parameter(Mandatory = $true)]
    [string]$OutputPath,

    [int]$TimeoutSeconds = 35
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path -LiteralPath $ExePath)) {
    throw "Executável não encontrado: $ExePath"
}

$resolvedExe = (Resolve-Path -LiteralPath $ExePath).Path
$workingDir = Split-Path -Parent $resolvedExe
$outputDir = Split-Path -Parent $OutputPath
if (-not [string]::IsNullOrWhiteSpace($outputDir) -and -not (Test-Path -LiteralPath $outputDir)) {
    New-Item -ItemType Directory -Path $outputDir -Force | Out-Null
}

Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms

Add-Type -ReferencedAssemblies System.Drawing, System.Windows.Forms -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Text;

public static class PanelCaptureHelper
{
    public const int SW_RESTORE = 9;
    public const uint PW_RENDERFULLCONTENT = 0x00000002;
    public const int DWMWA_EXTENDED_FRAME_BOUNDS = 9;
    private const int ENUM_CURRENT_SETTINGS = -1;
    private const int CDS_UPDATEREGISTRY = 0x01;
    private const int DISP_CHANGE_SUCCESSFUL = 0;

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;

        public int Width
        {
            get { return Right - Left; }
        }

        public int Height
        {
            get { return Bottom - Top; }
        }
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct DEVMODE
    {
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
        public string dmDeviceName;
        public ushort dmSpecVersion;
        public ushort dmDriverVersion;
        public ushort dmSize;
        public ushort dmDriverExtra;
        public uint dmFields;
        public int dmPositionX;
        public int dmPositionY;
        public uint dmDisplayOrientation;
        public uint dmDisplayFixedOutput;
        public short dmColor;
        public short dmDuplex;
        public short dmYResolution;
        public short dmTTOption;
        public short dmCollate;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
        public string dmFormName;
        public ushort dmLogPixels;
        public uint dmBitsPerPel;
        public uint dmPelsWidth;
        public uint dmPelsHeight;
        public uint dmDisplayFlags;
        public uint dmDisplayFrequency;
        public uint dmICMMethod;
        public uint dmICMIntent;
        public uint dmMediaType;
        public uint dmDitherType;
        public uint dmReserved1;
        public uint dmReserved2;
        public uint dmPanningWidth;
        public uint dmPanningHeight;
    }

    private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [DllImport("user32.dll")]
    public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool PrintWindow(IntPtr hWnd, IntPtr hdcBlt, uint nFlags);

    [DllImport("dwmapi.dll")]
    private static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern bool EnumDisplaySettings(string deviceName, int modeNum, ref DEVMODE devMode);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int ChangeDisplaySettings(ref DEVMODE devMode, int flags);

    public static string TryEnsureWidescreenResolution()
    {
        try
        {
            var current = new DEVMODE { dmSize = (ushort)Marshal.SizeOf(typeof(DEVMODE)) };
            if (EnumDisplaySettings(null, ENUM_CURRENT_SETTINGS, ref current) &&
                current.dmPelsWidth >= 1360 && current.dmPelsHeight >= 768)
            {
                return string.Format("{0}x{1} (mantida)", current.dmPelsWidth, current.dmPelsHeight);
            }

            uint[][] preferred = new uint[][]
            {
                new uint[] { 1440u, 900u },
                new uint[] { 1366u, 768u },
                new uint[] { 1600u, 900u },
                new uint[] { 1920u, 1080u },
                new uint[] { 1280u, 800u }
            };

            foreach (uint[] target in preferred)
            {
                int modeIndex = 0;
                var candidate = new DEVMODE { dmSize = (ushort)Marshal.SizeOf(typeof(DEVMODE)) };
                while (EnumDisplaySettings(null, modeIndex++, ref candidate))
                {
                    if (candidate.dmPelsWidth == target[0] &&
                        candidate.dmPelsHeight == target[1] &&
                        candidate.dmBitsPerPel >= 24)
                    {
                        if (ChangeDisplaySettings(ref candidate, CDS_UPDATEREGISTRY) == DISP_CHANGE_SUCCESSFUL)
                        {
                            return string.Format("{0}x{1} (ajustada)", candidate.dmPelsWidth, candidate.dmPelsHeight);
                        }
                        break;
                    }
                }
            }

            return string.Format("{0}x{1} (padrão da VM)", current.dmPelsWidth, current.dmPelsHeight);
        }
        catch
        {
            return "indisponível";
        }
    }

    public static IntPtr FindPanelWindow(int processId)
    {
        IntPtr found = IntPtr.Zero;
        EnumWindows(delegate(IntPtr hWnd, IntPtr lParam)
        {
            if (!IsWindowVisible(hWnd)) return true;

            uint pid;
            GetWindowThreadProcessId(hWnd, out pid);
            if ((int)pid != processId) return true;

            var sb = new StringBuilder(256);
            GetWindowText(hWnd, sb, sb.Capacity);
            string title = sb.ToString();

            RECT rect;
            if (!GetWindowRect(hWnd, out rect)) return true;
            if (rect.Width < 800 || rect.Height < 500) return true;

            if (title.IndexOf("Painel", StringComparison.OrdinalIgnoreCase) >= 0 ||
                title.IndexOf("Garagem", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                found = hWnd;
                return false;
            }

            if (found == IntPtr.Zero)
            {
                found = hWnd;
            }
            return true;
        }, IntPtr.Zero);

        return found;
    }

    public static RECT GetBestWindowBounds(IntPtr hWnd)
    {
        RECT dwmRect;
        if (DwmGetWindowAttribute(hWnd, DWMWA_EXTENDED_FRAME_BOUNDS, out dwmRect, Marshal.SizeOf(typeof(RECT))) == 0 &&
            dwmRect.Width > 0 && dwmRect.Height > 0)
        {
            return dwmRect;
        }
        RECT rect;
        GetWindowRect(hWnd, out rect);
        return rect;
    }

    public static Bitmap CaptureViaPrintWindow(IntPtr hWnd, uint flags)
    {
        RECT rect;
        if (!GetWindowRect(hWnd, out rect) || rect.Width <= 0 || rect.Height <= 0)
        {
            return null;
        }

        var bmp = new Bitmap(rect.Width, rect.Height, PixelFormat.Format32bppArgb);
        using (var g = Graphics.FromImage(bmp))
        {
            g.Clear(Color.FromArgb(13, 13, 15));
            IntPtr hdc = g.GetHdc();
            try
            {
                bool ok = PrintWindow(hWnd, hdc, flags);
                if (!ok)
                {
                    bmp.Dispose();
                    return null;
                }
            }
            finally
            {
                g.ReleaseHdc(hdc);
            }
        }
        return bmp;
    }

    public static Bitmap CaptureViaScreen(IntPtr hWnd)
    {
        RECT rect = GetBestWindowBounds(hWnd);
        if (rect.Width <= 0 || rect.Height <= 0)
        {
            return null;
        }

        var bmp = new Bitmap(rect.Width, rect.Height, PixelFormat.Format32bppArgb);
        using (var g = Graphics.FromImage(bmp))
        {
            g.CopyFromScreen(rect.Left, rect.Top, 0, 0, new Size(rect.Width, rect.Height), CopyPixelOperation.SourceCopy);
        }
        return bmp;
    }

    public static string ValidatePanelBitmap(Bitmap bmp, out bool isValid)
    {
        isValid = false;
        if (bmp == null || bmp.Width < 800 || bmp.Height < 500)
        {
            return "bitmap nulo ou menor que 800x500";
        }

        var distinctColors = new HashSet<int>();
        int darkAsphaltCount = 0;
        int brightTextCount = 0;
        int brandRedCount = 0;

        int stepX = Math.Max(1, bmp.Width / 80);
        int stepY = Math.Max(1, bmp.Height / 50);

        for (int y = 4; y < bmp.Height - 4; y += stepY)
        {
            for (int x = 4; x < bmp.Width - 4; x += stepX)
            {
                Color c = bmp.GetPixel(x, y);
                int quantized = ((c.R >> 3) << 10) | ((c.G >> 3) << 5) | (c.B >> 3);
                distinctColors.Add(quantized);

                if (c.R <= 42 && c.G <= 42 && c.B <= 50 && (c.R + c.G + c.B) >= 12)
                {
                    darkAsphaltCount++;
                }
                if (c.R >= 175 && c.G >= 170 && c.B >= 165)
                {
                    brightTextCount++;
                }
                if (c.R >= 150 && c.G <= 65 && c.B <= 65)
                {
                    brandRedCount++;
                }
            }
        }

        isValid = distinctColors.Count >= 12 &&
                  darkAsphaltCount >= 60 &&
                  (brightTextCount >= 4 || brandRedCount >= 2);

        return string.Format(
            "dim={0}x{1}, cores={2}, asfalto={3}, textoClaro={4}, vermelho={5}",
            bmp.Width, bmp.Height, distinctColors.Count, darkAsphaltCount, brightTextCount, brandRedCount);
    }
}
"@

$resInfo = [PanelCaptureHelper]::TryEnsureWidescreenResolution()
Write-Host "Resolução de vídeo: $resInfo"

$proc = $null
try {
    Write-Host "Iniciando $resolvedExe --demo --janela ..."
    $proc = Start-Process -FilePath $resolvedExe `
        -ArgumentList "--demo", "--janela" `
        -WorkingDirectory $workingDir `
        -PassThru

    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    $hwnd = [IntPtr]::Zero

    while ((Get-Date) -lt $deadline) {
        if ($proc.HasExited) {
            throw "PainelGaragem encerrou inesperadamente (ExitCode=$($proc.ExitCode)) antes de abrir a janela."
        }

        $hwnd = [PanelCaptureHelper]::FindPanelWindow($proc.Id)
        if ($hwnd -ne [IntPtr]::Zero) {
            break
        }
        Start-Sleep -Milliseconds 250
    }

    if ($hwnd -eq [IntPtr]::Zero) {
        throw "Timeout ($TimeoutSeconds s) aguardando a janela do Painel de controle Garagem abrir."
    }

    Write-Host "Janela encontrada (HWND=$hwnd). Aguardando renderização e animações..."
    [void][PanelCaptureHelper]::ShowWindow($hwnd, [PanelCaptureHelper]::SW_RESTORE)
    [void][PanelCaptureHelper]::SetForegroundWindow($hwnd)

    # Aguarda carregamento do JSON demo e término suave da animação de entrada (< 0.8s)
    Start-Sleep -Milliseconds 3500
    [void][PanelCaptureHelper]::SetForegroundWindow($hwnd)
    Start-Sleep -Milliseconds 400

    $captured = $null
    $captureMethod = ""
    $summary = ""

    $attempts = @(
        @{ Name = "PrintWindow(PW_RENDERFULLCONTENT)"; Action = { [PanelCaptureHelper]::CaptureViaPrintWindow($hwnd, [PanelCaptureHelper]::PW_RENDERFULLCONTENT) } },
        @{ Name = "CopyFromScreen(WindowBounds)";      Action = { [PanelCaptureHelper]::CaptureViaScreen($hwnd) } },
        @{ Name = "PrintWindow(Default)";              Action = { [PanelCaptureHelper]::CaptureViaPrintWindow($hwnd, 0) } }
    )

    foreach ($attempt in $attempts) {
        $bmp = & $attempt.Action
        if ($null -eq $bmp) {
            Write-Host "Tentativa $($attempt.Name): retornou nulo."
            continue
        }

        $valid = $false
        $stats = [PanelCaptureHelper]::ValidatePanelBitmap($bmp, [ref]$valid)
        Write-Host "Tentativa $($attempt.Name): $stats (válido=$valid)"

        if ($valid) {
            $captured = $bmp
            $captureMethod = $attempt.Name
            $summary = $stats
            break
        }
        $bmp.Dispose()
    }

    if ($null -eq $captured) {
        throw "Nenhuma captura gerou uma imagem válida da janela do painel (evitando salvar tela preta ou área de trabalho vazia)."
    }

    try {
        $captured.Save($OutputPath, [System.Drawing.Imaging.ImageFormat]::Png)
    }
    finally {
        $captured.Dispose()
    }

    if (-not (Test-Path -LiteralPath $OutputPath)) {
        throw "Arquivo de print não foi gravado em $OutputPath."
    }

    $fileInfo = Get-Item -LiteralPath $OutputPath
    if ($fileInfo.Length -lt 15000) {
        throw "Arquivo de print muito pequeno ($($fileInfo.Length) bytes); possível falha na captura."
    }

    Write-Host "Print salvo com sucesso via $captureMethod ($summary, $($fileInfo.Length) bytes): $OutputPath" -ForegroundColor Green
}
finally {
    if ($null -ne $proc -and -not $proc.HasExited) {
        Write-Host "Encerrando instância de teste do PainelGaragem (PID=$($proc.Id))..."
        try {
            $proc.Kill()
            $proc.WaitForExit(5000) | Out-Null
        }
        catch {
            # Processo já encerrado
        }
    }
}
