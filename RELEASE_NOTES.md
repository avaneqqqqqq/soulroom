# soulroom 0.3.4

- Seeking SoundCloud for the first time prepares a complete, range-capable MP3 and resumes at the requested position instead of relying on the first streamed fragment.
- Rapid seeks update one pending target. Paused playback stays paused; changing tracks cancels old seek listeners; failed preparation never automatically starts at zero.
- The lower bar, full player, favorites, lyric-line clicks, keyboard navigation and evening resume use the same seek coordinator. Automatic stream recovery also requests seekable SoundCloud media when restoring a nonzero position.
- Audio conversion handles an early pipe closure safely.
- Verified with 114 automated tests and muted native Electron playback: a first 3.03-second fragment was replaced with a 20.04-second file, resumed at 12.5 seconds, and a paused seek stayed paused.
