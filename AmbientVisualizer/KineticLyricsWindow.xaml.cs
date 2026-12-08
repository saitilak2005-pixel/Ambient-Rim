using System;
using System.Collections.Generic;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Effects;
using System.Windows.Shapes;
using AmbientVisualizer.Services;
using MediaColor = System.Windows.Media.Color;
using MediaBrushes = System.Windows.Media.Brushes;
using WpfPath = System.Windows.Shapes.Path;
using WpfHorizontalAlignment = System.Windows.HorizontalAlignment;
using WpfOrientation = System.Windows.Controls.Orientation;

namespace AmbientVisualizer;

public enum KineticThemeWorld
{
    Constellation,
    Editorial,
    Cinema,
    KineticImpact,
    WaveRibbon
}

public partial class KineticLyricsWindow : Window
{
    private readonly List<FrameworkElement> _wordElements = new();
    private readonly List<(double Start, double End)> _wordTimeSlices = new();

    // Spatial canvas animation handles (Constellation & WaveRibbon)
    private readonly List<Line> _constellationLines = new();
    private readonly List<FrameworkElement> _constellationStars = new();
    private readonly List<double> _waveBaseY = new();
    private readonly List<double> _wavePhase = new();

    private MediaColor _primaryColor = MediaColor.FromRgb(245, 158, 11);
    private MediaColor _secondaryColor = MediaColor.FromRgb(234, 88, 12);
    private string _lastRenderedLine = string.Empty;
    private int _lineCounter;
    private double _smoothedScale = 1.0;
    private double _elapsedAnimSec;

    private bool _isAutoTheme = true;
    private KineticThemeWorld _autoMatchedWorld = KineticThemeWorld.Constellation;
    private KineticThemeWorld _activeWorld = KineticThemeWorld.Constellation;

    public event Action? BackToStageRequested;
    public event Action? OpenSettingsRequested;
    public event Action? ExitRequested;
    public event Action<int>? SyncOffsetAdjusted;

    private static readonly string[] VectorIconPaths =
    {
        "M12,2 L14.4,9.6 L22,12 L14.4,14.4 L12,22 L9.6,14.4 L2,12 L9.6,9.6 Z",
        "M12,21.35 L10.55,20.03 C5.4,15.36 2,12.28 2,8.5 C2,5.42 4.42,3 7.5,3 C9.24,3 10.91,3.81 12,5.09 C13.09,3.81 14.76,3 16.5,3 C19.58,3 22,5.42 22,8.5 C22,12.28 18.6,15.36 13.45,20.04 L12,21.35 Z",
        "M13.5,0.67 C13.5,0.67 14.24,3.32 14.24,5.47 C14.24,7.53 12.89,9.2 10.83,9.2 C8.76,9.2 7.2,7.53 7.2,5.47 L7.23,5.11 C5.21,7.51 4,10.62 4,14 C4,18.42 7.58,22 12,22 C16.42,22 20,18.42 20,14 C20,8.61 17.41,3.8 13.5,0.67 Z",
        "M12,3 V13.55 C11.41,13.21 10.73,13 10,13 C7.79,13 6,14.79 6,17 C6,19.21 7.79,21 10,21 C12.21,21 14,19.21 14,17 V7 H18 V3 H12 Z",
        "M12,2 L15.09,8.26 L22,9.27 L17,14.14 L18.18,21.02 L12,17.77 L5.82,21.02 L7,14.14 L2,9.27 L8.91,8.26 Z",
        "M13,2 L3,14 H12 L11,22 L21,10 H12 L13,2 Z"
    };

    private const string FourPointStarPath = "M12,0 L14.6,9.4 L24,12 L14.6,14.6 L12,24 L9.4,14.6 L0,12 L9.4,9.4 Z";

    public KineticLyricsWindow()
    {
        InitializeComponent();
        UpdateClock();
        UpdateThemeButtonLabel();
    }

    public void UpdateClock()
    {
        DateTime now = DateTime.Now;
        DateText.Text = now.ToString("ddd MMM d");
        ClockText.Text = now.ToString("HH:mm");
    }

    public void ApplyAccentColors(MediaColor primary, MediaColor secondary)
    {
        _primaryColor = primary;
        _secondaryColor = secondary;

        AuraStop0.Color = MediaColor.FromArgb(145, primary.R, primary.G, primary.B);
        AuraStop1.Color = MediaColor.FromArgb(42, secondary.R, secondary.G, secondary.B);
        LineProgressFill.Background = new LinearGradientBrush(primary, secondary, 0);

        if (!string.IsNullOrEmpty(_lastRenderedLine))
        {
            RebuildActiveComposition(_lastRenderedLine);
        }
    }

    public void UpdateTrackFooter(MediaTrackInfo track)
    {
        TrackFooterText.Text = string.IsNullOrWhiteSpace(track.RawTitle)
            ? "Play music in any app"
            : $"{track.CleanedTitle}  —  {track.Artist}";
    }

    public void UpdateSyncOffsetLabel(int offsetMs)
    {
        LyricsSyncOffsetText.Text = offsetMs >= 0 ? $"+{offsetMs} ms" : $"{offsetMs} ms";
    }

    /// <summary>
    /// Automatically analyzes the active song's cadence (words/sec), album art hue/mood, and lyric
    /// vocabulary so each song naturally gets the kinetic visual world that suits it best.
    /// </summary>
    public void ConfigureSongTheme(MediaTrackInfo track, IReadOnlyList<LyricLine> lyrics, MediaColor primary, MediaColor secondary)
    {
        _primaryColor = primary;
        _secondaryColor = secondary;
        _autoMatchedWorld = SelectBestThemeForSong(track, lyrics, primary);

        if (_isAutoTheme)
        {
            _activeWorld = _autoMatchedWorld;
        }

        UpdateThemeButtonLabel();
        if (!string.IsNullOrEmpty(_lastRenderedLine))
        {
            RebuildActiveComposition(_lastRenderedLine);
        }
    }

