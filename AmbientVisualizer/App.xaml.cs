using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Media;
using System.Windows.Threading;
using AmbientVisualizer.Services;
using Forms = System.Windows.Forms;
using MediaColor = System.Windows.Media.Color;
using WpfApplication = System.Windows.Application;

namespace AmbientVisualizer;

public partial class App : WpfApplication
{
    private SettingsManager _settingsManager = null!;
    private VisualizerSettings _settings = null!;
    private AudioBeatAnalyzer _audioAnalyzer = null!;
    private MediaSessionService _mediaService = null!;
    private ColorExtractor _colorExtractor = null!;
    private LyricsService _lyricsService = null!;
    private TrayManager _trayManager = null!;

    private readonly List<OverlayWindow> _overlayWindows = new();
    private MiniPlayerWindow? _miniPlayerWindow;
    private AmbientStageWindow? _ambientStageWindow;
    private KineticLyricsWindow? _kineticLyricsWindow;
    private SettingsWindow? _settingsWindow;

    private readonly Stopwatch _frameClock = Stopwatch.StartNew();
    private double _lastFrameSeconds;
    private DispatcherTimer? _fullscreenCheckTimer;
    private DispatcherTimer? _clockTimer;

    private bool _isFullscreenSuppressed;
    private MediaTrackInfo _currentTrack = MediaTrackInfo.Empty;
    private IReadOnlyList<LyricLine> _currentLyrics = Array.Empty<LyricLine>();
    private string _currentLyricText = string.Empty;
    private CancellationTokenSource? _lyricsCts;

    private MediaColor _targetPrimary = MediaColor.FromRgb(245, 158, 11);
    private MediaColor _targetSecondary = MediaColor.FromRgb(234, 88, 12);
    private MediaColor _displayPrimary = MediaColor.FromRgb(245, 158, 11);
    private MediaColor _displaySecondary = MediaColor.FromRgb(234, 88, 12);

