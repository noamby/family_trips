# Makolet from the iPhone Home Screen

In Safari: Share, Add to Home Screen, leave Open as Web App enabled, then open Makolet from its new icon. The installed app uses the web service and normal Firebase access checks. Do not assume it already has a Safari tab's sign-in or saved project. If an invite opens in Safari, copy the original invite and choose Paste an invitation in Makolet from the icon. Review the project, add it, then tap Google sign-in. No offline private lists or push notifications are added by this release.

## What is tested

- Apple touch icon and stable manifest start URL/scope, portrait notch and landscape drawer with simulated safe areas, and the pinned header/search.
- A separate Home Screen storage context, an invitation from Safari imported without opening a new window, deliberate Google sign-in after setup, a blocked popup followed by retry, view-only permissions, reload, and adding a second invitation without replacing the first.

At the repository root, after installing the test dependency and Playwright WebKit as described in `tests/browser-flows.test.mjs`, run:

```sh
GROCERY_WEBKIT_TESTS=1 CHROME_BIN=/path/to/chrome node --test grocery_management/tests/*.test.mjs
```

The WebKit test uses iPhone viewport/input settings, a simulated standalone flag and safe areas, and synthetic Firebase credentials and grants. It cannot verify the iOS system Share menu, Home Screen icon masking, status bar, actual virtual keyboard, or Google's authenticated handoff in a real installed web app. On an iPhone with a test Google account and a private test invitation, check those in portrait and landscape, close/reopen from the icon and confirm account persistence. If Google sign-in cannot return to the installed app, use the original invite in Safari; this does not share its session automatically. Keep Firebase's popup flow on GitHub Pages. A redirect change would require its own supported hosting/auth-domain design and be tested separately.