    public static KineticThemeWorld SelectBestThemeForSong(
        MediaTrackInfo track,
        IReadOnlyList<LyricLine> lyrics,
        MediaColor primary)
    {
        var scores = new Dictionary<KineticThemeWorld, double>
        {
            [KineticThemeWorld.Constellation] = 1.0,
            [KineticThemeWorld.Editorial] = 1.0,
            [KineticThemeWorld.Cinema] = 1.0,
            [KineticThemeWorld.KineticImpact] = 1.0,
            [KineticThemeWorld.WaveRibbon] = 1.0
        };

        // 1. Measure real vocal cadence (words per second) from synced LRC timestamps
        double wordsPerSec = EstimateVocalCadence(lyrics);
        if (wordsPerSec >= 2.7)
        {
            scores[KineticThemeWorld.KineticImpact] += 3.0;
            scores[KineticThemeWorld.Editorial] += 1.6;
        }
        else if (wordsPerSec >= 1.85)
        {
            scores[KineticThemeWorld.Editorial] += 2.2;
            scores[KineticThemeWorld.WaveRibbon] += 2.0;
        }
        else if (wordsPerSec > 0.1 && wordsPerSec <= 1.35)
        {
            scores[KineticThemeWorld.Constellation] += 2.6;
            scores[KineticThemeWorld.Cinema] += 2.4;
        }
        else
        {
            scores[KineticThemeWorld.Constellation] += 1.6;
            scores[KineticThemeWorld.WaveRibbon] += 1.4;
        }

        // 2. Analyze extracted album cover color hue & saturation
        RgbToHsl(primary, out double hue, out double sat, out _);
        if (hue is >= 195 and <= 275) // Deep blue, indigo, night violet
        {
            scores[KineticThemeWorld.Constellation] += 2.1;
            scores[KineticThemeWorld.WaveRibbon] += 1.6;
        }
        else if (hue is >= 275 and <= 345 && sat > 0.55) // Electric magenta / synth neon
        {
            scores[KineticThemeWorld.WaveRibbon] += 2.2;
            scores[KineticThemeWorld.KineticImpact] += 1.4;
        }
        else if (hue is >= 22 and <= 58) // Warm starlight gold / sunset amber
        {
            scores[KineticThemeWorld.Constellation] += 1.5;
            scores[KineticThemeWorld.Editorial] += 1.8;
        }
        else if (hue is < 22 or >= 345) // Crimson / intense red-orange
        {
            scores[KineticThemeWorld.KineticImpact] += 1.8;
            scores[KineticThemeWorld.Cinema] += 1.4;
        }
        else // Emerald / teal / cyan
        {
            scores[KineticThemeWorld.WaveRibbon] += 2.1;
            scores[KineticThemeWorld.Constellation] += 1.3;
        }

        // 3. Lightweight mood signal from title + first 14 lyric lines
        string sample = (track.CleanedTitle + " " + track.Artist + " " +
                         string.Join(" ", lyrics.Take(14).Select(l => l.Text))).ToLowerInvariant();

        scores[KineticThemeWorld.Constellation] += CountKeywords(sample, "night", "star", "moon", "sky", "dream", "midnight", "girl", "eyes", "space", "dark", "shine", "heaven", "drift", "alone", "think", "about") * 0.75;
        scores[KineticThemeWorld.Cinema] += CountKeywords(sample, "love", "heart", "forever", "tears", "rain", "memory", "goodbye", "stay", "hold", "home", "soul", "broken", "cry", "feel") * 0.75;
        scores[KineticThemeWorld.KineticImpact] += CountKeywords(sample, "fire", "run", "king", "top", "fast", "drop", "bass", "loud", "burn", "wild", "power", "ride", "money", "world", "hard") * 0.75;
        scores[KineticThemeWorld.WaveRibbon] += CountKeywords(sample, "wave", "ocean", "tide", "neon", "light", "glow", "electric", "dance", "rhythm", "flow", "horizon", "pulse", "summer") * 0.75;
        scores[KineticThemeWorld.Editorial] += CountKeywords(sample, "baby", "yeah", "tonight", "party", "groove", "vibe", "sweet", "kiss", "body", "move", "feeling") * 0.75;

        // 4. Stable per-song tie-breaker so different tracks showcase varied aesthetics reliably
        int hash = ComputeStableHash($"{track.CleanedTitle}|{track.Artist}");
        KineticThemeWorld[] all = Enum.GetValues<KineticThemeWorld>();
        KineticThemeWorld tieBoost = all[Math.Abs(hash) % all.Length];
        scores[tieBoost] += 0.9;

        return scores.OrderByDescending(kv => kv.Value).First().Key;
    }

    private static double EstimateVocalCadence(IReadOnlyList<LyricLine> lyrics)
    {
        if (lyrics.Count < 3) return 0.0;
        double sumRate = 0.0;
        int samples = 0;

        for (int i = 0; i < Math.Min(lyrics.Count - 1, 18); i++)
        {
            double dtSec = (lyrics[i + 1].Timestamp - lyrics[i].Timestamp).TotalSeconds;
            if (dtSec is < 0.8 or > 9.0) continue;
            int wc = lyrics[i].Text.Split(' ', StringSplitOptions.RemoveEmptyEntries).Length;
            if (wc <= 0) continue;
            sumRate += wc / dtSec;
            samples++;
        }

        return samples > 0 ? sumRate / samples : 0.0;
    }

    private static int CountKeywords(string haystack, params string[] keywords)
    {
        int hits = 0;
        foreach (string kw in keywords)
        {
            if (haystack.Contains(kw, StringComparison.Ordinal)) hits++;
        }
        return hits;
    }

    private static int ComputeStableHash(string text)
    {
        unchecked
        {
            int h = 23;
            foreach (char c in text) h = (h * 31) + c;
            return h;
        }
    }

