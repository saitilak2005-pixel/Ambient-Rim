using System;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Interop;
using AmbientVisualizer.Services;
using Forms = System.Windows.Forms;
using MediaColor = System.Windows.Media.Color;
using WpfPoint = System.Windows.Point;

namespace AmbientVisualizer;

public partial class OverlayWindow : Window
{
    private const int GWL_EXSTYLE = -20;
    private const int WS_EX_TRANSPARENT = 0x00000020;
    private const int WS_EX_TOOLWINDOW = 0x00000080;
    private const int WS_EX_LAYERED = 0x00080000;
    private const int WS_EX_NOACTIVATE = 0x08000000;
    private const int MDT_EFFECTIVE_DPI = 0;

    private readonly Forms.Screen _targetScreen;
    private double _gradientAngleRad;

    public OverlayWindow(Forms.Screen targetScreen)
    {
        _targetScreen = targetScreen;
        InitializeComponent();
        SourceInitialized += OnSourceInitialized;
    }

    private void OnSourceInitialized(object? sender, EventArgs e)
    {
        IntPtr hwnd = new WindowInteropHelper(this).Handle;
        int exStyle = GetWindowLong(hwnd, GWL_EXSTYLE);
        exStyle |= WS_EX_TRANSPARENT | WS_EX_LAYERED | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW;
        SetWindowLong(hwnd, GWL_EXSTYLE, exStyle);

        PositionOnTargetMonitor();
    }

    private void PositionOnTargetMonitor()
    {
        var bounds = _targetScreen.Bounds;
        var centerPt = new POINT { X = bounds.Left + (bounds.Width / 2), Y = bounds.Top + (bounds.Height / 2) };
        IntPtr hMonitor = MonitorFromPoint(centerPt, 2);

        double dpiScaleX = 1.0;
        double dpiScaleY = 1.0;

        if (hMonitor != IntPtr.Zero && GetDpiForMonitor(hMonitor, MDT_EFFECTIVE_DPI, out uint dpiX, out uint dpiY) == 0)
        {
            dpiScaleX = dpiX / 96.0;
            dpiScaleY = dpiY / 96.0;
        }

        Left = bounds.Left / dpiScaleX;
        Top = bounds.Top / dpiScaleY;
        Width = bounds.Width / dpiScaleX;
        Height = bounds.Height / dpiScaleY;
    }

