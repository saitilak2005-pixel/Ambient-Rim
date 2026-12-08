using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace AmbientVisualizer.Services;

public sealed record SyncedPlaylist(
    string Id,
    string Provider,
    string Name,
    string Uri,
    string CoverUrl,
    int TrackCount);

public sealed record SyncedTrack(
    string Id,
    string Provider,
    string Uri,
    string Title,
    string Artist,
    string Album,
    TimeSpan Duration,
    string CoverUrl);

/// <summary>
/// Connects desktop users to Spotify (Authorization Code + PKCE via loopback HttpListener)
/// and Apple Music (MusicKit API using Developer Token + Music-User-Token) to sync playlists
/// and trigger direct playback while MediaSessionService automatically picks up active tracks.
/// </summary>
public sealed class StreamingAccountsService : IDisposable
{
    private const string SpotifyLoopbackRedirect = "http://127.0.0.1:43821/callback/";
    private const string SpotifyScopes =
        "user-read-private playlist-read-private playlist-read-collaborative user-library-read user-read-playback-state user-modify-playback-state user-read-currently-playing";

    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(12) };

    public string? SpotifyAccessToken { get; private set; }
    public string? SpotifyRefreshToken { get; private set; }
    public DateTimeOffset SpotifyExpiresAtUtc { get; private set; }

    public string? AppleDeveloperToken { get; private set; }
    public string? AppleMusicUserToken { get; private set; }

    public bool IsSpotifyConnected => !string.IsNullOrWhiteSpace(SpotifyAccessToken);
    public bool IsAppleMusicConnected =>
        !string.IsNullOrWhiteSpace(AppleDeveloperToken) && !string.IsNullOrWhiteSpace(AppleMusicUserToken);

    /// <summary>
    /// Runs Spotify OAuth 2.0 Authorization Code with PKCE cleanly for native Windows desktop apps.
    /// </summary>
    public async Task<bool> ConnectSpotifyPkceAsync(string clientId, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(clientId)) return false;

        string verifier = GeneratePkceVerifier();
        string challenge = ComputePkceChallenge(verifier);
        string state = Convert.ToHexString(RandomNumberGenerator.GetBytes(16));

        string authUrl =
            "https://accounts.spotify.com/authorize" +
            $"?client_id={Uri.EscapeDataString(clientId.Trim())}" +
            "&response_type=code" +
            $"&redirect_uri={Uri.EscapeDataString(SpotifyLoopbackRedirect)}" +
            $"&scope={Uri.EscapeDataString(SpotifyScopes)}" +
            $"&state={Uri.EscapeDataString(state)}" +
            "&code_challenge_method=S256" +
            $"&code_challenge={Uri.EscapeDataString(challenge)}";

        using var listener = new HttpListener();
        listener.Prefixes.Add(SpotifyLoopbackRedirect);
        listener.Start();

        Process.Start(new ProcessStartInfo { FileName = authUrl, UseShellExecute = true });

        using CancellationTokenRegistration reg = ct.Register(() => listener.Stop());
        HttpListenerContext context = await listener.GetContextAsync();
        string? code = context.Request.QueryString["code"];
        string? returnedState = context.Request.QueryString["state"];

        byte[] html = Encoding.UTF8.GetBytes(
            "<html><body style='background:#000;color:#fff;font-family:Segoe UI'><h3>Spotify connected to Ambient Rim. You may close this tab.</h3></body></html>");
        context.Response.ContentType = "text/html; charset=utf-8";
        context.Response.ContentLength64 = html.Length;
        await context.Response.OutputStream.WriteAsync(html, ct);
        context.Response.OutputStream.Close();
        listener.Stop();

        if (string.IsNullOrWhiteSpace(code) || !string.Equals(state, returnedState, StringComparison.Ordinal))
        {
            return false;
        }

        using var form = new FormUrlEncodedContent(new Dictionary<string, string>
        {
            ["client_id"] = clientId.Trim(),
            ["grant_type"] = "authorization_code",
            ["code"] = code,
            ["redirect_uri"] = SpotifyLoopbackRedirect,
            ["code_verifier"] = verifier,
        });

        using HttpResponseMessage tokenRes = await _http.PostAsync("https://accounts.spotify.com/api/token", form, ct);
        if (!tokenRes.IsSuccessStatusCode) return false;

        await using var stream = await tokenRes.Content.ReadAsStreamAsync(ct);
        using JsonDocument doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
        if (!doc.RootElement.TryGetProperty("access_token", out JsonElement accessEl)) return false;

        SpotifyAccessToken = accessEl.GetString();
        SpotifyRefreshToken = doc.RootElement.TryGetProperty("refresh_token", out JsonElement refEl)
            ? refEl.GetString()
            : null;
        int expiresIn = doc.RootElement.TryGetProperty("expires_in", out JsonElement expEl) && expEl.TryGetInt32(out int sec)
            ? sec
            : 3600;
        SpotifyExpiresAtUtc = DateTimeOffset.UtcNow.AddSeconds(expiresIn);
        return IsSpotifyConnected;
    }

    public void SetAppleMusicTokens(string developerToken, string musicUserToken)
    {
        AppleDeveloperToken = developerToken.Trim();
        AppleMusicUserToken = musicUserToken.Trim();
    }

    public async Task<IReadOnlyList<SyncedPlaylist>> SyncSpotifyPlaylistsAsync(CancellationToken ct)
    {
        if (!IsSpotifyConnected) return Array.Empty<SyncedPlaylist>();

        using var req = new HttpRequestMessage(HttpMethod.Get, "https://api.spotify.com/v1/me/playlists?limit=50");
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", SpotifyAccessToken);

        using HttpResponseMessage res = await _http.SendAsync(req, ct);
        if (!res.IsSuccessStatusCode) return Array.Empty<SyncedPlaylist>();

        await using var stream = await res.Content.ReadAsStreamAsync(ct);
        using JsonDocument doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
        if (!doc.RootElement.TryGetProperty("items", out JsonElement items) || items.ValueKind != JsonValueKind.Array)
        {
            return Array.Empty<SyncedPlaylist>();
        }

        var list = new List<SyncedPlaylist>();
        foreach (JsonElement item in items.EnumerateArray())
        {
            string id = item.TryGetProperty("id", out JsonElement idEl) ? idEl.GetString() ?? "" : "";
            string name = item.TryGetProperty("name", out JsonElement nameEl) ? nameEl.GetString() ?? "Playlist" : "Playlist";
            string uri = item.TryGetProperty("uri", out JsonElement uriEl) ? uriEl.GetString() ?? "" : "";
            int count = item.TryGetProperty("tracks", out JsonElement trEl) &&
                        trEl.TryGetProperty("total", out JsonElement totEl) &&
                        totEl.TryGetInt32(out int total)
                ? total
                : 0;

            string cover = "";
            if (item.TryGetProperty("images", out JsonElement imgs) &&
                imgs.ValueKind == JsonValueKind.Array &&
                imgs.GetArrayLength() > 0 &&
                imgs[0].TryGetProperty("url", out JsonElement urlEl))
            {
                cover = urlEl.GetString() ?? "";
            }

            if (!string.IsNullOrWhiteSpace(id))
            {
                list.Add(new SyncedPlaylist(id, "Spotify", name, uri, cover, count));
            }
        }
        return list;
    }

    public async Task<bool> PlaySpotifyTrackAsync(string trackUri, string? contextUri, CancellationToken ct)
    {
        if (!IsSpotifyConnected || string.IsNullOrWhiteSpace(trackUri)) return false;

        object payload = !string.IsNullOrWhiteSpace(contextUri)
            ? new { context_uri = contextUri, offset = new { uri = trackUri } }
            : new { uris = new[] { trackUri } };

        using var req = new HttpRequestMessage(HttpMethod.Put, "https://api.spotify.com/v1/me/player/play")
        {
            Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json")
        };
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", SpotifyAccessToken);

        using HttpResponseMessage res = await _http.SendAsync(req, ct);
        return res.IsSuccessStatusCode;
    }

    public async Task<IReadOnlyList<SyncedPlaylist>> SyncAppleMusicPlaylistsAsync(CancellationToken ct)
    {
        if (!IsAppleMusicConnected) return Array.Empty<SyncedPlaylist>();

        using var req = new HttpRequestMessage(HttpMethod.Get, "https://api.music.apple.com/v1/me/library/playlists?limit=50");
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", AppleDeveloperToken);
        req.Headers.TryAddWithoutValidation("Music-User-Token", AppleMusicUserToken);

        using HttpResponseMessage res = await _http.SendAsync(req, ct);
        if (!res.IsSuccessStatusCode) return Array.Empty<SyncedPlaylist>();

        await using var stream = await res.Content.ReadAsStreamAsync(ct);
        using JsonDocument doc = await JsonDocument.ParseAsync(stream, cancellationToken: ct);
        if (!doc.RootElement.TryGetProperty("data", out JsonElement data) || data.ValueKind != JsonValueKind.Array)
        {
            return Array.Empty<SyncedPlaylist>();
        }

        var list = new List<SyncedPlaylist>();
        foreach (JsonElement item in data.EnumerateArray())
        {
            string id = item.TryGetProperty("id", out JsonElement idEl) ? idEl.GetString() ?? "" : "";
            string name = "Apple Music Playlist";
            string cover = "";

            if (item.TryGetProperty("attributes", out JsonElement attrs))
            {
                if (attrs.TryGetProperty("name", out JsonElement nEl)) name = nEl.GetString() ?? name;
                if (attrs.TryGetProperty("artwork", out JsonElement artEl) &&
                    artEl.TryGetProperty("url", out JsonElement uEl))
                {
                    cover = (uEl.GetString() ?? "").Replace("{w}", "400").Replace("{h}", "400").Replace("{f}", "jpg");
                }
            }

            if (!string.IsNullOrWhiteSpace(id))
            {
                list.Add(new SyncedPlaylist(id, "Apple Music", name, id, cover, 0));
            }
        }
        return list;
    }

    private static string GeneratePkceVerifier() =>
        Convert.ToBase64String(RandomNumberGenerator.GetBytes(48))
            .Replace("+", "-").Replace("/", "_").TrimEnd('=');

    private static string ComputePkceChallenge(string verifier)
    {
        byte[] hash = SHA256.HashData(Encoding.ASCII.GetBytes(verifier));
        return Convert.ToBase64String(hash).Replace("+", "-").Replace("/", "_").TrimEnd('=');
    }

    public void Dispose() => _http.Dispose();
}
