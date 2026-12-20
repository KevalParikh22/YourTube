# Use YourTube from your phone (remote access)

**Status:** built 2026-12-19 (steps 2–5), off by default; step 6, the real-phone check, is S32 in MANUAL-TESTS.md. Choices made: the setting survives a restart (the token still guards it); the access link is shown with a Copy button instead of a QR code (no QR library, and no outside service); no service worker (Chrome installs without one now; add one only if a phone refuses).
**Background:** [mobile-options.md](mobile-options.md) compares this with a separate phone app and with hosting, and recommends this one.

## The idea

Your computer at home keeps doing all the work: reading YouTube, local AI, transcription, the database. The phone opens the same dashboard over a private, encrypted connection and can install it as a home-screen app.

```
Phone (Chrome / Safari)  ──HTTPS over Tailscale──▶  Home PC: tailscale serve  ──▶  YourTube at 127.0.0.1:8765
```

- **Tailscale** is a free private network between your own devices. It gives the PC an address like `https://my-pc.tailnet-name.ts.net` that only devices signed in to your Tailscale account can open.
- `tailscale serve` forwards that address to the dashboard on the PC. The dashboard itself keeps listening only on `127.0.0.1`, as today.

## What you get

- Every page on the phone: Home, Library, rating, Ask, Knowledge, Tools, Settings (the phone layout was done on 2026-11-01).
- **Install as an app:** because the address is HTTPS, Chrome on Android (and Samsung Internet) offers *Install app*; Safari on iPhone offers *Add to Home Screen*. It opens full screen with the YourTube icon.
- Local AI keeps running on the PC's graphics card; nothing extra is sent to any cloud.
- Works from anywhere (home Wi-Fi or mobile data), not only at home.

## What it does not do

- **The PC must be on** and YourTube running (the background service does that).
- Nothing runs on the phone itself: no offline use, no on-device AI. That would be a separate phone app; see [mobile-options.md](mobile-options.md).

## Security

The dashboard today accepts requests only when all of these hold (`yourtube/dashboard.py`):
1. the **Host** header is `127.0.0.1` or `localhost` (`ALLOWED_HOSTS`, protection against DNS rebinding);
2. the request carries the **access token** cookie (`ytkb_token`, set by opening the access link once);
3. POSTs carry `X-YTKB: 1` and a JSON body (protection against cross-site requests).

The remote design keeps 2 and 3 unchanged and widens 1 by exactly one name:

- **Off by default.** A switch in Settings → General: **Open from my phone (Tailscale)**. When on, the PC's Tailscale name (for example `my-pc.tailnet-name.ts.net`) is added to the allowed hosts; nothing else is.
- **The token stays required.** Someone on your Tailscale network without the access link gets the "open the access link" page and nothing else.
- **Never `tailscale funnel`.** Funnel publishes the address to the whole internet. The guide says so in bold, and the switch refuses a name that is not a `*.ts.net` Tailscale name.
- **The cookie** gets the `Secure` flag when the page is opened over HTTPS.
- **Anyone you share your Tailscale network with** could reach the page (and still needs the token). Keep the tailnet to your own devices.
- **Sign-in on the phone:** open the access link once on the phone. The settings page shows it as a **QR code** so it doesn't have to be typed.

## Build plan (when approved)

| Step | What | Size |
|---|---|---|
| 1 | **Try it by hand first, no code:** install Tailscale on the PC and the phone, enable HTTPS certificates in the Tailscale admin console, run `tailscale serve --bg 8765`, open the `https://…ts.net` address on the phone. Expect the dashboard to refuse it (Host check); note what Host header arrives | 15 min, user |
| 2 | `settings.json` key `remote_host` (one Tailscale name or empty); `_host_ok` accepts it; `POST /api/ai/settings` validates it as `^[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net$`; tests for accept, refuse other names, refuse when empty | small |
| 3 | Settings → General: the switch, the detected name (from `tailscale status --json` when available, else typed), the access link as a QR code (generated in the page, no outside service), a warning about Funnel | small |
| 4 | Install as an app: `web/static/manifest.webmanifest` (name, icons 192/512 from `icon.svg`, `display: standalone`, theme colours), `<link rel="manifest">`, `<meta name="theme-color">`. A service worker only if Chrome still requires one for install; it never caches `/api/*` | small |
| 5 | `Secure` on the token cookie over HTTPS; docs: SETUP section "Use it from your phone", MANUAL-TESTS session | small |
| 6 | Manual test on the real phone: install, Home, rate a video, Ask, Stop a task, switch off, confirm the phone is refused | user |

## Open questions for the decision

1. Is Tailscale acceptable (a free account, an app on both devices)? The alternative, opening the dashboard on the home Wi-Fi only (`http://192.168…`), works without an account but **can't be installed as an app** (phones require HTTPS for that) and only works at home.
2. Should the switch survive a restart, or turn off each time the PC restarts (safer)?
3. Is any other device than your own phone meant to use it?

## Sources

See [mobile-options.md](mobile-options.md), section 3(a), for the Tailscale and app-install sources and their dates.