    public void UpdateVisualFrame(
        MediaColor primary,
        MediaColor secondary,
        double bassLevel,
        double beatPulse,
        double baseThickness,
        double maxOpacity,
        RimPresetMode preset,
        double cornerRadius,
        double deltaSeconds)
    {
        double clampedBass = Math.Clamp(bassLevel, 0.0, 1.0);
        double clampedPulse = Math.Clamp(beatPulse, 0.0, 1.0);

        double speed = preset switch
        {
            RimPresetMode.Ambient => 0.20 + (clampedBass * 0.28),
            RimPresetMode.Pulse => 0.42 + (clampedPulse * 1.55),
            _ => 0.30 + (clampedBass * 0.78) + (clampedPulse * 0.70)
        };

        _gradientAngleRad = (_gradientAngleRad + (deltaSeconds * speed)) % (Math.PI * 2.0);

        double dx = Math.Cos(_gradientAngleRad) * 0.5;
        double dy = Math.Sin(_gradientAngleRad) * 0.5;
        InnerGradientBrush.StartPoint = new WpfPoint(0.5 - dx, 0.5 - dy);
        InnerGradientBrush.EndPoint = new WpfPoint(0.5 + dx, 0.5 + dy);

        // Smoothly orbit primary & secondary hues across the 4 screen edges
        double waveA = 0.5 + (0.5 * Math.Sin(_gradientAngleRad));
        double waveB = 0.5 + (0.5 * Math.Cos(_gradientAngleRad));
        MediaColor edgeA = LerpColor(primary, secondary, waveA);
        MediaColor edgeB = LerpColor(secondary, primary, waveB);
        MediaColor hotCore = BlendTowardWhite(primary, 0.50 + (clampedPulse * 0.32));

        double reactiveBoost = preset switch
        {
            RimPresetMode.Ambient => (clampedBass * 0.48) + (clampedPulse * 0.26),
            RimPresetMode.Pulse => (clampedBass * 0.55) + (clampedPulse * 1.48),
            _ => (clampedBass * 0.92) + (clampedPulse * 0.96)
        };

        // Wide, plush Lumn-style inward edge glow (58px -> 168px reactive spread)
        double glowDepth = Math.Clamp(42.0 + (baseThickness * 5.2) + (reactiveBoost * 54.0), 44.0, 176.0);
        TopGlow.Height = glowDepth;
        BottomGlow.Height = glowDepth;
        LeftGlow.Width = glowDepth;
        RightGlow.Width = glowDepth;

        byte edgeAlpha = (byte)Math.Clamp(178 + (reactiveBoost * 75), 140, 252);
        byte midAlpha = (byte)Math.Clamp(78 + (reactiveBoost * 62), 55, 165);
        byte tailAlpha = (byte)Math.Clamp(22 + (reactiveBoost * 24), 14, 62);

        TopStop0.Color = WithAlpha(edgeA, edgeAlpha);
        TopStop1.Color = WithAlpha(edgeB, midAlpha);
        TopStop2.Color = WithAlpha(edgeA, tailAlpha);

        BottomStop0.Color = WithAlpha(edgeB, edgeAlpha);
        BottomStop1.Color = WithAlpha(edgeA, midAlpha);
        BottomStop2.Color = WithAlpha(edgeB, tailAlpha);

        LeftStop0.Color = WithAlpha(edgeA, edgeAlpha);
        LeftStop1.Color = WithAlpha(edgeB, midAlpha);
        LeftStop2.Color = WithAlpha(edgeA, tailAlpha);

        RightStop0.Color = WithAlpha(edgeB, edgeAlpha);
        RightStop1.Color = WithAlpha(edgeA, midAlpha);
        RightStop2.Color = WithAlpha(edgeB, tailAlpha);

        InnerStop1.Color = hotCore;
        InnerStop2.Color = primary;
        InnerStop3.Color = secondary;

        double innerThickness = Math.Clamp(2.0 + (baseThickness * 0.16) + (clampedPulse * 2.4), 1.8, 6.5);
        InnerRimBorder.BorderThickness = new Thickness(innerThickness);
        InnerRimBorder.CornerRadius = new CornerRadius(Math.Clamp(cornerRadius, 0.0, 32.0));

        double baseFloor = preset == RimPresetMode.Pulse ? 0.34 : 0.60;
        double intensity = Math.Clamp(baseFloor + (reactiveBoost * 0.42), 0.25, 1.0) * Math.Clamp(maxOpacity, 0.20, 1.0);

        double bloomOpacity = Math.Clamp(intensity * 0.94, 0.20, 1.0);
        TopGlow.Opacity = bloomOpacity;
        BottomGlow.Opacity = bloomOpacity;
        LeftGlow.Opacity = bloomOpacity;
        RightGlow.Opacity = bloomOpacity;
        InnerRimBorder.Opacity = Math.Clamp(intensity * 1.05, 0.28, 1.0);
    }

    private static MediaColor WithAlpha(MediaColor c, byte a) => MediaColor.FromArgb(a, c.R, c.G, c.B);

    private static MediaColor LerpColor(MediaColor a, MediaColor b, double t)
    {
        double f = Math.Clamp(t, 0.0, 1.0);
        return MediaColor.FromRgb(
            (byte)(a.R + ((b.R - a.R) * f)),
            (byte)(a.G + ((b.G - a.G) * f)),
            (byte)(a.B + ((b.B - a.B) * f)));
    }

    private static MediaColor BlendTowardWhite(MediaColor c, double factor)
    {
        double f = Math.Clamp(factor, 0.0, 1.0);
        return MediaColor.FromRgb(
            (byte)(c.R + ((255 - c.R) * f)),
            (byte)(c.G + ((255 - c.G) * f)),
            (byte)(c.B + ((255 - c.B) * f)));
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct POINT { public int X; public int Y; }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern int GetWindowLong(IntPtr hWnd, int nIndex);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern int SetWindowLong(IntPtr hWnd, int nIndex, int dwNewLong);

    [DllImport("user32.dll")]
    private static extern IntPtr MonitorFromPoint(POINT pt, uint dwFlags);

    [DllImport("shcore.dll")]
    private static extern int GetDpiForMonitor(IntPtr hmonitor, int dpiType, out uint dpiX, out uint dpiY);
}
