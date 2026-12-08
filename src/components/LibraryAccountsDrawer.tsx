import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Disc3,
  Library,
  Loader2,
  LogOut,
  Play,
  Radio,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { formatTimeMMSS } from '../engine/dsp';
import {
  MusicProvider,
  ProviderAuthStatus,
  UnifiedPlaylist,
  UnifiedTrack,
} from '../engine/musicServices';

function SpotifyBrandIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M12 2C6.477 2 2 6.477 2 12s4.477 10 10 10 10-4.477 10-10S17.523 2 12 2zm4.586 14.424a.623.623 0 01-.857.207c-2.348-1.435-5.304-1.76-8.785-.964a.623.623 0 11-.277-1.215c3.809-.87 7.076-.496 9.713 1.115a.623.623 0 01.206.857zm1.223-2.722a.78.78 0 01-1.072.257c-2.687-1.652-6.785-2.131-9.965-1.166a.78.78 0 01-.452-1.493c3.632-1.102 8.147-.568 11.233 1.33a.78.78 0 01.256 1.072zm.105-2.835c-3.223-1.914-8.54-2.09-11.618-1.156a.935.935 0 11-.542-1.79c3.532-1.072 9.404-.865 13.115 1.338a.935.935 0 01-.955 1.608z" />
    </svg>
  );
}

function AppleMusicBrandIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M19.5 3.2a.75.75 0 00-.84-.18l-9.5 2.4a.75.75 0 00-.56.73v9.78a3.25 3.25 0 101.5 2.74V9.77l8-2.02v6.18a3.25 3.25 0 101.5 2.74V3.85a.75.75 0 00-.1-.65z" />
    </svg>
  );
}

interface LibraryAccountsDrawerProps {
  authStatus: ProviderAuthStatus;
  appleConnected: boolean;
  connectingProvider: 'spotify' | 'apple-music' | null;
  autoPickupEnabled: boolean;
  onToggleAutoPickup: (enabled: boolean) => void;
  playlists: UnifiedPlaylist[];
  selectedPlaylistId: string | null;
  playlistTracks: UnifiedTrack[];
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  searchResults: UnifiedTrack[];
  searchingTracks: boolean;
  loadingTracks: boolean;
  syncingPlaylists: boolean;
  activeTrackId: string;
  activePrimaryColor: string;
  statusMessage: string | null;
  onConnectSpotify: () => void;
  onDisconnectSpotify: () => void;
  onConnectAppleMusic: () => void;
  onDisconnectAppleMusic: () => void;
  onSyncAllPlaylists: () => void;
  onSelectPlaylist: (playlist: UnifiedPlaylist) => void;
  onPlayTrack: (track: UnifiedTrack, playlist: UnifiedPlaylist | null) => void;
  onClose: () => void;
}