    private static void RgbToHsl(MediaColor c, out double h, out double s, out double l)
    {
        double r = c.R / 255.0;
        double g = c.G / 255.0;
        double b = c.B / 255.0;
        double max = Math.Max(r, Math.Max(g, b));
        double min = Math.Min(r, Math.Min(g, b));
        l = (max + min) / 2.0;

        if (Math.Abs(max - min) < 0.0001)
        {
            h = 0;
            s = 0;
            return;
        }

        double d = max - min;
        s = l > 0.5 ? d / (2.0 - max - min) : d / (max + min);

        if (max == r) h = ((g - b) / d) + (g < b ? 6.0 : 0.0);
        else if (max == g) h = ((b - r) / d) + 2.0;
        else h = ((r - g) / d) + 4.0;
        h *= 60.0;
    }

    private static string GetWorldDisplayName(KineticThemeWorld world) => world switch
    {
        KineticThemeWorld.Constellation => "Constellation",
        KineticThemeWorld.Editorial => "Editorial",
        KineticThemeWorld.Cinema => "Cinema",
        KineticThemeWorld.KineticImpact => "Impact",
        KineticThemeWorld.WaveRibbon => "Wave",
        _ => "Editorial"
    };

    private void UpdateThemeButtonLabel()
    {
        string name = GetWorldDisplayName(_activeWorld);
        ThemeModeButton.Content = _isAutoTheme ? $"Style: Auto · {name}" : $"Style: {name}";
    }

    private void CycleThemeMode()
    {
        KineticThemeWorld[] all = Enum.GetValues<KineticThemeWorld>();
        if (_isAutoTheme)
        {
            _isAutoTheme = false;
            int nextIdx = ((int)_activeWorld + 1) % all.Length;
            _activeWorld = all[nextIdx];
        }
        else
        {
            int nextIdx = (int)_activeWorld + 1;
            if (nextIdx >= all.Length)
            {
                _isAutoTheme = true;
                _activeWorld = _autoMatchedWorld;
            }
            else
            {
                _activeWorld = all[nextIdx];
            }
        }

        UpdateThemeButtonLabel();
        if (!string.IsNullOrEmpty(_lastRenderedLine))
        {
            RebuildActiveComposition(_lastRenderedLine);
        }
    }

    /// <summary>
    /// Called at 60 FPS from CompositionTarget.Rendering. Drives the song's chosen Kinetic World
    /// (Constellation star-map, Flowing Wave Ribbon, Editorial, Cinema, or Kinetic Impact)
    /// locked to the monotonic PLL playback clock and WASAPI bass/beat energy.
    /// </summary>
    public void UpdateFrameSync(
        string lineText,
        double lineProgress01,
        double vocalProgress01,
        double bassLevel,
        double beatPulse,
        double deltaSeconds)
    {
        _elapsedAnimSec += deltaSeconds;

        if (!string.Equals(lineText, _lastRenderedLine, StringComparison.Ordinal))
        {
            _lastRenderedLine = lineText;
            _lineCounter++;
            RebuildActiveComposition(lineText);
        }

        double clampedBass = Math.Clamp(bassLevel, 0.0, 1.0);
        double clampedPulse = Math.Clamp(beatPulse, 0.0, 1.0);
        double clampedLineProgress = Math.Clamp(lineProgress01, 0.0, 1.0);
        double clampedVocalProgress = Math.Clamp(vocalProgress01, 0.0, 1.0);

        double targetScale = _activeWorld == KineticThemeWorld.KineticImpact
            ? 1.0 + (clampedBass * 0.048) + (clampedPulse * 0.075)
            : 1.0 + (clampedBass * 0.026) + (clampedPulse * 0.042);

        double lerp = Math.Clamp(deltaSeconds * 16.0, 0.08, 0.45);
        _smoothedScale += (targetScale - _smoothedScale) * lerp;

        LyricsAura.Opacity = Math.Clamp(0.12 + (clampedBass * 0.16) + (clampedPulse * 0.22), 0.10, 0.48);
        double auraScale = 0.94 + (clampedPulse * 0.18);
        LyricsAuraScale.ScaleX = auraScale;
        LyricsAuraScale.ScaleY = auraScale;

        if (_activeWorld == KineticThemeWorld.Constellation)
        {
            SpatialCanvasScale.ScaleX = _smoothedScale;
            SpatialCanvasScale.ScaleY = _smoothedScale;
            AnimateConstellationFrame(clampedVocalProgress, clampedBass, clampedPulse);
        }
        else if (_activeWorld == KineticThemeWorld.WaveRibbon)
        {
            SpatialCanvasScale.ScaleX = _smoothedScale;
            SpatialCanvasScale.ScaleY = _smoothedScale;
            AnimateWaveRibbonFrame(clampedVocalProgress, clampedBass, clampedPulse);
        }
        else
        {
            KineticPanelScale.ScaleX = _smoothedScale;
            KineticPanelScale.ScaleY = _smoothedScale;
            LineProgressFill.Width = 220.0 * clampedLineProgress;
            AnimateEditorialFrame(clampedVocalProgress, clampedPulse);
        }
    }

    private void RebuildActiveComposition(string text)
    {
        _wordElements.Clear();
        _wordTimeSlices.Clear();
        _constellationLines.Clear();
        _constellationStars.Clear();
        _waveBaseY.Clear();
        _wavePhase.Clear();

        if (string.IsNullOrWhiteSpace(text)) return;

        string[] words = text.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (words.Length == 0) return;

        // Precompute character/syllable-weighted reveal slices for natural vocal cadence
        double totalWeight = 0.0;
        double[] weights = new double[words.Length];
        for (int i = 0; i < words.Length; i++)
        {
            weights[i] = Math.Max(2.0, words[i].Length) + 1.8;
            totalWeight += weights[i];
        }
        double acc = 0.0;
        for (int i = 0; i < words.Length; i++)
        {
            double start = acc / totalWeight;
            acc += weights[i];
            double end = Math.Min(1.0, (acc / totalWeight) + 0.05);
            _wordTimeSlices.Add((start, end));
        }

        if (_activeWorld == KineticThemeWorld.Constellation)
        {
            SpatialCanvasHost.Visibility = Visibility.Visible;
            EditorialHost.Visibility = Visibility.Collapsed;
            BuildConstellationWorld(words);
        }
        else if (_activeWorld == KineticThemeWorld.WaveRibbon)
        {
            SpatialCanvasHost.Visibility = Visibility.Visible;
            EditorialHost.Visibility = Visibility.Collapsed;
            BuildWaveRibbonWorld(words);
        }
        else
        {
            SpatialCanvasHost.Visibility = Visibility.Collapsed;
            EditorialHost.Visibility = Visibility.Visible;
            BuildStackedEditorialWorld(words, _activeWorld);
        }
    }

