# soulroom 0.3.5

- Includes the seekable SoundCloud stream preparation introduced in 0.3.4: the first seek waits for complete range-capable media and restores the chosen position.
- Play/pause during seek preparation changes the pending playback intent and cannot accidentally start the reloading resource at zero. The controls and status show the pending operation.
- Rapid seeks share one preparation job; paused songs stay paused; switching tracks cancels stale callbacks. Lyrics, progress bars, keyboard seeks and evening resume use the same coordinator.
- Verified with 115 automated tests and muted native Electron playback of a partial first response followed by a full seekable file.
