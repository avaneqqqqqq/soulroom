# soulroom 0.3.3

- SoundCloud shows the full catalog duration from the first click, including both progress bars, seeking, keyboard navigation and optional fades. A partial HLS fragment no longer defines the song's length.
- Favorites from connected services load to completion in the background without scrolling. Lists keep their order and the UI renders additional rows as needed without limiting the loaded library.
- Import metadata without signing in to soulroom's provider connection: CSV, JSON, TXT, pasted artist/title lists and accessible SoundCloud profile likes links. The import preview reports duplicates and skipped rows, and can save to a playlist or soulroom favorites. Private libraries still require account access or a user-provided export. Spotify links that require authorization offer the file/list alternative.
- SoundCloud playlist imports hydrate missing metadata and no longer silently stop at 300 tracks. Authenticated Spotify playlist imports also continue past 300.
- The equalizer close icon stays centered in a sticky header. Shared dialog bounds and queue placement follow the current viewport. Native window minimum size now adapts to smaller/high-DPI displays.
- Verified with 110 automated tests and 56 muted Electron layout scenarios across window sizes and zoom factors. Physical multi-monitor switching still needs feedback on the user's actual display setup.

Imported files contain track metadata, not audio files. Playback remains subject to each source's availability; unavailable entries can be matched through the track's search-alternative action.
