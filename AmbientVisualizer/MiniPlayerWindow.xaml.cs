using System;
using System.IO;
using System.Windows;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using AmbientVisualizer.Services;
using MediaColor = System.Windows.Media.Color;

namespace AmbientVisualizer;

public partial class MiniPlayerWindow : Window
{
    private readonly MediaSessionService _mediaService;
    private double _smoothedArtScale = 1.0;

    public event Action? OpenSettingsRequested;
    public event Action? OpenStageRequested;
    public event Action? OpenLyricsRequested;
    public event Action<int>? SyncOffsetAdjusted;

    public MiniPlayerWindow(MediaSessionService mediaService, VisualizerSettings settings)
    {
        _mediaService = mediaService;
        InitializeComponent();

        Left = SystemParameters.WorkArea.Right - 430;
        Top = SystemParameters.WorkArea.Bottom - 265;
        UpdateSyncOffsetLabel(settings.LyricsSyncOffsetMs);
    }

    public void UpdateTrackInfo(MediaTrackInfo track)
    {
        TrackTitleText.Text = string.IsNullOrWhiteSpace(track.RawTitle) ? "No Active Media" : track.CleanedTitle;
        ArtistText.Text = string.IsNullOrWhiteSpace(track.Artist) ? "Play music in any app" : track.Artist;
        SourceAppText.Text = string.IsNullOrWhiteSpace(track.SourceLabel) ? "Listening for music" : track.SourceLabel;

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
                AlbumArtImage.Source = bmp;
            }
            catch
            {
                AlbumArtImage.Source = null;
            }
        }
        else
        {
            AlbumArtImage.Source = null;
        }
    }

    public void UpdatePlaybackState(bool isPlaying)
    {
        PlayIcon.Visibility = isPlaying ? Visibility.Collapsed : Visibility.Visible;
        PauseIcon.Visibility = isPlaying ? Visibility.Visible : Visibility.Collapsed;
    }

    public void UpdateTimeline(TimeSpan position, TimeSpan duration)
    {
        ElapsedText.Text = FormatDuration(position);
        DurationText.Text = FormatDuration(duration);

        double ratio = duration.TotalSeconds > 0.1
            ? Math.Clamp(position.TotalSeconds / duration.TotalSeconds, 0.0, 1.0)
            : 0.0;

        if (ProgressFill.Parent is FrameworkElement parent && parent.ActualWidth > 0)
        {
            ProgressFill.Width = parent.ActualWidth * ratio;
        }
    }

    public void UpdateActiveLyric(string lyricLine)
    {
        ActiveLyricText.Text = string.IsNullOrWhiteSpace(lyricLine)
            ? "Instrumental / waiting for next line"
            : lyricLine;
    }

    public void UpdateSyncOffsetLabel(int offsetMs)
    {
        SyncOffsetText.Text = offsetMs >= 0 ? $"+{offsetMs} ms" : $"{offsetMs} ms";
    }

    public void ApplyAccentColors(MediaColor primary, MediaColor secondary)
    {
        var primaryBrush = new SolidColorBrush(primary);
        SourceAppText.Foreground = primaryBrush;
        PlayPauseButton.Background = primaryBrush;
        ProgressFill.Background = new LinearGradientBrush(primary, secondary, 0);
        ActiveLyricText.Foreground = new SolidColorBrush(
            MediaColor.FromRgb(
                (byte)Math.Min(255, primary.R + 70),
                (byte)Math.Min(255, primary.G + 70),
                (byte)Math.Min(255, primary.B + 70)));
    }

    public void UpdateBeatMotion(double bassLevel, double beatPulse, MediaColor primary, MediaColor secondary)
    {
        double target = 1.0 + (Math.Clamp(bassLevel, 0.0, 1.0) * 0.035) + (Math.Clamp(beatPulse, 0.0, 1.0) * 0.048);
        _smoothedArtScale += (target - _smoothedArtScale) * 0.25;
        ArtBeatScale.ScaleX = _smoothedArtScale;
        ArtBeatScale.ScaleY = _smoothedArtScale;

        byte borderAlpha = (byte)Math.Clamp(62 + (bassLevel * 72) + (beatPulse * 95), 55, 225);
        CardBorder.BorderBrush = new SolidColorBrush(MediaColor.FromArgb(borderAlpha, primary.R, primary.G, primary.B));
    }

    private static string FormatDuration(TimeSpan ts)
    {
        int totalSec = Math.Max(0, (int)Math.Floor(ts.TotalSeconds));
        return $"{totalSec / 60}:{totalSec % 60:00}";
    }

    private void OnDragWindow(object sender, MouseButtonEventArgs e)
    {
        if (e.ChangedButton == MouseButton.Left)
        {
            DragMove();
        }
    }

    private async void OnPlayPauseClick(object sender, RoutedEventArgs e) => await _mediaService.TogglePlayPauseAsync();
    private async void OnPreviousClick(object sender, RoutedEventArgs e) => await _mediaService.SkipPreviousAsync();
    private async void OnNextClick(object sender, RoutedEventArgs e) => await _mediaService.SkipNextAsync();
    private async void OnSeekBackClick(object sender, RoutedEventArgs e) => await _mediaService.SeekRelativeAsync(TimeSpan.FromSeconds(-15));
    private async void OnSeekForwardClick(object sender, RoutedEventArgs e) => await _mediaService.SeekRelativeAsync(TimeSpan.FromSeconds(15));
    private void OnOffsetMinusClick(object sender, RoutedEventArgs e) => SyncOffsetAdjusted?.Invoke(-100);
    private void OnOffsetPlusClick(object sender, RoutedEventArgs e) => SyncOffsetAdjusted?.Invoke(100);
    private void OnSettingsClick(object sender, RoutedEventArgs e) => OpenSettingsRequested?.Invoke();
    private void OnOpenStageClick(object sender, RoutedEventArgs e) => OpenStageRequested?.Invoke();
    private void OnOpenLyricsClick(object sender, RoutedEventArgs e) => OpenLyricsRequested?.Invoke();
}