    protected override async void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);

        _settingsManager = new SettingsManager();
        _settings = _settingsManager.Load();
        _colorExtractor = new ColorExtractor();
        _lyricsService = new LyricsService();
        _audioAnalyzer = new AudioBeatAnalyzer();
        _mediaService = new MediaSessionService();

        ApplyColorTargetsFromSettings();

        _audioAnalyzer.Sensitivity = _settings.BassSensitivity;
        _audioAnalyzer.Start();

        _mediaService.TrackChanged += OnTrackChanged;
        _mediaService.PlaybackStateChanged += OnPlaybackStateChanged;
        _mediaService.TimelineUpdated += OnTimelineUpdated;
        await _mediaService.InitializeAsync();

        _miniPlayerWindow = new MiniPlayerWindow(_mediaService, _settings);
        _miniPlayerWindow.OpenSettingsRequested += ShowSettingsWindow;
        _miniPlayerWindow.OpenStageRequested += ShowAmbientStage;
        _miniPlayerWindow.OpenLyricsRequested += ToggleKineticLyrics;
        _miniPlayerWindow.SyncOffsetAdjusted += deltaMs =>
        {
            _settings.LyricsSyncOffsetMs = Math.Clamp(_settings.LyricsSyncOffsetMs + deltaMs, -2000, 2000);
            _settingsManager.Save(_settings);
            _miniPlayerWindow?.UpdateSyncOffsetLabel(_settings.LyricsSyncOffsetMs);
            _settingsWindow?.RefreshFromSettings(_settings);
        };

        _ambientStageWindow = new AmbientStageWindow(_mediaService, _settings);
        _ambientStageWindow.ApplyAccentColors(_displayPrimary, _displaySecondary);
        _ambientStageWindow.OpenLyricsRequested += ToggleKineticLyrics;
        _ambientStageWindow.OpenAdvancedSettingsRequested += ShowSettingsWindow;
        _ambientStageWindow.MinimizeToDesktopRequested += HideFullScreenStages;
        _ambientStageWindow.ExitAppRequested += ShutdownApplication;
        _ambientStageWindow.SettingsUpdated += OnSettingsChanged;

        _kineticLyricsWindow = new KineticLyricsWindow();
        _kineticLyricsWindow.ApplyAccentColors(_displayPrimary, _displaySecondary);
        _kineticLyricsWindow.UpdateSyncOffsetLabel(_settings.LyricsSyncOffsetMs);
        _kineticLyricsWindow.BackToStageRequested += ShowAmbientStage;
        _kineticLyricsWindow.OpenSettingsRequested += ShowSettingsWindow;
        _kineticLyricsWindow.ExitRequested += HideFullScreenStages;
        _kineticLyricsWindow.SyncOffsetAdjusted += AdjustLyricsSyncOffset;

        // Open the full Ambient Rim app stage immediately on launch (user can switch to Desktop Mini-Player anytime)
        _ambientStageWindow.Show();
        _ambientStageWindow.Activate();

        RebuildOverlayWindows();

        _trayManager = new TrayManager();
        _trayManager.ToggleOverlayRequested += ToggleOverlay;
        _trayManager.ToggleMiniPlayerRequested += ToggleMiniPlayer;
        _trayManager.ToggleAmbientStageRequested += ToggleAmbientStage;
        _trayManager.ToggleKineticLyricsRequested += ToggleKineticLyrics;
        _trayManager.OpenSettingsRequested += ShowSettingsWindow;
        _trayManager.ExitRequested += ShutdownApplication;
        SyncTrayState();

        _fullscreenCheckTimer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(950) };
        _fullscreenCheckTimer.Tick += (_, _) => EvaluateFullscreenAutoHide();
        _fullscreenCheckTimer.Start();

        _clockTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(1) };
        _clockTimer.Tick += (_, _) => _kineticLyricsWindow?.UpdateClock();
        _clockTimer.Start();

        CompositionTarget.Rendering += OnCompositionRendering;
    }

    private void OnCompositionRendering(object? sender, EventArgs e)
    {
        double nowSec = _frameClock.Elapsed.TotalSeconds;
        double delta = Math.Clamp(nowSec - _lastFrameSeconds, 0.001, 0.1);
        _lastFrameSeconds = nowSec;

        // Smoothly interpolate rim & kinetic accent colors toward active album or custom target
        double colorLerp = Math.Clamp(delta * 5.0, 0.02, 0.25);
        _displayPrimary = LerpColor(_displayPrimary, _targetPrimary, colorLerp);
        _displaySecondary = LerpColor(_displaySecondary, _targetSecondary, colorLerp);

        bool renderActive = _settings.OverlayEnabled && !_isFullscreenSuppressed;
        double bass = _audioAnalyzer.CurrentBassLevel;
        double pulse = _audioAnalyzer.CurrentBeatPulse;

        foreach (OverlayWindow overlay in _overlayWindows)
        {
            if (renderActive)
            {
                if (!overlay.IsVisible) overlay.Show();
                overlay.UpdateVisualFrame(
                    _displayPrimary,
                    _displaySecondary,
                    bass,
                    pulse,
                    _settings.GlowThickness,
                    _settings.GlowOpacity,
                    _settings.RimPreset,
                    _settings.RimCornerRadius,
                    delta);
            }
            else if (overlay.IsVisible)
            {
                overlay.Hide();
            }
        }

        // Compute monotonic interpolated playback position for frame-accurate lyrics & motion sync
        TimeSpan currentPos = _mediaService.GetInterpolatedPosition();
        double adjustedMs = currentPos.TotalMilliseconds + _settings.LyricsSyncOffsetMs;

        string activeLineText = string.Empty;
        double lineProgress01 = 0.0;
        double vocalProgress01 = 0.0;

        if (_currentLyrics.Count > 0)
        {
            int idx = LyricsService.FindActiveLineIndex(_currentLyrics, TimeSpan.FromMilliseconds(adjustedMs));
            if (idx >= 0)
            {
                LyricLine activeLine = _currentLyrics[idx];
                activeLineText = activeLine.Text;

                double lineStartMs = activeLine.Timestamp.TotalMilliseconds;
                double nextEventMs = activeLine.ExplicitEnd.HasValue
                    ? activeLine.ExplicitEnd.Value.TotalMilliseconds
                    : (idx + 1 < _currentLyrics.Count
                        ? _currentLyrics[idx + 1].Timestamp.TotalMilliseconds
                        : Math.Max(lineStartMs + 3200.0, _currentTrack.Duration.TotalMilliseconds));

                double rawSpanMs = Math.Max(450.0, nextEventMs - lineStartMs);

                // Estimate natural singing duration from word & character count so long instrumental gaps
                // never stretch a 4-word line across 10+ seconds, while quick bars stay crisp and on-beat.
                string[] words = activeLineText.Split(' ', StringSplitOptions.RemoveEmptyEntries);
                int wordCount = Math.Max(1, words.Length);
                int charCount = activeLineText.Length;
                double estimatedVocalMs = Math.Max(1350.0, (wordCount * 360.0) + (charCount * 34.0));
                double vocalSpanMs = Math.Clamp(Math.Min(rawSpanMs * 0.90, estimatedVocalMs), 420.0, rawSpanMs);

                double elapsedInLineMs = Math.Max(0.0, adjustedMs - lineStartMs);
                lineProgress01 = Math.Clamp(elapsedInLineMs / rawSpanMs, 0.0, 1.0);
                vocalProgress01 = Math.Clamp(elapsedInLineMs / vocalSpanMs, 0.0, 1.0);
            }
        }

        if (!string.Equals(activeLineText, _currentLyricText, StringComparison.Ordinal))
        {
            _currentLyricText = activeLineText;
            _miniPlayerWindow?.UpdateActiveLyric(activeLineText);
            _ambientStageWindow?.UpdateActiveLyric(activeLineText);
        }

        // Frame-locked 60fps beat pulse & bass-breathing across all active views
        _miniPlayerWindow?.UpdateBeatMotion(bass, pulse, _displayPrimary, _displaySecondary);

        if (_ambientStageWindow is { IsVisible: true })
        {
            _ambientStageWindow.UpdateBeatMotion(bass, pulse, _displayPrimary);
        }

        if (_kineticLyricsWindow is { IsVisible: true })
        {
            _kineticLyricsWindow.UpdateFrameSync(
                string.IsNullOrWhiteSpace(activeLineText) ? _currentTrack.CleanedTitle : activeLineText,
                lineProgress01,
                vocalProgress01,
                bass,
                pulse,
                delta);
        }
    }

    private void OnTrackChanged(object? sender, MediaTrackInfo track)
    {
        Dispatcher.InvokeAsync(async () =>
        {
            _currentTrack = track;
            _miniPlayerWindow?.UpdateTrackInfo(track);
            _ambientStageWindow?.UpdateTrackInfo(track);
            _kineticLyricsWindow?.UpdateTrackFooter(track);

            if (_settings.UseDynamicAlbumColors && track.AlbumArtBytes is { Length: > 0 })
            {
                var (primary, secondary) = _colorExtractor.ExtractVibrantPair(
                    track.AlbumArtBytes,
                    ColorExtractor.ParseHexColor(_settings.CustomPrimaryColorHex, MediaColor.FromRgb(245, 158, 11)),
                    ColorExtractor.ParseHexColor(_settings.CustomSecondaryColorHex, MediaColor.FromRgb(234, 88, 12)));

                _targetPrimary = primary;
                _targetSecondary = secondary;
                _miniPlayerWindow?.ApplyAccentColors(primary, secondary);
                _ambientStageWindow?.ApplyAccentColors(primary, secondary);
                _kineticLyricsWindow?.ApplyAccentColors(primary, secondary);
            }
            else
            {
                ApplyColorTargetsFromSettings();
            }

            _kineticLyricsWindow?.ConfigureSongTheme(track, _currentLyrics, _targetPrimary, _targetSecondary);
            await FetchLyricsForTrackAsync(track);
        });
    }

    private void OnPlaybackStateChanged(object? sender, bool isPlaying)
    {
        Dispatcher.InvokeAsync(() =>
        {
            _miniPlayerWindow?.UpdatePlaybackState(isPlaying);
            _ambientStageWindow?.UpdatePlaybackState(isPlaying);
        });
    }

    private void OnTimelineUpdated(object? sender, MediaTimelineInfo timeline)
    {
        Dispatcher.InvokeAsync(() =>
        {
            _miniPlayerWindow?.UpdateTimeline(timeline.Position, timeline.Duration);
            _ambientStageWindow?.UpdateTimeline(timeline.Position, timeline.Duration);
        });
    }

    private async Task FetchLyricsForTrackAsync(MediaTrackInfo track)
    {
        _lyricsCts?.Cancel();
        _lyricsCts?.Dispose();
        _lyricsCts = new CancellationTokenSource();
        CancellationToken ct = _lyricsCts.Token;

        _currentLyrics = Array.Empty<LyricLine>();
        _currentLyricText = string.Empty;

        if (string.IsNullOrWhiteSpace(track.CleanedTitle))
        {
            _miniPlayerWindow?.UpdateActiveLyric("Play music in any app to sync lyrics");
            _ambientStageWindow?.UpdateActiveLyric("Play music in any app to sync lyrics");
            return;
        }

        _miniPlayerWindow?.UpdateActiveLyric("Searching LRCLIB...");
        _ambientStageWindow?.UpdateActiveLyric("Searching LRCLIB...");

        try
        {
            IReadOnlyList<LyricLine> lines = await _lyricsService.GetSyncedLyricsAsync(
                track.CleanedTitle,
                track.Artist,
                track.Album,
                track.Duration.TotalSeconds,
                ct);

            if (ct.IsCancellationRequested) return;

            _currentLyrics = lines;
            _kineticLyricsWindow?.ConfigureSongTheme(track, lines, _targetPrimary, _targetSecondary);
            if (lines.Count == 0)
            {
                _miniPlayerWindow?.UpdateActiveLyric("No synced lyrics found for this track");
                _ambientStageWindow?.UpdateActiveLyric("No synced lyrics found for this track");
            }
        }
        catch (OperationCanceledException)
        {
            // Superseded by newer track change
        }
        catch
        {
            _miniPlayerWindow?.UpdateActiveLyric("Lyrics service offline");
            _ambientStageWindow?.UpdateActiveLyric("Lyrics service offline");
        }
    }

    private void RebuildOverlayWindows()
    {
        foreach (OverlayWindow w in _overlayWindows)
        {
            w.Close();
        }
        _overlayWindows.Clear();

        Forms.Screen[] screens = Forms.Screen.AllScreens;
        IEnumerable<Forms.Screen> targetScreens = _settings.MonitorMode switch
        {
            MonitorTargetMode.AllMonitors => screens,
            MonitorTargetMode.SpecificMonitor when !string.IsNullOrWhiteSpace(_settings.SpecificMonitorDeviceName) =>
                screens.Where(s => string.Equals(s.DeviceName, _settings.SpecificMonitorDeviceName, StringComparison.OrdinalIgnoreCase))
                       .DefaultIfEmpty(Forms.Screen.PrimaryScreen ?? screens[0]),
            _ => new[] { Forms.Screen.PrimaryScreen ?? screens[0] }
        };

        foreach (Forms.Screen screen in targetScreens)
        {
            var overlay = new OverlayWindow(screen);
            if (_settings.OverlayEnabled && !_isFullscreenSuppressed)
            {
                overlay.Show();
            }
            _overlayWindows.Add(overlay);
        }
    }

    private void ApplyColorTargetsFromSettings()
    {
        _targetPrimary = ColorExtractor.ParseHexColor(_settings.CustomPrimaryColorHex, MediaColor.FromRgb(245, 158, 11));
        _targetSecondary = ColorExtractor.ParseHexColor(_settings.CustomSecondaryColorHex, MediaColor.FromRgb(234, 88, 12));
        _miniPlayerWindow?.ApplyAccentColors(_targetPrimary, _targetSecondary);
        _ambientStageWindow?.ApplyAccentColors(_targetPrimary, _targetSecondary);
        _kineticLyricsWindow?.ApplyAccentColors(_targetPrimary, _targetSecondary);
    }

    private void SyncTrayState()
    {
        _trayManager.UpdateCheckedStates(
            _settings.OverlayEnabled,
            _settings.MiniPlayerVisible,
            _ambientStageWindow?.IsVisible ?? false,
            _kineticLyricsWindow?.IsVisible ?? false);
    }

    private void ToggleOverlay()
    {
        _settings.OverlayEnabled = !_settings.OverlayEnabled;
        _settingsManager.Save(_settings);
        SyncTrayState();
        _settingsWindow?.RefreshFromSettings(_settings);
    }

    private void ToggleMiniPlayer()
    {
        _settings.MiniPlayerVisible = !_settings.MiniPlayerVisible;
        _settingsManager.Save(_settings);

        if (_miniPlayerWindow != null)
        {
            if (_settings.MiniPlayerVisible) _miniPlayerWindow.Show();
            else _miniPlayerWindow.Hide();
        }

        SyncTrayState();
        _settingsWindow?.RefreshFromSettings(_settings);
    }

    private void ShowAmbientStage()
    {
        if (_ambientStageWindow == null) return;
        _kineticLyricsWindow?.Hide();
        _ambientStageWindow.ApplyAccentColors(_displayPrimary, _displaySecondary);
        _ambientStageWindow.UpdateTrackInfo(_currentTrack);
        _ambientStageWindow.UpdateActiveLyric(_currentLyricText);
        _ambientStageWindow.Show();
        _ambientStageWindow.Activate();
        _miniPlayerWindow?.Hide();
        SyncTrayState();
    }

    private void ToggleAmbientStage()
    {
        if (_ambientStageWindow == null) return;
        if (_ambientStageWindow.IsVisible)
        {
            HideFullScreenStages();
        }
        else
        {
            ShowAmbientStage();
        }
    }

    private void HideFullScreenStages()
    {
        _ambientStageWindow?.Hide();
        _kineticLyricsWindow?.Hide();
        if (_settings.MiniPlayerVisible)
        {
            _miniPlayerWindow?.Show();
        }
        SyncTrayState();
    }

    private void ToggleKineticLyrics()
    {
        if (_kineticLyricsWindow == null) return;

        if (_kineticLyricsWindow.IsVisible)
        {
            _kineticLyricsWindow.Hide();
            if (_settings.MiniPlayerVisible && !(_ambientStageWindow?.IsVisible ?? false))
            {
                _miniPlayerWindow?.Show();
            }
        }
        else
        {
            _ambientStageWindow?.Hide();
            _miniPlayerWindow?.Hide();
            _kineticLyricsWindow.ApplyAccentColors(_displayPrimary, _displaySecondary);
            _kineticLyricsWindow.UpdateTrackFooter(_currentTrack);
            _kineticLyricsWindow.Show();
            _kineticLyricsWindow.Activate();
        }

        SyncTrayState();
    }

    private void ShowSettingsWindow()
    {
        if (_settingsWindow == null || !_settingsWindow.IsLoaded)
        {
            _settingsWindow = new SettingsWindow(_settings, OnSettingsChanged);
            _settingsWindow.Topmost = true;
            _settingsWindow.Closed += (_, _) => _settingsWindow = null;
            _settingsWindow.Show();
        }
        else
        {
            _settingsWindow.Activate();
        }
    }

    private void OnSettingsChanged(VisualizerSettings updated, bool monitorsChanged)
    {
        _settings = updated;
        _settingsManager.Save(_settings);
        _audioAnalyzer.Sensitivity = _settings.BassSensitivity;

        if (!_settings.UseDynamicAlbumColors || _currentTrack.AlbumArtBytes is not { Length: > 0 })
        {
            ApplyColorTargetsFromSettings();
        }
        else
        {
            var (p, s) = _colorExtractor.ExtractVibrantPair(
                _currentTrack.AlbumArtBytes,
                ColorExtractor.ParseHexColor(_settings.CustomPrimaryColorHex, MediaColor.FromRgb(245, 158, 11)),
                ColorExtractor.ParseHexColor(_settings.CustomSecondaryColorHex, MediaColor.FromRgb(234, 88, 12)));
            _targetPrimary = p;
            _targetSecondary = s;
            _miniPlayerWindow?.ApplyAccentColors(p, s);
            _ambientStageWindow?.ApplyAccentColors(p, s);
            _kineticLyricsWindow?.ApplyAccentColors(p, s);
        }

        if (_miniPlayerWindow != null)
        {
            bool stageOpen = (_ambientStageWindow?.IsVisible ?? false) || (_kineticLyricsWindow?.IsVisible ?? false);
            if (_settings.MiniPlayerVisible && !_miniPlayerWindow.IsVisible && !stageOpen) _miniPlayerWindow.Show();
            else if (!_settings.MiniPlayerVisible && _miniPlayerWindow.IsVisible) _miniPlayerWindow.Hide();
            _miniPlayerWindow.UpdateSyncOffsetLabel(_settings.LyricsSyncOffsetMs);
        }

        _ambientStageWindow?.SyncControlsFromSettings(_settings);
        _kineticLyricsWindow?.UpdateSyncOffsetLabel(_settings.LyricsSyncOffsetMs);
        _settingsWindow?.RefreshFromSettings(_settings);

        if (monitorsChanged)
        {
            RebuildOverlayWindows();
        }

        SyncTrayState();
    }

    private void AdjustLyricsSyncOffset(int deltaMs)
    {
        _settings.LyricsSyncOffsetMs = Math.Clamp(_settings.LyricsSyncOffsetMs + deltaMs, -2000, 2000);
        _settingsManager.Save(_settings);
        _miniPlayerWindow?.UpdateSyncOffsetLabel(_settings.LyricsSyncOffsetMs);
        _kineticLyricsWindow?.UpdateSyncOffsetLabel(_settings.LyricsSyncOffsetMs);
        _ambientStageWindow?.SyncControlsFromSettings(_settings);
        _settingsWindow?.RefreshFromSettings(_settings);
    }

    private void EvaluateFullscreenAutoHide()
    {
        if (!_settings.AutoHideInFullscreen)
        {
            _isFullscreenSuppressed = false;
            return;
        }

        _isFullscreenSuppressed = IsExclusiveFullscreenGameActive();
    }

    /// <summary>
    /// Detects genuine exclusive/borderless fullscreen games or fullscreen videos while
    /// NEVER mistaking Windows Desktop (WorkerW / Progman / explorer.exe) or our own windows for a game.
    /// </summary>
    private bool IsExclusiveFullscreenGameActive()
    {
        try
        {
            // QUNS_RUNNING_D3D_FULL_SCREEN (3) = true Direct3D fullscreen game
            if (SHQueryUserNotificationState(out int state) == 0 && state == 3)
            {
                return true;
            }

            IntPtr fg = GetForegroundWindow();
            if (fg == IntPtr.Zero || fg == GetDesktopWindow() || fg == GetShellWindow())
            {
                return false;
            }

            // Never hide over our own windows
            GetWindowThreadProcessId(fg, out uint pid);
            if (pid == (uint)Environment.ProcessId)
            {
                return false;
            }

            // Never treat Windows Desktop, Taskbar, Live Wallpapers, or Explorer Shell as fullscreen games
            var classBuf = new StringBuilder(128);
            if (GetClassName(fg, classBuf, classBuf.Capacity) > 0)
            {
                string cls = classBuf.ToString();
                if (cls is "WorkerW" or "Progman" or "Shell_TrayWnd" or "Shell_SecondaryTrayWnd"
                    or "Windows.UI.Core.CoreWindow" or "NotifyIconOverflowWindow" or "XamlExplorerHostIslandWindow")
                {
                    return false;
                }
            }

            try
            {
                using Process proc = Process.GetProcessById((int)pid);
                string procName = proc.ProcessName.ToLowerInvariant();
                if (procName is "explorer" or "searchhost" or "startmenuexperiencehost" or "shellexperiencehost"
                    or "wallpaper32" or "wallpaper64" or "lively")
                {
                    return false;
                }
            }
            catch
            {
                // Ignore if process exited
            }

            // Require borderless style (no WS_CAPTION) AND full monitor coverage so normal maximized windows never hide the rim
            const int GWL_STYLE = -16;
            const int WS_CAPTION = 0x00C00000;
            int style = GetWindowLong(fg, GWL_STYLE);
            if ((style & WS_CAPTION) == WS_CAPTION)
            {
                return false;
            }

            if (GetWindowRect(fg, out RECT rect))
            {
                Forms.Screen screen = Forms.Screen.FromRectangle(
                    new System.Drawing.Rectangle(rect.Left, rect.Top, rect.Right - rect.Left, rect.Bottom - rect.Top));
                bool coversMonitor = rect.Left <= screen.Bounds.Left &&
                                     rect.Top <= screen.Bounds.Top &&
                                     rect.Right >= screen.Bounds.Right &&
                                     rect.Bottom >= screen.Bounds.Bottom;
                return coversMonitor;
            }
        }
        catch
        {
            // Ignore transient Win32 focus errors
        }

        return false;
    }

    private static MediaColor LerpColor(MediaColor a, MediaColor b, double t) =>
        MediaColor.FromRgb(
            (byte)(a.R + ((b.R - a.R) * t)),
            (byte)(a.G + ((b.G - a.G) * t)),
            (byte)(a.B + ((b.B - a.B) * t)));

    private void ShutdownApplication()
    {
        CompositionTarget.Rendering -= OnCompositionRendering;
        _fullscreenCheckTimer?.Stop();
        _clockTimer?.Stop();
        _lyricsCts?.Cancel();
        _lyricsCts?.Dispose();

        _audioAnalyzer.Dispose();
        _mediaService.Dispose();
        _lyricsService.Dispose();
        _trayManager.Dispose();

        foreach (OverlayWindow w in _overlayWindows) w.Close();
        _miniPlayerWindow?.Close();
        _ambientStageWindow?.Close();
        _kineticLyricsWindow?.Close();
        _settingsWindow?.Close();

        Shutdown();
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct RECT { public int Left, Top, Right, Bottom; }

    [DllImport("shell32.dll")]
    private static extern int SHQueryUserNotificationState(out int pquns);

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern IntPtr GetDesktopWindow();

    [DllImport("user32.dll")]
    private static extern IntPtr GetShellWindow();

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll", CharSet = CharSet.Auto)]
    private static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

    [DllImport("user32.dll")]
    private static extern int GetWindowLong(IntPtr hWnd, int nIndex);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
}
