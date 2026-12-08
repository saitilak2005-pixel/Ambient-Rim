using System;
using Drawing = System.Drawing;
using Forms = System.Windows.Forms;

namespace AmbientVisualizer.Services;

public sealed class TrayManager : IDisposable
{
    private readonly Forms.NotifyIcon _notifyIcon;
    private readonly Forms.ToolStripMenuItem _overlayItem;
    private readonly Forms.ToolStripMenuItem _miniPlayerItem;
    private readonly Forms.ToolStripMenuItem _ambientStageItem;
    private readonly Forms.ToolStripMenuItem _kineticLyricsItem;
    private readonly Drawing.Icon _generatedIcon;

    public event Action? ToggleOverlayRequested;
    public event Action? ToggleMiniPlayerRequested;
    public event Action? ToggleAmbientStageRequested;
    public event Action? ToggleKineticLyricsRequested;
    public event Action? OpenSettingsRequested;
    public event Action? ExitRequested;

    public TrayManager()
    {
        _generatedIcon = CreateNeonTrayIcon();

        var menu = new Forms.ContextMenuStrip();

        _overlayItem = new Forms.ToolStripMenuItem("Ambient Rim Overlay") { CheckOnClick = false };
        _overlayItem.Click += (_, _) => ToggleOverlayRequested?.Invoke();

        _miniPlayerItem = new Forms.ToolStripMenuItem("Floating Mini-Player") { CheckOnClick = false };
        _miniPlayerItem.Click += (_, _) => ToggleMiniPlayerRequested?.Invoke();

        _ambientStageItem = new Forms.ToolStripMenuItem("Full-Screen Ambient Stage") { CheckOnClick = false };
        _ambientStageItem.Click += (_, _) => ToggleAmbientStageRequested?.Invoke();

        _kineticLyricsItem = new Forms.ToolStripMenuItem("Kinetic Lyrics Mode") { CheckOnClick = false };
        _kineticLyricsItem.Click += (_, _) => ToggleKineticLyricsRequested?.Invoke();

        var settingsItem = new Forms.ToolStripMenuItem("Settings...");
        settingsItem.Click += (_, _) => OpenSettingsRequested?.Invoke();

        var exitItem = new Forms.ToolStripMenuItem("Exit");
        exitItem.Click += (_, _) => ExitRequested?.Invoke();

        menu.Items.Add(_overlayItem);
        menu.Items.Add(_miniPlayerItem);
        menu.Items.Add(_ambientStageItem);
        menu.Items.Add(_kineticLyricsItem);
        menu.Items.Add(new Forms.ToolStripSeparator());
        menu.Items.Add(settingsItem);
        menu.Items.Add(new Forms.ToolStripSeparator());
        menu.Items.Add(exitItem);

        _notifyIcon = new Forms.NotifyIcon
        {
            Icon = _generatedIcon,
            Text = "Ambient Rim Visualizer",
            ContextMenuStrip = menu,
            Visible = true
        };
        _notifyIcon.DoubleClick += (_, _) => ToggleAmbientStageRequested?.Invoke();
    }

    public void UpdateCheckedStates(bool overlayEnabled, bool miniPlayerVisible, bool ambientStageVisible, bool kineticLyricsVisible)
    {
        _overlayItem.Checked = overlayEnabled;
        _miniPlayerItem.Checked = miniPlayerVisible;
        _ambientStageItem.Checked = ambientStageVisible;
        _kineticLyricsItem.Checked = kineticLyricsVisible;
    }

    private static Drawing.Icon CreateNeonTrayIcon()
    {
        using var bmp = new Drawing.Bitmap(32, 32);
        using Drawing.Graphics g = Drawing.Graphics.FromImage(bmp);
        g.SmoothingMode = Drawing.Drawing2D.SmoothingMode.AntiAlias;
        g.Clear(Drawing.Color.FromArgb(12, 12, 16));

        using var outerPen = new Drawing.Pen(Drawing.Color.FromArgb(245, 158, 11), 4f);
        g.DrawRectangle(outerPen, 4, 4, 24, 24);

        using var innerPen = new Drawing.Pen(Drawing.Color.FromArgb(254, 243, 199), 1.6f);
        g.DrawRectangle(innerPen, 6, 6, 20, 20);

        IntPtr hIcon = bmp.GetHicon();
        return Drawing.Icon.FromHandle(hIcon);
    }

    public void Dispose()
    {
        _notifyIcon.Visible = false;
        _notifyIcon.Dispose();
        _generatedIcon.Dispose();
    }
}
