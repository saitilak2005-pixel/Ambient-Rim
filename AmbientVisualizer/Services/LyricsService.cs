using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using System.Net.Http;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace AmbientVisualizer.Services;

public sealed record LyricLine(TimeSpan Timestamp, string Text, TimeSpan? ExplicitEnd = null);

public sealed class LyricsService : IDisposable
{
    private static readonly Regex LrcTimestampRegex = new(
        @"\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]",
        RegexOptions.Compiled);

    private static readonly Regex LrcOffsetRegex = new(
        @"\[offset:\s*([+-]?\d+)\s*\]",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private readonly HttpClient _httpClient;
    private readonly ConcurrentDictionary<string, IReadOnlyList<LyricLine>> _cache = new(StringComparer.OrdinalIgnoreCase);

    public LyricsService()
    {
        _httpClient = new HttpClient { Timeout = TimeSpan.FromSeconds(8) };
        _httpClient.DefaultRequestHeaders.UserAgent.ParseAdd("AmbientRimVisualizer/1.2 (Windows WPF)");
    }

    public async Task<IReadOnlyList<LyricLine>> GetSyncedLyricsAsync(
        string trackTitle,
        string artist,
        string album,
        double durationSeconds,
        CancellationToken cancellationToken)
    {
        string cacheKey = $"{trackTitle.Trim()}|{artist.Trim()}|{Math.Round(durationSeconds)}";
        if (_cache.TryGetValue(cacheKey, out IReadOnlyList<LyricLine>? cached))
        {
            return cached;
        }

        string? syncedLrc = await TryFetchExactAsync(trackTitle, artist, album, durationSeconds, cancellationToken);
        if (string.IsNullOrWhiteSpace(syncedLrc))
        {
            syncedLrc = await TrySearchBestMatchAsync(trackTitle, artist, durationSeconds, cancellationToken);
        }

        IReadOnlyList<LyricLine> parsed = string.IsNullOrWhiteSpace(syncedLrc)
            ? Array.Empty<LyricLine>()
            : ParseSyncedLrc(syncedLrc);

        _cache[cacheKey] = parsed;
        return parsed;
    }

    private async Task<string?> TryFetchExactAsync(
        string trackTitle,
        string artist,
        string album,
        double durationSeconds,
        CancellationToken ct)
    {
        var query = new List<string> { $"track_name={Uri.EscapeDataString(trackTitle)}" };
        if (!string.IsNullOrWhiteSpace(artist)) query.Add($"artist_name={Uri.EscapeDataString(artist)}");
        if (!string.IsNullOrWhiteSpace(album)) query.Add($"album_name={Uri.EscapeDataString(album)}");
        if (durationSeconds > 5.0) query.Add($"duration={Math.Round(durationSeconds)}");

        string url = $"https://lrclib.net/api/get?{string.Join("&", query)}";

        using HttpResponseMessage response = await _httpClient.GetAsync(url, ct);
        if (!response.IsSuccessStatusCode) return null;

        await using var stream = await response.Content.ReadAsStreamAsync(ct);
        using JsonDocument doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
        if (doc.RootElement.TryGetProperty("syncedLyrics", out JsonElement prop) && prop.ValueKind == JsonValueKind.String)
        {
            return prop.GetString();
        }

        return null;
    }

    private async Task<string?> TrySearchBestMatchAsync(
        string trackTitle,
        string artist,
        double durationSeconds,
        CancellationToken ct)
    {
        string[] artistParts = artist.Split(new[] { ',', '&', ';' }, StringSplitOptions.RemoveEmptyEntries);
        string primaryArtist = artistParts.Length > 0 ? artistParts[0].Trim() : string.Empty;

        string q = string.IsNullOrWhiteSpace(primaryArtist) ? trackTitle : $"{trackTitle} {primaryArtist}";
        string url = $"https://lrclib.net/api/search?q={Uri.EscapeDataString(q)}";

        using HttpResponseMessage response = await _httpClient.GetAsync(url, ct);
        if (!response.IsSuccessStatusCode) return null;

        await using var stream = await response.Content.ReadAsStreamAsync(ct);
        using JsonDocument doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
        if (doc.RootElement.ValueKind != JsonValueKind.Array) return null;

        string? bestLrc = null;
        double bestScore = double.MaxValue;
        string lowerTitle = trackTitle.ToLowerInvariant();
        string lowerArtist = primaryArtist.ToLowerInvariant();

        foreach (JsonElement item in doc.RootElement.EnumerateArray())
        {
            if (!item.TryGetProperty("syncedLyrics", out JsonElement lrcProp) || lrcProp.ValueKind != JsonValueKind.String)
            {
                continue;
            }

            string? candidate = lrcProp.GetString();
            if (string.IsNullOrWhiteSpace(candidate)) continue;

            // Lower score = better match. Heavily penalize mismatched duration (slowed/sped-up/live edits)
            double score = 0.0;
            if (durationSeconds > 5.0 && item.TryGetProperty("duration", out JsonElement durProp) && durProp.TryGetDouble(out double candDur))
            {
                score += Math.Abs(candDur - durationSeconds) * 2.5;
            }
            else
            {
                score += 12.0;
            }

            string candName = item.TryGetProperty("trackName", out JsonElement nameEl) ? (nameEl.GetString() ?? string.Empty).ToLowerInvariant() : string.Empty;
            string candArtist = item.TryGetProperty("artistName", out JsonElement artEl) ? (artEl.GetString() ?? string.Empty).ToLowerInvariant() : string.Empty;

            if (!string.IsNullOrEmpty(lowerArtist) && !candArtist.Contains(lowerArtist)) score += 25.0;
            if (!candName.Contains(lowerTitle)) score += 15.0;
            if ((candName.Contains("slowed") || candName.Contains("sped up") || candName.Contains("nightcore") || candName.Contains("live"))
                && !lowerTitle.Contains("slowed") && !lowerTitle.Contains("sped") && !lowerTitle.Contains("live"))
            {
                score += 40.0;
            }

            if (score < bestScore)
            {
                bestScore = score;
                bestLrc = candidate;
            }
        }

        return bestLrc;
    }

    public static IReadOnlyList<LyricLine> ParseSyncedLrc(string lrcContent)
    {
        // Respect optional [offset:+/-ms] metadata tag embedded in LRC files
        double lrcOffsetMs = 0.0;
        Match offsetMatch = LrcOffsetRegex.Match(lrcContent);
        if (offsetMatch.Success && int.TryParse(offsetMatch.Groups[1].Value, out int parsedOffset))
        {
            lrcOffsetMs = parsedOffset;
        }

        var rawTimed = new List<(TimeSpan Timestamp, string Text)>();
        string[] rawLines = lrcContent.Split(new[] { "\r\n", "\n" }, StringSplitOptions.RemoveEmptyEntries);

        foreach (string rawLine in rawLines)
        {
            MatchCollection matches = LrcTimestampRegex.Matches(rawLine);
            if (matches.Count == 0) continue;

            string text = LrcTimestampRegex.Replace(rawLine, string.Empty).Trim();

            foreach (Match m in matches)
            {
                int minutes = int.Parse(m.Groups[1].Value);
                int seconds = int.Parse(m.Groups[2].Value);
                int millis = 0;

                if (m.Groups[3].Success)
                {
                    string frac = m.Groups[3].Value;
                    millis = frac.Length switch
                    {
                        1 => int.Parse(frac) * 100,
                        2 => int.Parse(frac) * 10,
                        _ => int.Parse(frac[..3])
                    };
                }

                double totalMs = Math.Max(0.0, new TimeSpan(0, 0, minutes, seconds, millis).TotalMilliseconds - lrcOffsetMs);
                rawTimed.Add((TimeSpan.FromMilliseconds(totalMs), text));
            }
        }

        var ordered = rawTimed.OrderBy(l => l.Timestamp).ToList();
        var results = new List<LyricLine>(ordered.Count);

        // Preserve empty timestamp lines as ExplicitEnd markers for the preceding vocal line
        for (int i = 0; i < ordered.Count; i++)
        {
            var current = ordered[i];
            if (string.IsNullOrWhiteSpace(current.Text))
            {
                if (results.Count > 0 && results[^1].ExplicitEnd == null && current.Timestamp > results[^1].Timestamp)
                {
                    results[^1] = results[^1] with { ExplicitEnd = current.Timestamp };
                }
                continue;
            }

            results.Add(new LyricLine(current.Timestamp, current.Text));
        }

        return results;
    }

    public static int FindActiveLineIndex(IReadOnlyList<LyricLine> lines, TimeSpan adjustedPosition)
    {
        if (lines.Count == 0) return -1;

        int low = 0;
        int high = lines.Count - 1;
        int best = -1;

        while (low <= high)
        {
            int mid = low + ((high - low) / 2);
            if (lines[mid].Timestamp <= adjustedPosition)
            {
                best = mid;
                low = mid + 1;
            }
            else
            {
                high = mid - 1;
            }
        }

        return best;
    }

    public void Dispose() => _httpClient.Dispose();
}
