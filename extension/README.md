# DayFlow Focus extension (Chrome and Edge, Manifest V3)

Blocks websites during DayFlow focus sessions. Source is in `src/`, static files in `static/`; `npm run build`
(or `npm run build:extension`) writes the loadable extension to `dist/`.

## Install (unpacked)

**Chrome:** open `chrome://extensions` → turn on *Developer mode* → *Load unpacked* → choose `extension\dist`.
**Edge:** open `edge://extensions` → turn on *Developer mode* → *Load unpacked* → choose `extension\dist`.

## Connect it to DayFlow

1. In DayFlow: *Settings → Browser extension → Create new token* and copy it (shown once).
2. In the extension: open its *Block list and settings* page, enter your DayFlow address
   (`http://localhost:3000` locally), paste the token, click *Connect*.
3. Add sites on DayFlow's *Focus* page or in the extension's options. They are blocked while a focus session runs,
   whether it was started in DayFlow or from the extension popup.

You can also use the extension alone (no token): start a timer from the popup and block the sites you list there.

## Safety valves

* **Emergency exit** — in the popup and on the block page; ends focus immediately, even offline.
* **Unblock for 5 minutes** — per site, from the block page; resets with the next session.
* Blocking ends on time even if DayFlow is unreachable, and resumes correctly after a browser restart.

## Permissions

`declarativeNetRequest` (the blocking rules), `storage`, `alarms` (periodic sync). Required host access is limited to
`localhost`/`127.0.0.1`. Everything else is *optional* and requested only when you connect a deployed DayFlow or
opt in to the friendly block page. Without that opt-in a blocked site shows the browser's standard "blocked" page.

## Limits

Browser-level only: it cannot block Android/iOS or desktop apps, other browsers, or private windows (unless you allow
the extension there). Anyone with access to the browser can disable it. No native Android blocking is claimed.