export function LibraryAccountsDrawer({
  authStatus,
  appleConnected,
  connectingProvider,
  autoPickupEnabled,
  onToggleAutoPickup,
  playlists,
  selectedPlaylistId,
  playlistTracks,
  searchQuery,
  onSearchQueryChange,
  searchResults,
  searchingTracks,
  loadingTracks,
  syncingPlaylists,
  activeTrackId,
  activePrimaryColor,
  statusMessage,
  onConnectSpotify,
  onDisconnectSpotify,
  onConnectAppleMusic,
  onDisconnectAppleMusic,
  onSyncAllPlaylists,
  onSelectPlaylist,
  onPlayTrack,
  onClose,
}: LibraryAccountsDrawerProps) {
  const [providerFilter, setProviderFilter] = useState<'all' | MusicProvider>('all');

  const filteredPlaylists = useMemo(() => {
    if (providerFilter === 'all') return playlists;
    return playlists.filter((p) => p.provider === providerFilter);
  }, [playlists, providerFilter]);

  const selectedPlaylist = useMemo(
    () => playlists.find((p) => p.id === selectedPlaylistId) ?? null,
    [playlists, selectedPlaylistId]
  );

  const isSearching = searchQuery.trim().length > 0;
  const spotifyConnected = authStatus.spotify.connected;

  return (
    <aside
      aria-label="Music Accounts and Playlists"
      className="z-30 flex max-h-[calc(100%-24px)] w-[336px] max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-2xl border border-white/15 bg-zinc-950/90 text-zinc-100 shadow-[0_24px_70px_rgba(0,0,0,0.88)] backdrop-blur-2xl"
    >
      {/* Drawer Header */}
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div className="flex items-center gap-2">
          <Library className="h-3.5 w-3.5 text-zinc-300" />
          <span className="font-display text-xs font-semibold tracking-wide text-zinc-100">
            Music Accounts &amp; Library
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onSyncAllPlaylists}
            disabled={syncingPlaylists}
            title="Sync playlists"
            aria-label="Sync playlists"
            className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncingPlaylists ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close library drawer"
            className="rounded-lg p-1 text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-3.5">
        {/* Platform Connection Cards (Clean Consumer OAuth Sign-In) */}
        <div className="space-y-2.5">
          {/* Spotify Card */}
          <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3">
            {spotifyConnected ? (
              <div className="flex items-center justify-between gap-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  {authStatus.spotify.profile?.avatarUrl ? (
                    <img
                      src={authStatus.spotify.profile.avatarUrl}
                      alt={authStatus.spotify.profile.displayName}
                      className="h-8 w-8 shrink-0 rounded-full object-cover ring-1 ring-[#1DB954]/60"
                    />
                  ) : (
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#1DB954]/15 text-[#1DB954]">
                      <SpotifyBrandIcon className="h-4.5 w-4.5" />
                    </span>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#1DB954]" />
                      <span className="truncate text-xs font-semibold text-white">
                        Connected to Spotify
                      </span>
                    </div>
                    <p className="truncate text-[11px] text-zinc-400">
                      {authStatus.spotify.profile?.displayName ?? 'Spotify Account'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onDisconnectSpotify}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/12 bg-white/[0.06] px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 transition-colors hover:bg-white/14 hover:text-white"
                >
                  <LogOut className="h-3 w-3" />
                  Disconnect
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] text-zinc-400">
                  <span>Sign in with Spotify</span>
                  <span>Playlists &amp; playback</span>
                </div>
                <button
                  type="button"
                  onClick={onConnectSpotify}
                  disabled={connectingProvider === 'spotify'}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#1DB954] px-3.5 py-2 text-xs font-bold text-black transition-all hover:bg-[#1ed760] active:scale-[0.99] disabled:opacity-70"
                >
                  {connectingProvider === 'spotify' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <SpotifyBrandIcon className="h-4 w-4" />
                  )}
                  <span>Connect Spotify</span>
                </button>
              </div>
            )}
          </div>

          {/* Apple Music Card */}
          <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3">
            {appleConnected ? (
              <div className="flex items-center justify-between gap-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FA2D48]/15 text-[#FA2D48]">
                    <AppleMusicBrandIcon className="h-4.5 w-4.5" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#FA2D48]" />
                      <span className="truncate text-xs font-semibold text-white">
                        Connected to Apple Music
                      </span>
                    </div>
                    <p className="truncate text-[11px] text-zinc-400">
                      Apple ID Library{authStatus.appleMusic.storefront ? ` · ${authStatus.appleMusic.storefront.toUpperCase()}` : ''}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onDisconnectAppleMusic}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/12 bg-white/[0.06] px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 transition-colors hover:bg-white/14 hover:text-white"
                >
                  <LogOut className="h-3 w-3" />
                  Disconnect
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] text-zinc-400">
                  <span>Sign in with Apple Music</span>
                  <span>Apple ID via MusicKit</span>
                </div>
                <button
                  type="button"
                  onClick={onConnectAppleMusic}
                  disabled={connectingProvider === 'apple-music'}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#FA2D48] px-3.5 py-2 text-xs font-bold text-white transition-all hover:bg-[#ff425b] active:scale-[0.99] disabled:opacity-70"
                >
                  {connectingProvider === 'apple-music' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <AppleMusicBrandIcon className="h-4 w-4" />
                  )}
                  <span>Connect Apple Music</span>
                </button>
              </div>
            )}
          </div>

          {/* Auto-Detect Active Track Toggle */}
          <label className="flex cursor-pointer items-center justify-between rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2 text-[11px] text-zinc-300">
            <span className="flex items-center gap-1.5">
              <Radio className="h-3.5 w-3.5" style={{ color: activePrimaryColor }} />
              <span>Auto-pick active playing track</span>
            </span>
            <input
              type="checkbox"
              checked={autoPickupEnabled}
              onChange={(e) => onToggleAutoPickup(e.target.checked)}
              className="h-3.5 w-3.5 accent-amber-500"
            />
          </label>

          {statusMessage && (
            <p className="rounded-xl border border-white/12 bg-white/[0.06] px-3 py-2 text-[11px] leading-snug text-zinc-200">
              {statusMessage}
            </p>
          )}
        </div>

        {/* Unified In-App Search (searches authenticated Spotify / Apple Music sessions & built-in library) */}
        <div className="border-t border-white/10 pt-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder={
                spotifyConnected || appleConnected
                  ? 'Search Spotify, Apple Music, or library…'
                  : 'Search tracks in library…'
              }
              aria-label="Search tracks"
              className="w-full rounded-xl border border-white/10 bg-black/60 py-2 pl-8 pr-8 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-white/25 focus:outline-none"
            />
            {isSearching && (
              <button
                type="button"
                onClick={() => onSearchQueryChange('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-zinc-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {isSearching ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-zinc-400">
              <span>Search Results</span>
              {searchingTracks && <Loader2 className="h-3 w-3 animate-spin" />}
            </div>
            {searchResults.length === 0 && !searchingTracks ? (
              <p className="py-4 text-center text-xs text-zinc-500">
                No matching tracks found.
              </p>
            ) : (
              <div className="space-y-1">
                {searchResults.map((track) => {
                  const isCurrent = track.id === activeTrackId;
                  return (
                    <button
                      key={`search-${track.provider}-${track.id}`}
                      type="button"
                      onClick={() => onPlayTrack(track, null)}
                      className={`group flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition-colors ${
                        isCurrent ? 'bg-white/14' : 'hover:bg-white/[0.07]'
                      }`}
                    >
                      <div className="relative h-8 w-8 shrink-0 overflow-hidden rounded-md bg-zinc-900">
                        {track.coverUrl ? (
                          <img src={track.coverUrl} alt={track.title} className="h-full w-full object-cover" />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-zinc-500">
                            <Disc3 className="h-3.5 w-3.5" />
                          </div>
                        )}
                        <div className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                          <Play className="h-3 w-3 fill-white text-white" />
                        </div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p
                          className="truncate text-xs font-medium"
                          style={{ color: isCurrent ? activePrimaryColor : '#f4f4f5' }}
                        >
                          {track.title}
                        </p>
                        <p className="truncate text-[10.5px] text-zinc-400">
                          {track.artist}
                          <span className="mx-1 text-zinc-600">·</span>
                          {track.provider === 'spotify'
                            ? 'Spotify'
                            : track.provider === 'apple-music'
                              ? 'Apple Music'
                              : 'Built-In'}
                        </p>
                      </div>
                      <span className="shrink-0 font-mono text-[10px] tabular-nums text-zinc-500">
                        {formatTimeMMSS(track.durationSec)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Synced Playlists */}
            <div className="border-t border-white/10 pt-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[11px] font-medium text-zinc-400">Synced Playlists</span>
                <span className="font-mono text-[10.5px] tabular-nums text-zinc-500">
                  {filteredPlaylists.length}
                </span>
              </div>

              <div className="mb-2.5 grid grid-cols-4 gap-1 rounded-xl bg-white/[0.05] p-1 text-[10.5px]">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'spotify', label: 'Spotify' },
                    { id: 'apple-music', label: 'Apple' },
                    { id: 'studio', label: 'Built-In' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setProviderFilter(tab.id)}
                    className={`rounded-lg py-1 font-medium transition-colors ${
                      providerFilter === tab.id
                        ? 'bg-white/18 text-white'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {filteredPlaylists.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/12 px-3 py-4 text-center text-[11px] text-zinc-500">
                  Sign in above to sync your playlists from this service.
                </div>
              ) : (
                <div className="space-y-1">
                  {filteredPlaylists.map((pl) => {
                    const isSelected = pl.id === selectedPlaylistId;
                    return (
                      <button
                        key={`${pl.provider}-${pl.id}`}
                        type="button"
                        onClick={() => onSelectPlaylist(pl)}
                        className={`flex w-full items-center gap-2.5 rounded-xl border p-2 text-left transition-colors ${
                          isSelected
                            ? 'border-white/25 bg-white/12'
                            : 'border-transparent bg-white/[0.03] hover:bg-white/[0.08]'
                        }`}
                      >
                        {pl.coverUrl ? (
                          <img
                            src={pl.coverUrl}
                            alt={pl.name}
                            className="h-9 w-9 shrink-0 rounded-lg object-cover"
                          />
                        ) : (
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10 text-zinc-400">
                            <Disc3 className="h-4 w-4" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-zinc-100">{pl.name}</p>
                          <p className="truncate text-[10.5px] text-zinc-400">
                            {pl.provider === 'spotify'
                              ? 'Spotify'
                              : pl.provider === 'apple-music'
                                ? 'Apple Music'
                                : 'Built-In Studio'}
                            {pl.trackCount > 0 ? ` · ${pl.trackCount} tracks` : ''}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Tracks Inside Selected Playlist */}
            {selectedPlaylist && (
              <div className="border-t border-white/10 pt-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="truncate text-[11px] font-semibold text-zinc-200">
                    {selectedPlaylist.name}
                  </span>
                  <span className="shrink-0 text-[10.5px] text-zinc-500">Click to play</span>
                </div>

                {loadingTracks ? (
                  <p className="py-3 text-center text-xs text-zinc-500">Loading tracks…</p>
                ) : playlistTracks.length === 0 ? (
                  <p className="py-3 text-center text-xs text-zinc-500">No playable tracks found.</p>
                ) : (
                  <div className="space-y-1">
                    {playlistTracks.map((track) => {
                      const isCurrent = track.id === activeTrackId;
                      return (
                        <button
                          key={`${track.provider}-${track.id}`}
                          type="button"
                          onClick={() => onPlayTrack(track, selectedPlaylist)}
                          className={`group flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left transition-colors ${
                            isCurrent ? 'bg-white/14' : 'hover:bg-white/[0.07]'
                          }`}
                        >
                          <div className="relative h-8 w-8 shrink-0 overflow-hidden rounded-md bg-zinc-900">
                            {track.coverUrl ? (
                              <img
                                src={track.coverUrl}
                                alt={track.title}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-zinc-500">
                                <Disc3 className="h-3.5 w-3.5" />
                              </div>
                            )}
                            <div className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                              <Play className="h-3 w-3 fill-white text-white" />
                            </div>
                          </div>

                          <div className="min-w-0 flex-1">
                            <p
                              className="truncate text-xs font-medium"
                              style={{ color: isCurrent ? activePrimaryColor : '#f4f4f5' }}
                            >
                              {track.title}
                            </p>
                            <p className="truncate text-[10.5px] text-zinc-400">{track.artist}</p>
                          </div>

                          <span className="shrink-0 font-mono text-[10px] tabular-nums text-zinc-500">
                            {formatTimeMMSS(track.durationSec)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