    // =========================================================================
    // WORLD 1: CONSTELLATION STAR-MAP (Inspired by user's star-map reference!)
    // =========================================================================
    private void BuildConstellationWorld(string[] words)
    {
        SpatialCanvas.Children.Clear();

        MediaColor starlight = BlendTowardWhite(_primaryColor, 0.72);
        MediaColor warmGold = BlendTowardWhite(_primaryColor, 0.35);
        var starlightBrush = new SolidColorBrush(starlight);
        var dimLineColor = MediaColor.FromArgb(75, starlight.R, starlight.G, starlight.B);

        int seed = ComputeStableHash(string.Join(" ", words) + _lineCounter);
        var rng = new Random(seed);

        // Subtle ambient starfield dust across the dark sky
        for (int s = 0; s < 22; s++)
        {
            double sx = 40 + (rng.NextDouble() * 1200);
            double sy = 30 + (rng.NextDouble() * 480);
            double sz = 2.0 + (rng.NextDouble() * 3.0);
            var dust = new Ellipse
            {
                Width = sz,
                Height = sz,
                Fill = new SolidColorBrush(MediaColor.FromArgb((byte)(35 + rng.Next(55)), starlight.R, starlight.G, starlight.B))
            };
            Canvas.SetLeft(dust, sx);
            Canvas.SetTop(dust, sy);
            SpatialCanvas.Children.Add(dust);
        }

        // Compute artistic constellation node coordinates sweeping gracefully left -> right
        int count = words.Length;
        var nodes = new System.Windows.Point[count];
        double leftPad = count <= 3 ? 250.0 : 120.0;
        double rightPad = count <= 3 ? 250.0 : 150.0;
        double usableW = 1280.0 - leftPad - rightPad;

        // Distinct organic constellation arcs per line so every phrase forms a unique sky shape
        int pattern = Math.Abs(_lineCounter) % 3;
        for (int i = 0; i < count; i++)
        {
            double t = count == 1 ? 0.5 : i / (double)(count - 1);
            double x = leftPad + (t * usableW) + ((rng.NextDouble() - 0.5) * 38.0);
            double waveY = pattern switch
            {
                0 => 270.0 + (Math.Sin((t * Math.PI * 2.2) + 0.4) * 128.0) + ((i % 2 == 0 ? -1 : 1) * 32.0),
                1 => 275.0 + (Math.Cos(t * Math.PI * 1.8) * 115.0) + ((rng.NextDouble() - 0.5) * 70.0),
                _ => 260.0 + ((i % 2 == 0 ? -95.0 : 95.0) * (0.65 + (0.35 * Math.Sin(t * Math.PI))))
            };
            double y = Math.Clamp(waveY, 105.0, 425.0);
            nodes[i] = new System.Windows.Point(x, y);
        }

        // Draw thin luminous constellation threads connecting consecutive star nodes (+ occasional celestial cross-thread)
        for (int i = 0; i < count - 1; i++)
        {
            var line = new Line
            {
                X1 = nodes[i].X,
                Y1 = nodes[i].Y,
                X2 = nodes[i + 1].X,
                Y2 = nodes[i + 1].Y,
                Stroke = new SolidColorBrush(dimLineColor),
                StrokeThickness = 1.25,
                Opacity = 0.25
            };
            SpatialCanvas.Children.Add(line);
            _constellationLines.Add(line);
        }

        // Add one delicate celestial return arc for visual richness when >= 5 words
        if (count >= 5)
        {
            var cross = new Line
            {
                X1 = nodes[1].X,
                Y1 = nodes[1].Y,
                X2 = nodes[count - 2].X,
                Y2 = nodes[count - 2].Y,
                Stroke = new SolidColorBrush(MediaColor.FromArgb(42, starlight.R, starlight.G, starlight.B)),
                StrokeThickness = 0.9,
                StrokeDashArray = new DoubleCollection { 4, 6 }
            };
            SpatialCanvas.Children.Add(cross);
        }

        // Place glowing 4-point star nodes + dynamic word labels
        for (int i = 0; i < count; i++)
        {
            var pt = nodes[i];
            bool isHeroWord = i == count - 1 || words[i].Length >= 6;
            double starSize = isHeroWord ? 22.0 : 15.0;

            var star = new WpfPath
            {
                Data = Geometry.Parse(FourPointStarPath),
                Fill = starlightBrush,
                Width = starSize,
                Height = starSize,
                Stretch = Stretch.Uniform,
                Opacity = 0.35,
                RenderTransformOrigin = new System.Windows.Point(0.5, 0.5),
                RenderTransform = new ScaleTransform(0.75, 0.75),
                Effect = new DropShadowEffect
                {
                    Color = warmGold,
                    BlurRadius = 16,
                    ShadowDepth = 0,
                    Opacity = 0.75
                }
            };
            Canvas.SetLeft(star, pt.X - (starSize / 2.0));
            Canvas.SetTop(star, pt.Y - (starSize / 2.0));
            SpatialCanvas.Children.Add(star);
            _constellationStars.Add(star);

            // Word label positioned cleanly above/beside its star node; expands dramatically when active
            var wordText = new TextBlock
            {
                Text = words[i],
                Foreground = starlightBrush,
                FontSize = isHeroWord ? 48 : 34,
                FontWeight = isHeroWord ? FontWeights.Bold : FontWeights.Medium,
                FontFamily = new System.Windows.Media.FontFamily("Segoe UI"),
                Opacity = 0.24,
                RenderTransformOrigin = new System.Windows.Point(0.5, 0.5),
                Effect = new DropShadowEffect
                {
                    Color = _primaryColor,
                    BlurRadius = 20,
                    ShadowDepth = 0,
                    Opacity = 0.55
                }
            };

            var tg = new TransformGroup();
            tg.Children.Add(new ScaleTransform(0.72, 0.72));
            tg.Children.Add(new TranslateTransform(0, 0));
            wordText.RenderTransform = tg;

            // Place alternating above/below node with generous clearance so blooming words never touch their star flare
            double labelOffsetY = (i % 2 == 0)
                ? (isHeroWord ? -78.0 : -64.0)
                : (isHeroWord ? 30.0 : 24.0);
            double approxWidth = words[i].Length * (isHeroWord ? 24.0 : 16.0);
            double labelX = Math.Clamp(pt.X - (approxWidth * 0.42), 28.0, 1250.0 - approxWidth);
            double labelY = Math.Clamp(pt.Y + labelOffsetY, 20.0, 468.0);

            Canvas.SetLeft(wordText, labelX);
            Canvas.SetTop(wordText, labelY);
            SpatialCanvas.Children.Add(wordText);
            _wordElements.Add(wordText);
        }
    }

