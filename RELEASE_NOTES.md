# soulroom 0.3.2

- SoundCloud playback first resolves audio using the saved account session, without waiting for web client key scraping.
- Public SoundCloud media and artwork can use an enabled, reachable local Windows system proxy in automatic mode. Other services and account authorization retain their existing routes. No VPN settings are changed.
- The default lyrics backdrop is transparent again. The initial unintended 15% setting is migrated to zero; custom values are preserved. Optional dimming applies only to lyrics.
- Removed the extra header settings button; its settings remain under Appearance.
- Optional SoundCloud browser OAuth supports PKCE and a registered callback protocol. Application credentials are configured locally and are not distributed. SoundCloud currently requires Artist Pro to register an application; existing embedded login remains the default and needs no API app registration.

Browser OAuth registration and limitations: BROWSER-LOGIN.md.
## Listening console and karaoke

- Reworked the bottom console into consistent track, transport, sound, view, and session groups, with responsive layouts for narrow windows.
- Cover-only mode and mini-player are now one-click icons in the bottom console, including the expanded player. Removed their duplicate switches from Appearance.
- Karaoke sources with real word timings take priority over a slightly faster line-timed result, with a bounded 1.2-second grace period and a fresh cache version. The text panel labels available word timing explicitly.
- Verified with 104 automated tests, full-track SoundCloud decoding, and muted Electron interface checks from 760 to 1600 pixels wide.
