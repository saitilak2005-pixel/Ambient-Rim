using System;
using System.IO;
using System.Windows;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using AmbientVisualizer.Services;
using MediaColor = System.Windows.Media.Color;
using MediaBrushes = System.Windows.Media.Brushes;

namespace AmbientVisualizer;

public partial class AmbientStageWindow : Window
{
    private readonly MediaSessionService _mediaService;
    private VisualizerSettings _workingSettings;
    private bool _suppressSettings = true;
    private double _smoothedScale = 1.0;

    public event Action? OpenLyricsRequested;
    public event Action? OpenAdvancedSettingsRequested;
    public event Action? MinimizeToDesktopRequested;
    public event Action? ExitAppRequested;
    public event Action<VisualizerSettings, bool>? SettingsUpdated;

    public AmbientStageWindow(MediaSessionService mediaService, VisualizerSettings initialSettings)
    {
        _mediaService = mediaService;
        _workingSettings = initialSettings.Clone();
        InitializeComponent();
        SyncControlsFromSettings(_workingSettings);
    }

    public void SyncControlsFromSettings(VisualizerSettings settings)
    {
        _suppressSettings = true;
        _workingSettings = settings.Clone();

        StageDynamicColorCheck.IsChecked = _workingSettings.UseDynamicAlbumColors;
        StageAllMonitorsCheck.IsChecked = _workingSettings.MonitorMode == MonitorTargetMode.AllMonitors;
        StageFullscreenHideCheck.IsChecked = _workingSettings.AutoHideInFullscreen;

        StageSensSlider.Value = _workingSettings.BassSensitivity;
        StageThickSlider.Value = _workingSettings.GlowThickness;
        StageOpacitySlider.Value = _workingSettings.GlowOpacity;
        StageOffsetSlider.Value = _workingSettings.LyricsSyncOffsetMs;

        UpdatePresetHighlight(_workingSettings.RimPreset);
        UpdateSliderLabels();
        _suppressSettings = false;
    }

    public void ToggleInlineSettings()
    {
        InlineSettingsPanel.Visibility = InlineSettingsPanel.Visibility == Visibility.Visible
            ? Visibility.Collapsed
            : Visibility.Visible;
    }

    public void UpdateTrackInfo(MediaTrackInfo track)
    {
        StageTitleText.Text = string.IsNullOrWhiteSpace(track.RawTitle) ? "No Active Media" : track.CleanedTitle;
        string meta = string.IsNullOrWhiteSpace(track.Artist)
            ? "Play music in Spotify, Apple Music, or your browser"
            : $"{track.Artist}  ·  {track.SourceLabel}";
        StageArtistText.Text = meta;

        if (track.AlbumArtBytes is { Length: > 0 })
        {
            try
            {
                using var ms = new MemoryStream(track.AlbumArtBytes);
                var bmp = new BitmapImage();
                bmp.BeginInit();
                bmp.CacheOption = BitmapCacheOption.OnLoad;
                bmp.StreamSource = ms;
                bmp.EndInit();
                bmp.Freeze();
                StageAlbumArt.Source = bmp;
            }
            catch
            {
                StageAlbumArt.Source = null;
            }
        }
        else
        {
            StageAlbumArt.Source = null;
        }
    }

    public void UpdatePlaybackState(bool isPlaying)
    {
        StagePlayIcon.Visibility = isPlaying ? Visibility.Collapsed : Visibility.Visible;
        StagePauseIcon.Visibility = isPlaying ? Visibility.Visible : Visibility.Collapsed;
    }

    public void UpdateTimeline(TimeSpan position, TimeSpan duration)
    {
        StageElapsedText.Text = FormatDuration(position);
        StageDurationText.Text = FormatDuration(duration);

        double ratio = duration.TotalSeconds > 0.1
            ? Math.Clamp(position.TotalSeconds / duration.TotalSeconds, 0.0, 1.0)
            : 0.0;

        if (StageProgressFill.Parent is FrameworkElement parent && parent.ActualWidth > 0)
        {
            StageProgressFill.Width = parent.ActualWidth * ratio;
        }
    }

