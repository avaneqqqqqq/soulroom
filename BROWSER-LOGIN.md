# SoundCloud: browser login

1. Open https://soundcloud.com/you/apps and register an application named soulroom.
2. Set its redirect URI to `soulroom://auth/soundcloud` exactly.
3. In the installed soulroom, open Sources → SoundCloud → Configure browser login.
4. Enter the application's Client ID and Client Secret locally. Do not send the secret in chat or commit it to GitHub.
5. Choose Sign in through browser. Complete SoundCloud login (including Google when offered by SoundCloud), allow the browser to open soulroom, and return to the player.

SoundCloud currently documents Artist Pro as a prerequisite for API application registration. Check eligibility before paying for anything.

This setup is for a locally configured developer application. A public release with one shared Client Secret needs a separate hosted OAuth service: the secret must not be embedded in the installer or frontend. The public source contains no application credentials. Existing embedded-window login remains available.

The implementation uses a one-time state, PKCE S256, a ten-minute login expiry, validation of the callback scheme/host/path, and server-side token exchange/refresh. Callback codes and tokens are not passed to the renderer or logs. Real provider login still requires registered credentials and verification against SoundCloud.

Official documentation: https://developers.soundcloud.com/docs/api/guide#authentication