    private void AnimateConstellationFrame(double vocalProgress01, double bass, double pulse)
    {
        int count = _wordElements.Count;
        if (count == 0) return;

        MediaColor starlight = BlendTowardWhite(_primaryColor, 0.78);

        for (int i = 0; i < count; i++)
        {
            var (sliceStart, sliceEnd) = _wordTimeSlices[i];
            double sliceLen = Math.Max(0.05, sliceEnd - sliceStart);
            double act = Math.Clamp((vocalProgress01 - sliceStart) / sliceLen, 0.0, 1.0);
            bool isCurrent = vocalProgress01 >= sliceStart - 0.02 && vocalProgress01 <= sliceEnd + 0.05;
            bool isSung = vocalProgress01 >= sliceEnd;

            // Word bloom: currently sung word swells big & luminous (like "about," / "shorts.." in the photo!)
            FrameworkElement wordEl = _wordElements[i];
            double targetOpacity = isCurrent ? 1.0 : (isSung ? 0.78 : 0.24);
            wordEl.Opacity = targetOpacity;

            if (wordEl.RenderTransform is TransformGroup tg && tg.Children.Count >= 2 &&
                tg.Children[0] is ScaleTransform st && tg.Children[1] is TranslateTransform tt)
            {
                double eased = 1.0 - Math.Pow(1.0 - act, 3.0);
                double scale = isCurrent
                    ? 1.06 + (eased * 0.34) + (pulse * 0.14)
                    : (isSung ? 0.94 + (bass * 0.05) : 0.68);
                st.ScaleX = scale;
                st.ScaleY = scale;
                tt.Y = Math.Sin((_elapsedAnimSec * 1.4) + (i * 0.9)) * 4.0;
            }

            // Star flare pulse on active node
            if (i < _constellationStars.Count)
            {
                FrameworkElement star = _constellationStars[i];
                star.Opacity = isCurrent ? 1.0 : (isSung ? 0.78 : 0.32);
                if (star.RenderTransform is ScaleTransform starScale)
                {
                    double s = isCurrent ? 1.38 + (pulse * 0.45) : (isSung ? 0.96 : 0.68);
                    starScale.ScaleX = s;
                    starScale.ScaleY = s;
                }
            }

            // Constellation thread lights up progressively as the voice connects star i -> star i+1
            if (i < _constellationLines.Count)
            {
                Line thread = _constellationLines[i];
                double lineLit = Math.Clamp((vocalProgress01 - sliceStart) / Math.Max(0.08, sliceLen * 1.2), 0.0, 1.0);
                thread.Opacity = 0.20 + (lineLit * 0.72);
                thread.StrokeThickness = 1.0 + (lineLit * 1.1) + (isCurrent ? pulse * 0.8 : 0.0);
                thread.Stroke = new SolidColorBrush(MediaColor.FromArgb(
                    (byte)(85 + (lineLit * 155)),
                    starlight.R,
                    starlight.G,
                    starlight.B));
            }
        }
    }

    // =========================================================================
    // WORLD 2: FLOWING WAVE RIBBON (Synthwave / Melodic / Flowing songs)
    // =========================================================================
    private void BuildWaveRibbonWorld(string[] words)
    {
        SpatialCanvas.Children.Clear();
        MediaColor brightCore = BlendTowardWhite(_primaryColor, 0.55);
        var primaryBrush = new SolidColorBrush(_primaryColor);
        var brightBrush = new SolidColorBrush(brightCore);

        int count = words.Length;
        double leftPad = count <= 3 ? 240.0 : 90.0;
        double rightPad = count <= 3 ? 240.0 : 90.0;
        double usableW = 1280.0 - leftPad - rightPad;

        for (int i = 0; i < count; i++)
        {
            double t = count == 1 ? 0.5 : i / (double)(count - 1);
            double x = leftPad + (t * usableW);
            double baseY = 250.0 + (Math.Sin(t * Math.PI * 2.0) * 62.0);
            _waveBaseY.Add(baseY);
            _wavePhase.Add(t * Math.PI * 2.4);

            // Luminous node dot floating along the ribbon below each word
            var dot = new Ellipse
            {
                Width = 8,
                Height = 8,
                Fill = i % 2 == 0 ? primaryBrush : brightBrush,
                Opacity = 0.45,
                RenderTransformOrigin = new System.Windows.Point(0.5, 0.5),
                RenderTransform = new ScaleTransform(1.0, 1.0)
            };
            Canvas.SetLeft(dot, x - 4);
            Canvas.SetTop(dot, baseY + 56);
            SpatialCanvas.Children.Add(dot);
            _constellationStars.Add(dot);

            double fontSize = count > 6 ? 44 : 58;
            var wordText = new TextBlock
            {
                Text = words[i],
                Foreground = i % 2 == 0 ? MediaBrushes.White : brightBrush,
                FontSize = fontSize,
                FontWeight = FontWeights.Bold,
                FontStyle = i == 0 ? FontStyles.Italic : FontStyles.Normal,
                FontFamily = new System.Windows.Media.FontFamily("Segoe UI"),
                Opacity = 0.22,
                RenderTransformOrigin = new System.Windows.Point(0.5, 0.5),
                Effect = new DropShadowEffect
                {
                    Color = _primaryColor,
                    BlurRadius = 22,
                    ShadowDepth = 0,
                    Opacity = 0.6
                }
            };

            var tg = new TransformGroup();
            tg.Children.Add(new ScaleTransform(0.84, 0.84));
            tg.Children.Add(new TranslateTransform(0, 0));
            wordText.RenderTransform = tg;

            double approxW = words[i].Length * (fontSize * 0.48);
            Canvas.SetLeft(wordText, Math.Clamp(x - (approxW * 0.5), 24.0, 1256.0 - approxW));
            Canvas.SetTop(wordText, baseY - 26);
            SpatialCanvas.Children.Add(wordText);
            _wordElements.Add(wordText);
        }
    }