    public void UpdateActiveLyric(string lyricLine)
    {
        StageLyricText.Text = string.IsNullOrWhiteSpace(lyricLine)
            ? "Instrumental"
            : lyricLine;
    }

    public void ApplyAccentColors(MediaColor primary, MediaColor secondary)
    {
        var primaryBrush = new SolidColorBrush(primary);
        StagePlayPauseButton.Background = primaryBrush;
        StageProgressFill.Background = new LinearGradientBrush(primary, secondary, 0);
        LyricsSparkleIcon.Fill = primaryBrush;
        BrandIconPath.Fill = primaryBrush;
        BrandBadge.Background = new SolidColorBrush(MediaColor.FromArgb(36, primary.R, primary.G, primary.B));
        BrandBadge.BorderBrush = new SolidColorBrush(MediaColor.FromArgb(110, primary.R, primary.G, primary.B));

        StageLyricText.Foreground = new SolidColorBrush(
            MediaColor.FromRgb(
                (byte)Math.Min(255, primary.R + 70),
                (byte)Math.Min(255, primary.G + 70),
                (byte)Math.Min(255, primary.B + 70)));
        AuraStop0.Color = MediaColor.FromArgb(148, primary.R, primary.G, primary.B);
        AuraStop1.Color = MediaColor.FromArgb(48, secondary.R, secondary.G, secondary.B);
    }

    public void UpdateBeatMotion(double bassLevel, double beatPulse, MediaColor primary)
    {
        double target = 1.0 + (Math.Clamp(bassLevel, 0.0, 1.0) * 0.032) + (Math.Clamp(beatPulse, 0.0, 1.0) * 0.045);
        _smoothedScale += (target - _smoothedScale) * 0.24;
        StageArtScale.ScaleX = _smoothedScale;
        StageArtScale.ScaleY = _smoothedScale;
        CenterAura.Opacity = Math.Clamp(0.24 + (bassLevel * 0.24) + (beatPulse * 0.24), 0.18, 0.74);
        byte alpha = (byte)Math.Clamp(50 + (beatPulse * 115), 45, 195);
        StageArtFrame.BorderBrush = new SolidColorBrush(MediaColor.FromArgb(alpha, primary.R, primary.G, primary.B));
    }

    private void UpdatePresetHighlight(RimPresetMode preset)
    {
        var activeBg = MediaBrushes.White;
        var activeFg = MediaBrushes.Black;
        var idleBg = new SolidColorBrush(MediaColor.FromArgb(20, 255, 255, 255));
        var idleFg = new SolidColorBrush(MediaColor.FromRgb(228, 228, 231));

        PresetAmbientBtn.Background = preset == RimPresetMode.Ambient ? activeBg : idleBg;
        PresetAmbientBtn.Foreground = preset == RimPresetMode.Ambient ? activeFg : idleFg;
        PresetReactiveBtn.Background = preset == RimPresetMode.Reactive ? activeBg : idleBg;
        PresetReactiveBtn.Foreground = preset == RimPresetMode.Reactive ? activeFg : idleFg;
        PresetPulseBtn.Background = preset == RimPresetMode.Pulse ? activeBg : idleBg;
        PresetPulseBtn.Foreground = preset == RimPresetMode.Pulse ? activeFg : idleFg;
    }

    private void UpdateSliderLabels()
    {
        StageSensLabel.Text = $"{StageSensSlider.Value:0.00}x";
        StageThickLabel.Text = $"{StageThickSlider.Value:0} px";
        StageOpacityLabel.Text = $"{Math.Round(StageOpacitySlider.Value * 100)}%";
        int offset = (int)Math.Round(StageOffsetSlider.Value);
        StageOffsetLabel.Text = offset >= 0 ? $"+{offset} ms" : $"{offset} ms";
    }

