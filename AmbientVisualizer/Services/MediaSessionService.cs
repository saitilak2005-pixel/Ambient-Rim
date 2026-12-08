using System;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using NAudio.CoreAudioApi;
using Windows.Media.Control;

namespace AmbientVisualizer.Services;

public sealed record MediaTrackInfo(
    string RawTitle,
    string CleanedTitle,
    string Artist,
    string Album,
    string SourceLabel,
    TimeSpan Duration,
    byte[]? AlbumArtBytes,
    bool IsFallbackSession)
{
    public static readonly MediaTrackInfo Empty = new(
        string.Empty,
        string.Empty,
        string.Empty,
        string.Empty,
        "Idle",
        TimeSpan.Zero,
        null,
        false);
}

public sealed record MediaTimelineInfo(TimeSpan Position, TimeSpan Duration);

public sealed class MediaSessionService : IDisposable
{
    private static readonly Regex JunkTagRegex = new(
        @"[\(\[\{]\s*(?:(?:official\s*(?:music\s*)?(?:video|audio|lyric(?:s)?\s*video|visualizer)|hd|4k|uhd|8k|remaster(?:ed)?(?:\s*\d{4})?|live(?:\s+at[^)\]\}]*)?|lyrics?|audio|explicit|clean|radio\s*edit|extended(?:\s*mix)?|hq)\s*)+[\)\]\}]",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex FeaturingRegex = new(
        @"(?:\s*[\(\[]\s*(?:ft\.?|feat\.?|featuring|with)\b[^)\]]*[\)\]]|\s+(?:ft\.?|feat\.?|featuring)\b[^)\]\-–—|]+)",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex TrailingTagRegex = new(
        @"\s*[-–—|]\s*(?:official\s*(?:video|audio)|4k|hd|remastered(?:\s*\d{4})?|lyrics?)\s*$",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private readonly HttpClient _artHttp = new() { Timeout = TimeSpan.FromSeconds(5) };
    private readonly ConcurrentDictionary<string, byte[]?> _artworkCache = new(StringComparer.OrdinalIgnoreCase);

    private GlobalSystemMediaTransportControlsSessionManager? _sessionManager;
    private GlobalSystemMediaTransportControlsSession? _activeSession;
    private MMDeviceEnumerator? _audioDeviceEnumerator;
    private System.Threading.Timer? _pollTimer;
    private bool _disposed;

    private string _lastTrackFingerprint = string.Empty;
    private string _lastThumbnailKey = string.Empty;
    private byte[]? _cachedThumbnailBytes;

    // Monotonic high-resolution PLL playback clock (eliminates SMTC jitter & speeding up/slowing down)
    private readonly object _clockLock = new();
    private readonly Stopwatch _monoWatch = Stopwatch.StartNew();
    private bool _isPlaying;
    private double _playbackRate = 1.0;
    private double _clockPositionSec;
    private double _lastClockAdvanceSec;
    private TimeSpan _duration = TimeSpan.Zero;
    private TimeSpan _lastReportedSmtcPos = TimeSpan.MinValue;
    private DateTimeOffset _lastReportedSmtcUpdate = DateTimeOffset.MinValue;

    public event EventHandler<MediaTrackInfo>? TrackChanged;
    public event EventHandler<bool>? PlaybackStateChanged;
    public event EventHandler<MediaTimelineInfo>? TimelineUpdated;

    public async Task InitializeAsync()
    {
        try
        {
            _sessionManager = await GlobalSystemMediaTransportControlsSessionManager.RequestAsync();
            _sessionManager.CurrentSessionChanged += OnCurrentSessionChanged;
            AttachToCurrentSession();
        }
        catch
        {
            // Continue with WASAPI audio session fallback if SMTC is unavailable
        }

        _audioDeviceEnumerator = new MMDeviceEnumerator();
        _pollTimer = new System.Threading.Timer(_ => _ = PollActiveMediaAsync(), null, 250, 900);
    }

    private void OnCurrentSessionChanged(GlobalSystemMediaTransportControlsSessionManager sender, CurrentSessionChangedEventArgs args)
    {
        AttachToCurrentSession();
        _ = PollActiveMediaAsync();
    }

    private void AttachToCurrentSession()
    {
        if (_activeSession != null)
        {
            _activeSession.MediaPropertiesChanged -= OnSessionChanged;
            _activeSession.PlaybackInfoChanged -= OnSessionChanged;
            _activeSession.TimelinePropertiesChanged -= OnSessionChanged;
        }

        _activeSession = _sessionManager?.GetCurrentSession();

        if (_activeSession != null)
        {
            _activeSession.MediaPropertiesChanged += OnSessionChanged;
            _activeSession.PlaybackInfoChanged += OnSessionChanged;
            _activeSession.TimelinePropertiesChanged += OnSessionChanged;
        }
    }

    private void OnSessionChanged(GlobalSystemMediaTransportControlsSession sender, object args)
    {
        _ = PollActiveMediaAsync();
    }

    private async Task PollActiveMediaAsync()
    {
        if (_disposed) return;

        try
        {
            if (_activeSession != null)
            {
                var props = await _activeSession.TryGetMediaPropertiesAsync();
                var playback = _activeSession.GetPlaybackInfo();
                var timeline = _activeSession.GetTimelineProperties();

                bool playing = playback.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing;
                double rate = playback.PlaybackRate is > 0.25 and <= 4.0 ? playback.PlaybackRate.Value : 1.0;

                bool stateChanged;
                lock (_clockLock)
                {
                    AdvanceMonotonicClockLocked();
                    stateChanged = playing != _isPlaying;
                    _isPlaying = playing;
                    _playbackRate = rate;
                    _duration = timeline.EndTime > TimeSpan.Zero ? timeline.EndTime : TimeSpan.Zero;

                    // Only reconcile against SMTC when SMTC actually reports a fresh timeline snapshot
                    bool isNewSnapshot = timeline.Position != _lastReportedSmtcPos ||
                                         timeline.LastUpdatedTime != _lastReportedSmtcUpdate;

                    if (isNewSnapshot)
                    {
                        _lastReportedSmtcPos = timeline.Position;
                        _lastReportedSmtcUpdate = timeline.LastUpdatedTime;

                        double reportedSec = timeline.Position.TotalSeconds;
                        if (playing && timeline.LastUpdatedTime != DateTimeOffset.MinValue)
                        {
                            double ageSec = (DateTimeOffset.UtcNow - timeline.LastUpdatedTime).TotalSeconds;
                            // Only extrapolate LastUpdatedTime if it's fresh and sane (0..12s)
                            if (ageSec is > 0.0 and < 12.0)
                            {
                                reportedSec += ageSec * rate;
                            }
                        }

                        if (_duration > TimeSpan.Zero)
                        {
                            reportedSec = Math.Clamp(reportedSec, 0.0, _duration.TotalSeconds);
                        }

                        double driftMs = (reportedSec - _clockPositionSec) * 1000.0;

                        if (!playing || stateChanged || Math.Abs(driftMs) > 1100.0)
                        {
                            // Real seek, pause/resume, or initial lock: snap immediately
                            _clockPositionSec = reportedSec;
                        }
                        else if (Math.Abs(driftMs) > 75.0)
                        {
                            // Smooth PLL convergence: absorb 25% of genuine drift without sudden jumps
                            _clockPositionSec += (reportedSec - _clockPositionSec) * 0.25;
                        }
                        // Within +/-75ms deadband: ignore SMTC micro-jitter to keep steady 1.000x cadence
                    }
                }

                if (stateChanged)
                {
                    PlaybackStateChanged?.Invoke(this, playing);
                }

                TimelineUpdated?.Invoke(this, new MediaTimelineInfo(GetInterpolatedPosition(), _duration));

                if (!string.IsNullOrWhiteSpace(props.Title))
                {
                    string sourceApp = FormatSourceAppId(_activeSession.SourceAppUserModelId);
                    string cleanedTitle = CleanTrackTitle(props.Title);
                    string artist = props.Artist ?? string.Empty;
                    string thumbKey = $"{props.Title}|{artist}|{props.AlbumTitle}";

                    if (!string.Equals(thumbKey, _lastThumbnailKey, StringComparison.Ordinal))
                    {
                        _lastThumbnailKey = thumbKey;
                        byte[]? smtcBytes = await ReadThumbnailBytesAsync(props.Thumbnail);

                        // Browsers (Brave/Chrome/Edge/Firefox) frequently send their browser icon instead of album art.
                        // Prefer crisp 600x600 official cover art via iTunes Search for browsers or missing/tiny thumbnails.
                        bool preferOnlineArt = IsBrowserSource(sourceApp) || smtcBytes is null || smtcBytes.Length < 6000;
                        if (preferOnlineArt)
                        {
                            byte[]? onlineBytes = await FetchHighResAlbumArtAsync(cleanedTitle, artist);
                            _cachedThumbnailBytes = onlineBytes is { Length: > 0 } ? onlineBytes : smtcBytes;
                        }
                        else
                        {
                            _cachedThumbnailBytes = smtcBytes;
                        }
                    }

                    string fingerprint = $"SMTC|{thumbKey}|{sourceApp}";
                    if (!string.Equals(fingerprint, _lastTrackFingerprint, StringComparison.Ordinal))
                    {
                        _lastTrackFingerprint = fingerprint;
                        lock (_clockLock)
                        {
                            _lastReportedSmtcPos = TimeSpan.MinValue;
                            _clockPositionSec = timeline.Position.TotalSeconds;
                            _lastClockAdvanceSec = _monoWatch.Elapsed.TotalSeconds;
                        }
                        var track = new MediaTrackInfo(
                            props.Title,
                            cleanedTitle,
                            artist,
                            props.AlbumTitle ?? string.Empty,
                            sourceApp,
                            _duration,
                            _cachedThumbnailBytes,
                            false);
                        TrackChanged?.Invoke(this, track);
                    }
                    return;
                }
            }

            PollWasapiAudioSessionFallback();
        }
        catch
        {
            // Swallow transient WinRT COM / session disposal races
        }
    }

    private void PollWasapiAudioSessionFallback()
    {
        if (_audioDeviceEnumerator == null) return;

        try
        {
            using MMDevice device = _audioDeviceEnumerator.GetDefaultAudioEndpoint(DataFlow.Render, Role.Multimedia);
            var sessions = device.AudioSessionManager.Sessions;

            string? bestTitle = null;
            string? bestProcess = null;
            float highestPeak = 0.012f;

            for (int i = 0; i < sessions.Count; i++)
            {
                AudioSessionControl session = sessions[i];
                if (session.State != NAudio.CoreAudioApi.Interfaces.AudioSessionState.AudioSessionStateActive) continue;

                float peak = session.AudioMeterInformation.MasterPeakValue;
                if (peak <= highestPeak) continue;

                int pid = (int)session.GetProcessID;
                if (pid <= 0 || pid == Environment.ProcessId) continue;

                try
                {
                    using Process proc = Process.GetProcessById(pid);
                    highestPeak = peak;
                    bestProcess = proc.ProcessName;
                    bestTitle = string.IsNullOrWhiteSpace(proc.MainWindowTitle)
                        ? proc.ProcessName
                        : proc.MainWindowTitle;
                }
                catch
                {
                    // Process exited between enumeration and lookup
                }
            }

            if (!string.IsNullOrWhiteSpace(bestTitle) && !string.IsNullOrWhiteSpace(bestProcess))
            {
                if (!_isPlaying)
                {
                    _isPlaying = true;
                    PlaybackStateChanged?.Invoke(this, true);
                }

                string fingerprint = $"WASAPI|{bestProcess}|{bestTitle}";
                if (!string.Equals(fingerprint, _lastTrackFingerprint, StringComparison.Ordinal))
                {
                    _lastTrackFingerprint = fingerprint;
                    var (artist, title) = SplitWindowTitle(bestTitle, bestProcess);
                    string cleaned = CleanTrackTitle(title);
                    _ = EmitFallbackTrackWithArtAsync(title, cleaned, artist, FormatSourceAppId(bestProcess));
                }
            }
        }
        catch
        {
            // Ignore when audio device is unavailable
        }
    }

    private async Task EmitFallbackTrackWithArtAsync(string rawTitle, string cleanedTitle, string artist, string sourceLabel)
    {
        byte[]? art = await FetchHighResAlbumArtAsync(cleanedTitle, artist);
        var track = new MediaTrackInfo(
            rawTitle,
            cleanedTitle,
            artist,
            string.Empty,
            sourceLabel,
            TimeSpan.Zero,
            art,
            true);
        TrackChanged?.Invoke(this, track);
    }

    private async Task<byte[]?> FetchHighResAlbumArtAsync(string title, string artist)
    {
        if (string.IsNullOrWhiteSpace(title)) return null;

        string[] artistParts = artist.Split(new[] { ',', '&', ';' }, StringSplitOptions.RemoveEmptyEntries);
        string primaryArtist = artistParts.Length > 0 ? artistParts[0].Trim() : string.Empty;
        string query = string.IsNullOrWhiteSpace(primaryArtist) ? title : $"{title} {primaryArtist}";
        if (_artworkCache.TryGetValue(query, out byte[]? cached))
        {
            return cached;
        }

        try
        {
            string url = $"https://itunes.apple.com/search?term={Uri.EscapeDataString(query)}&media=music&entity=song&limit=1";
            using HttpResponseMessage resp = await _artHttp.GetAsync(url);
            if (!resp.IsSuccessStatusCode) return null;

            string json = await resp.Content.ReadAsStringAsync();
            using JsonDocument doc = JsonDocument.Parse(json);
            if (!doc.RootElement.TryGetProperty("results", out JsonElement results) || results.GetArrayLength() == 0)
            {
                _artworkCache[query] = null;
                return null;
            }

            JsonElement first = results[0];
            if (!first.TryGetProperty("artworkUrl100", out JsonElement artEl))
            {
                _artworkCache[query] = null;
                return null;
            }

            string? artUrl = artEl.GetString();
            if (string.IsNullOrWhiteSpace(artUrl)) return null;

            string highResUrl = artUrl.Replace("100x100bb", "600x600bb", StringComparison.OrdinalIgnoreCase);
            byte[] imgBytes = await _artHttp.GetByteArrayAsync(highResUrl);
            if (imgBytes.Length > 0)
            {
                _artworkCache[query] = imgBytes;
                return imgBytes;
            }
        }
        catch
        {
            // Offline or lookup timeout; gracefully fall back to SMTC thumbnail
        }

        return null;
    }

    /// <summary>
    /// Advances the local monotonic playback clock at exact playback rate (1.0x default).
    /// Must be called inside _clockLock.
    /// </summary>
    private void AdvanceMonotonicClockLocked()
    {
        double nowMono = _monoWatch.Elapsed.TotalSeconds;
        double dt = nowMono - _lastClockAdvanceSec;
        _lastClockAdvanceSec = nowMono;

        if (_isPlaying && dt > 0.0 && dt < 2.0)
        {
            _clockPositionSec += dt * _playbackRate;
            if (_duration > TimeSpan.Zero && _clockPositionSec > _duration.TotalSeconds)
            {
                _clockPositionSec = _duration.TotalSeconds;
            }
        }
    }

    /// <summary>
    /// Returns a rock-steady monotonic playback position locked to SMTC via a smooth PLL
    /// so synced lyrics never slow down, speed up, or stutter between SMTC updates.
    /// </summary>
    public TimeSpan GetInterpolatedPosition()
    {
        lock (_clockLock)
        {
            AdvanceMonotonicClockLocked();
            return TimeSpan.FromSeconds(Math.Max(0.0, _clockPositionSec));
        }
    }

    public static string CleanTrackTitle(string rawTitle)
    {
        if (string.IsNullOrWhiteSpace(rawTitle)) return string.Empty;

        string cleaned = JunkTagRegex.Replace(rawTitle, " ");
        cleaned = FeaturingRegex.Replace(cleaned, " ");
        cleaned = TrailingTagRegex.Replace(cleaned, string.Empty);
        cleaned = Regex.Replace(cleaned, @"\s{2,}", " ").Trim(' ', '-', '–', '—', '|');

        return string.IsNullOrWhiteSpace(cleaned) ? rawTitle.Trim() : cleaned;
    }

    private static (string Artist, string Title) SplitWindowTitle(string windowTitle, string fallbackProcess)
    {
        string trimmed = Regex.Replace(windowTitle, @"\s*[-–—]\s*(foobar2000|VLC media player|YouTube|Google Chrome|Microsoft Edge|Brave).*$", string.Empty, RegexOptions.IgnoreCase).Trim();
        string[] parts = trimmed.Split(new[] { " - ", " – ", " — " }, 2, StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length == 2)
        {
            return (parts[0].Trim(), parts[1].Trim());
        }
        return (fallbackProcess, string.IsNullOrWhiteSpace(trimmed) ? fallbackProcess : trimmed);
    }

    private static bool IsBrowserSource(string formattedSource) =>
        formattedSource is "Brave" or "Chrome" or "Edge" or "Firefox" or "Opera" or "Vivaldi" or "Arc";

    private static string FormatSourceAppId(string appId)
    {
        if (string.IsNullOrWhiteSpace(appId)) return "Windows Media";
        string lower = appId.ToLowerInvariant();
        if (lower.Contains("spotify")) return "Spotify";
        if (lower.Contains("applemusic") || lower.Contains("apple.music")) return "Apple Music";
        if (lower.Contains("brave")) return "Brave";
        if (lower.Contains("chrome")) return "Chrome";
        if (lower.Contains("msedge") || lower.Contains("edge")) return "Edge";
        if (lower.Contains("firefox")) return "Firefox";
        if (lower.Contains("opera")) return "Opera";
        if (lower.Contains("vivaldi")) return "Vivaldi";
        if (lower.Contains("arc")) return "Arc";
        if (lower.Contains("vlc")) return "VLC";
        if (lower.Contains("foobar")) return "foobar2000";

        string clean = appId.Split('!')[0].Replace(".exe", string.Empty, StringComparison.OrdinalIgnoreCase);
        // Strip Chromium/WinRT random suffix hashes like "AppName.CBOZ5QELZIGM6..."
        int dotIdx = clean.IndexOf('.');
        if (dotIdx > 0 && clean.Length - dotIdx > 10)
        {
            clean = clean[..dotIdx];
        }
        return clean;
    }

    private static async Task<byte[]?> ReadThumbnailBytesAsync(Windows.Storage.Streams.IRandomAccessStreamReference? thumbRef)
    {
        if (thumbRef == null) return null;
        try
        {
            using var winrtStream = await thumbRef.OpenReadAsync();
            using Stream netStream = winrtStream.AsStreamForRead();
            using var ms = new MemoryStream();
            await netStream.CopyToAsync(ms);
            return ms.ToArray();
        }
        catch
        {
            return null;
        }
    }

    public async Task TogglePlayPauseAsync()
    {
        if (_activeSession != null) await _activeSession.TryTogglePlayPauseAsync();
    }

    public async Task SkipNextAsync()
    {
        if (_activeSession != null) await _activeSession.TrySkipNextAsync();
    }

    public async Task SkipPreviousAsync()
    {
        if (_activeSession != null) await _activeSession.TrySkipPreviousAsync();
    }

    public async Task SeekRelativeAsync(TimeSpan delta)
    {
        if (_activeSession == null) return;
        TimeSpan target = GetInterpolatedPosition() + delta;
        if (target < TimeSpan.Zero) target = TimeSpan.Zero;
        if (_duration > TimeSpan.Zero && target > _duration) target = _duration;

        lock (_clockLock)
        {
            _clockPositionSec = target.TotalSeconds;
            _lastClockAdvanceSec = _monoWatch.Elapsed.TotalSeconds;
            _lastReportedSmtcPos = TimeSpan.MinValue;
        }

        await _activeSession.TryChangePlaybackPositionAsync(target.Ticks);
    }

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        _pollTimer?.Dispose();
        _audioDeviceEnumerator?.Dispose();
        _artHttp.Dispose();
    }
}