    private void AnimateWaveRibbonFrame(double vocalProgress01, double bass, double pulse)
    {
        int count = _wordElements.Count;
        for (int i = 0; i < count; i++)
        {
            var (sliceStart, sliceEnd) = _wordTimeSlices[i];
            double sliceLen = Math.Max(0.05, sliceEnd - sliceStart);
            double act = Math.Clamp((vocalProgress01 - sliceStart) / sliceLen, 0.0, 1.0);
            bool isCurrent = vocalProgress01 >= sliceStart - 0.02 && vocalProgress01 <= sliceEnd + 0.05;
            double eased = 1.0 - Math.Pow(1.0 - act, 3.0);

            FrameworkElement el = _wordElements[i];
            el.Opacity = 0.20 + (eased * 0.80);

            double waveLift = Math.Sin((_elapsedAnimSec * 2.6) + _wavePhase[i]) * (12.0 + (bass * 18.0));
            double crestLift = isCurrent ? -18.0 - (pulse * 12.0) : 0.0;

            if (el.RenderTransform is TransformGroup tg && tg.Children.Count >= 2 &&
                tg.Children[0] is ScaleTransform st && tg.Children[1] is TranslateTransform tt)
            {
                double scale = 0.84 + (eased * 0.18) + (isCurrent ? 0.14 + (pulse * 0.08) : 0.0);
                st.ScaleX = scale;
                st.ScaleY = scale;
                tt.Y = waveLift + crestLift;
            }

            if (i < _constellationStars.Count)
            {
                FrameworkElement dot = _constellationStars[i];
                dot.Opacity = isCurrent ? 1.0 : (act > 0.5 ? 0.72 : 0.26);
                if (dot.RenderTransform is ScaleTransform dst)
                {
                    double ds = isCurrent ? 1.8 + (pulse * 0.7) : 1.0;
                    dst.ScaleX = ds;
                    dst.ScaleY = ds;
                }
            }
        }
    }

    // =========================================================================
    // WORLDS 3, 4, 5: STACKED EDITORIAL / CINEMA SERIF / KINETIC IMPACT
    // =========================================================================
    private void BuildStackedEditorialWorld(string[] words, KineticThemeWorld world)
    {
        KineticRowsPanel.Children.Clear();

        MediaColor brightCore = BlendTowardWhite(_primaryColor, 0.48);
        MediaColor warmTint = BlendTowardWhite(_secondaryColor, 0.25);
        var primaryBrush = new SolidColorBrush(_primaryColor);
        var secondaryBrush = new SolidColorBrush(_secondaryColor);
        var brightBrush = new SolidColorBrush(brightCore);
        var whiteBrush = MediaBrushes.White;

        // Sub-variant rotates per line within the chosen world so even consecutive lines stay fresh
        int subVariant = Math.Abs(_lineCounter) % 3;

        if (world == KineticThemeWorld.Cinema)
        {
            // Delicate golden cinema hairline above lyric block
            KineticRowsPanel.Children.Add(new Border
            {
                Width = 110,
                Height = 1.2,
                Background = new SolidColorBrush(MediaColor.FromArgb(135, brightCore.R, brightCore.G, brightCore.B)),
                HorizontalAlignment = WpfHorizontalAlignment.Center,
                Margin = new Thickness(0, 0, 0, 26)
            });
        }

        List<string[]> rows = SplitIntoDramaticRows(words, world, subVariant);
        int globalIdx = 0;
        int totalWords = words.Length;

        for (int r = 0; r < rows.Count; r++)
        {
            string[] rowWords = rows[r];
            var rowPanel = new StackPanel
            {
                Orientation = WpfOrientation.Horizontal,
                HorizontalAlignment = (world == KineticThemeWorld.Editorial && subVariant == 2 && rows.Count >= 2)
                    ? (r == 0 ? WpfHorizontalAlignment.Left : (r == rows.Count - 1 ? WpfHorizontalAlignment.Right : WpfHorizontalAlignment.Center))
                    : WpfHorizontalAlignment.Center,
                Margin = new Thickness(0, 3, 0, 7)
            };

            for (int w = 0; w < rowWords.Length; w++)
            {
                string word = rowWords[w];
                bool isFirst = globalIdx == 0;
                bool isLast = globalIdx == totalWords - 1;
                bool isMiddleHero = r == 1 && rows.Count == 3 && rowWords.Length <= 2;

                FrameworkElement wordEl = world switch
                {
                    KineticThemeWorld.Cinema => CreateCinemaWord(word, isFirst, isLast, r, whiteBrush, brightBrush, primaryBrush),
                    KineticThemeWorld.KineticImpact => CreateImpactWord(word, subVariant, isFirst, isLast, isMiddleHero, globalIdx, whiteBrush, primaryBrush, secondaryBrush, brightBrush, warmTint),
                    _ => CreateEditorialWord(word, subVariant, isFirst, isLast, isMiddleHero, globalIdx, whiteBrush, primaryBrush, secondaryBrush, brightBrush)
                };

                var group = new TransformGroup();
                group.Children.Add(new ScaleTransform(0.88, 0.88));
                group.Children.Add(new TranslateTransform(0, 16));
                if (world == KineticThemeWorld.KineticImpact && isLast && subVariant == 1)
                {
                    group.Children.Add(new RotateTransform(-2.4));
                }

                wordEl.RenderTransform = group;
                wordEl.RenderTransformOrigin = new System.Windows.Point(0.5, 0.5);
                wordEl.Opacity = 0.18;

                _wordElements.Add(wordEl);
                rowPanel.Children.Add(wordEl);
                globalIdx++;
            }

            KineticRowsPanel.Children.Add(rowPanel);
        }

        if (world == KineticThemeWorld.Cinema)
        {
            KineticRowsPanel.Children.Add(new Border
            {
                Width = 110,
                Height = 1.2,
                Background = new SolidColorBrush(MediaColor.FromArgb(135, brightCore.R, brightCore.G, brightCore.B)),
                HorizontalAlignment = WpfHorizontalAlignment.Center,
                Margin = new Thickness(0, 26, 0, 0)
            });
        }
    }