    private void CommitInlineSettings(bool monitorsChanged)
    {
        if (_suppressSettings) return;

        _workingSettings.UseDynamicAlbumColors = StageDynamicColorCheck.IsChecked == true;
        _workingSettings.AutoHideInFullscreen = StageFullscreenHideCheck.IsChecked == true;
        _workingSettings.MonitorMode = StageAllMonitorsCheck.IsChecked == true
            ? MonitorTargetMode.AllMonitors
            : MonitorTargetMode.PrimaryMonitor;
        _workingSettings.BassSensitivity = StageSensSlider.Value;
        _workingSettings.GlowThickness = StageThickSlider.Value;
        _workingSettings.GlowOpacity = StageOpacitySlider.Value;
        _workingSettings.LyricsSyncOffsetMs = (int)Math.Round(StageOffsetSlider.Value);

        UpdateSliderLabels();
        SettingsUpdated?.Invoke(_workingSettings.Clone(), monitorsChanged);
    }

    private void SetPreset(RimPresetMode preset)
    {
        _workingSettings.RimPreset = preset;
        UpdatePresetHighlight(preset);
        SettingsUpdated?.Invoke(_workingSettings.Clone(), false);
    }

    private static string FormatDuration(TimeSpan ts)
    {
        int totalSec = Math.Max(0, (int)Math.Floor(ts.TotalSeconds));
        return $"{totalSec / 60}:{totalSec % 60:00}";
    }

    private void OnWindowKeyDown(object sender, System.Windows.Input.KeyEventArgs e)
    {
        if (e.Key == Key.Escape)
        {
            if (InlineSettingsPanel.Visibility == Visibility.Visible)
            {
                InlineSettingsPanel.Visibility = Visibility.Collapsed;
            }
            else
            {
                MinimizeToDesktopRequested?.Invoke();
            }
        }
    }

    private async void OnPlayPauseClick(object sender, RoutedEventArgs e) => await _mediaService.TogglePlayPauseAsync();
    private async void OnPreviousClick(object sender, RoutedEventArgs e) => await _mediaService.SkipPreviousAsync();
    private async void OnNextClick(object sender, RoutedEventArgs e) => await _mediaService.SkipNextAsync();
    private void OnLyricsClick(object sender, RoutedEventArgs e) => OpenLyricsRequested?.Invoke();
    private void OnToggleInlineSettingsClick(object sender, RoutedEventArgs e) => ToggleInlineSettings();
    private void OnAdvancedSettingsClick(object sender, RoutedEventArgs e) => OpenAdvancedSettingsRequested?.Invoke();
    private void OnMinimizeToDesktopClick(object sender, RoutedEventArgs e) => MinimizeToDesktopRequested?.Invoke();
    private void OnExitAppClick(object sender, RoutedEventArgs e) => ExitAppRequested?.Invoke();
    private void OnPresetAmbientClick(object sender, RoutedEventArgs e) => SetPreset(RimPresetMode.Ambient);
    private void OnPresetReactiveClick(object sender, RoutedEventArgs e) => SetPreset(RimPresetMode.Reactive);
    private void OnPresetPulseClick(object sender, RoutedEventArgs e) => SetPreset(RimPresetMode.Pulse);
    private void OnInlineSettingChanged(object sender, RoutedEventArgs e) => CommitInlineSettings(false);
    private void OnInlineMonitorChanged(object sender, RoutedEventArgs e) => CommitInlineSettings(true);
    private void OnInlineSliderChanged(object sender, RoutedPropertyChangedEventArgs<double> e) => CommitInlineSettings(false);

    private void OnColorSwatchClick(object sender, RoutedEventArgs e)
    {
        if (sender is FrameworkElement fe && fe.Tag is string pair)
        {
            string[] parts = pair.Split('|');
            if (parts.Length == 2)
            {
                _suppressSettings = true;
                StageDynamicColorCheck.IsChecked = false;
                _suppressSettings = false;

                _workingSettings.UseDynamicAlbumColors = false;
                _workingSettings.CustomPrimaryColorHex = parts[0];
                _workingSettings.CustomSecondaryColorHex = parts[1];
                SettingsUpdated?.Invoke(_workingSettings.Clone(), false);
            }
        }
    }
}
