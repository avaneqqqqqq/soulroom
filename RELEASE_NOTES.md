# soulroom 0.3.6

- Spotify connections now include a guide to browser login, Developer restrictions, redirect URLs and importing a library without login.
- Copy liked songs into local soulroom favorites, or choose multiple Spotify playlists with progress and retry of failed playlists. Original Spotify data remains unchanged.
- Spotify playlist loading continues beyond 300 and counts unavailable entries correctly when paging. Incomplete pages fail explicitly instead of producing an incomplete copy.
- Import Spotify account-export JSON containing several named playlists, preserving their structure. Imported favorites keep newest-first order and storage failures roll back local changes.
- Fixed the cover URL in the expanded player. Updated build-time tar dependency and migrated legacy checks to the current interface.
- Verified all 38 test files (137 reported tests, no failures or skips) and 64 muted offscreen Electron layout scenarios. Live Spotify account authorization and SoundCloud on an actual no-VPN connection remain separate checks.

## soulroom 0.3.5

- Includes the seekable SoundCloud stream preparation introduced in 0.3.4: the first seek waits for complete range-capable media and restores the chosen position.
- Play/pause during seek preparation changes the pending playback intent and cannot accidentally start the reloading resource at zero. The controls and status show the pending operation.
- Rapid seeks share one preparation job; paused songs stay paused; switching tracks cancels stale callbacks. Lyrics, progress bars, keyboard seeks and evening resume use the same coordinator.
- Verified with 115 automated tests and muted native Electron playback of a partial first response followed by a full seekable file.