    private void AnimateEditorialFrame(double vocalProgress01, double clampedPulse)
    {
        int count = _wordElements.Count;
        if (count == 0) return;

        for (int i = 0; i < count; i++)
        {
            FrameworkElement el = _wordElements[i];
            var (sliceStart, sliceEnd) = i < _wordTimeSlices.Count
                ? _wordTimeSlices[i]
                : (i / (double)count, (i + 1) / (double)count);

            double sliceLen = Math.Max(0.05, sliceEnd - sliceStart);
            double act = Math.Clamp((vocalProgress01 - sliceStart) / sliceLen, 0.0, 1.0);
            if (i == 0 && vocalProgress01 < 0.08)
            {
                act = Math.Max(act, 0.48 + (vocalProgress01 * 6.0));
            }
            act = Math.Clamp(act, 0.0, 1.0);
            double eased = 1.0 - Math.Pow(1.0 - act, 3.0);

            el.Opacity = 0.18 + (eased * 0.82);

            if (el.RenderTransform is TransformGroup tg && tg.Children.Count >= 2 &&
                tg.Children[0] is ScaleTransform st && tg.Children[1] is TranslateTransform tt)
            {
                bool isActive = act > 0.08 && act < 0.99;
                double pulseAmt = _activeWorld == KineticThemeWorld.KineticImpact ? 0.08 : 0.05;
                double wordScale = 0.90 + (eased * 0.10) + (isActive ? clampedPulse * pulseAmt : 0.0);
                st.ScaleX = wordScale;
                st.ScaleY = wordScale;
                tt.Y = (1.0 - eased) * 16.0;
            }
        }
    }

    private FrameworkElement CreateEditorialWord(
        string word, int sub, bool isFirst, bool isLast, bool isMiddleHero, int idx,
        SolidColorBrush whiteBrush, SolidColorBrush primaryBrush, SolidColorBrush secondaryBrush, SolidColorBrush brightBrush)
    {
        if (sub == 0 && isLast && idx > 0)
        {
            return CreateHighlightPill(word, secondaryBrush, MediaBrushes.Black, VectorIconPaths[0], 74, 18);
        }
        if (sub == 1 && isMiddleHero)
        {
            return CreateWordBlock(word, 112, FontWeights.Black, FontStyles.Normal, "Segoe UI", whiteBrush, true, _primaryColor);
        }
        if (sub == 2 && isFirst)
        {
            return CreateHighlightPill(word, primaryBrush, MediaBrushes.Black, VectorIconPaths[1], 72, 18);
        }
        return CreateWordBlock(
            word,
            size: isFirst ? 76 : (idx % 2 == 1 ? 84 : 78),
            weight: isFirst ? FontWeights.Medium : FontWeights.Black,
            style: isFirst ? FontStyles.Italic : FontStyles.Normal,
            family: "Segoe UI",
            brush: idx % 2 == 1 ? brightBrush : secondaryBrush,
            withGlow: idx % 2 == 0,
            glowColor: _secondaryColor);
    }

    private FrameworkElement CreateCinemaWord(
        string word, bool isFirst, bool isLast, int rowIdx,
        SolidColorBrush whiteBrush, SolidColorBrush brightBrush, SolidColorBrush primaryBrush)
    {
        return CreateWordBlock(
            word,
            size: isLast ? 82 : (rowIdx == 0 ? 66 : 74),
            weight: isLast ? FontWeights.Bold : FontWeights.Normal,
            style: isFirst || rowIdx == 0 ? FontStyles.Italic : FontStyles.Normal,
            family: "Georgia",
            brush: isLast ? brightBrush : (isFirst ? primaryBrush : whiteBrush),
            withGlow: isLast,
            glowColor: _primaryColor);
    }

    private FrameworkElement CreateImpactWord(
        string word, int sub, bool isFirst, bool isLast, bool isMiddleHero, int idx,
        SolidColorBrush whiteBrush, SolidColorBrush primaryBrush, SolidColorBrush secondaryBrush, SolidColorBrush brightBrush, MediaColor warmTint)
    {
        if (isLast && idx > 0 && sub == 0)
        {
            return CreateOutlinedGlassPill(word.ToUpperInvariant(), _primaryColor, brightBrush, VectorIconPaths[5], 78);
        }
        if (isMiddleHero && sub == 1)
        {
            return CreateHighlightPill(word.ToUpperInvariant(), primaryBrush, MediaBrushes.Black, VectorIconPaths[2], 88, 16);
        }
        return CreateWordBlock(
            word.ToUpperInvariant(),
            size: isLast ? 94 : (isFirst ? 74 : 84),
            weight: FontWeights.Black,
            style: FontStyles.Normal,
            family: "Segoe UI",
            brush: idx % 2 == 0 ? whiteBrush : new SolidColorBrush(warmTint),
            withGlow: idx % 2 == 1 || isLast,
            glowColor: _secondaryColor);
    }

    private static TextBlock CreateWordBlock(
        string word, double size, FontWeight weight, System.Windows.FontStyle style,
        string family, System.Windows.Media.Brush brush, bool withGlow, MediaColor glowColor)
    {
        var tb = new TextBlock
        {
            Text = word,
            Foreground = brush,
            FontSize = size,
            FontWeight = weight,
            FontStyle = style,
            FontFamily = new System.Windows.Media.FontFamily(family),
            Margin = new Thickness(12, 2, 12, 2),
            VerticalAlignment = VerticalAlignment.Center
        };

        if (withGlow)
        {
            tb.Effect = new DropShadowEffect
            {
                Color = glowColor,
                BlurRadius = 26,
                ShadowDepth = 0,
                Opacity = 0.65
            };
        }

        return tb;
    }

    private static Border CreateHighlightPill(
        string word, System.Windows.Media.Brush bgBrush, System.Windows.Media.Brush fgBrush,
        string iconPath, double fontSize, double cornerRadius)
    {
        var row = new StackPanel { Orientation = WpfOrientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
        row.Children.Add(new TextBlock
        {
            Text = word,
            Foreground = fgBrush,
            FontSize = fontSize,
            FontWeight = FontWeights.Black,
            FontFamily = new System.Windows.Media.FontFamily("Segoe UI"),
            VerticalAlignment = VerticalAlignment.Center
        });
        var glyph = CreateVectorGlyph(iconPath, fgBrush, fontSize * 0.45);
        glyph.Margin = new Thickness(14, 0, 2, 0);
        glyph.VerticalAlignment = VerticalAlignment.Center;
        row.Children.Add(glyph);

        return new Border
        {
            Background = bgBrush,
            CornerRadius = new CornerRadius(cornerRadius),
            Padding = new Thickness(24, 4, 22, 8),
            Margin = new Thickness(12, 4, 12, 4),
            VerticalAlignment = VerticalAlignment.Center,
            Child = row
        };
    }

    private static Border CreateOutlinedGlassPill(
        string word, MediaColor accentColor, System.Windows.Media.Brush textBrush, string iconPath, double fontSize)
    {
        var row = new StackPanel { Orientation = WpfOrientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
        row.Children.Add(new TextBlock
        {
            Text = word,
            Foreground = textBrush,
            FontSize = fontSize,
            FontWeight = FontWeights.Black,
            FontFamily = new System.Windows.Media.FontFamily("Segoe UI"),
            VerticalAlignment = VerticalAlignment.Center
        });
        var glyph = CreateVectorGlyph(iconPath, textBrush, fontSize * 0.44);
        glyph.Margin = new Thickness(12, 0, 2, 0);
        glyph.VerticalAlignment = VerticalAlignment.Center;
        row.Children.Add(glyph);

        return new Border
        {
            Background = new SolidColorBrush(MediaColor.FromArgb(46, accentColor.R, accentColor.G, accentColor.B)),
            BorderBrush = new SolidColorBrush(accentColor),
            BorderThickness = new Thickness(2.5),
            CornerRadius = new CornerRadius(18),
            Padding = new Thickness(22, 4, 20, 8),
            Margin = new Thickness(12, 4, 12, 4),
            VerticalAlignment = VerticalAlignment.Center,
            Child = row
        };
    }

    private static WpfPath CreateVectorGlyph(string pathData, System.Windows.Media.Brush fillBrush, double size) =>
        new()
        {
            Data = Geometry.Parse(pathData),
            Fill = fillBrush,
            Width = size,
            Height = size,
            Stretch = Stretch.Uniform
        };

    private static List<string[]> SplitIntoDramaticRows(string[] words, KineticThemeWorld world, int sub)
    {
        int total = words.Length;
        var rows = new List<string[]>();

        if (total <= 2)
        {
            rows.Add(words);
            return rows;
        }
        if (total == 3)
        {
            if (world == KineticThemeWorld.KineticImpact || sub == 1)
            {
                rows.Add(new[] { words[0] });
                rows.Add(new[] { words[1] });
                rows.Add(new[] { words[2] });
            }
            else
            {
                rows.Add(new[] { words[0], words[1] });
                rows.Add(new[] { words[2] });
            }
            return rows;
        }
        if (total <= 5)
        {
            rows.Add(words[..2]);
            rows.Add(words[2..]);
            return rows;
        }

        int c1 = (int)Math.Ceiling(total / 3.0);
        int c2 = (int)Math.Ceiling((total * 2.0) / 3.0);
        rows.Add(words[..c1]);
        rows.Add(words[c1..c2]);
        rows.Add(words[c2..]);
        return rows;
    }

    private static MediaColor BlendTowardWhite(MediaColor c, double factor)
    {
        double f = Math.Clamp(factor, 0.0, 1.0);
        return MediaColor.FromRgb(
            (byte)(c.R + ((255 - c.R) * f)),
            (byte)(c.G + ((255 - c.G) * f)),
            (byte)(c.B + ((255 - c.B) * f)));
    }

    private void OnWindowKeyDown(object sender, System.Windows.Input.KeyEventArgs e)
    {
        if (e.Key == Key.Escape)
        {
            BackToStageRequested?.Invoke();
        }
        else if (e.Key == Key.T)
        {
            CycleThemeMode();
        }
        else if (e.Key == Key.OemOpenBrackets || e.Key == Key.Left)
        {
            SyncOffsetAdjusted?.Invoke(-100);
        }
        else if (e.Key == Key.OemCloseBrackets || e.Key == Key.Right)
        {
            SyncOffsetAdjusted?.Invoke(100);
        }
    }

    private void OnCycleThemeClick(object sender, RoutedEventArgs e) => CycleThemeMode();
    private void OnBackToStageClick(object sender, RoutedEventArgs e) => BackToStageRequested?.Invoke();
    private void OnSettingsClick(object sender, RoutedEventArgs e) => OpenSettingsRequested?.Invoke();
    private void OnMinimizeDesktopClick(object sender, RoutedEventArgs e) => ExitRequested?.Invoke();
    private void OnSyncMinusClick(object sender, RoutedEventArgs e) => SyncOffsetAdjusted?.Invoke(-100);
    private void OnSyncPlusClick(object sender, RoutedEventArgs e) => SyncOffsetAdjusted?.Invoke(100);
}
