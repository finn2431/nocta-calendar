# Nocta 1.0.1

Fix release for native confirmation dialogs.

## Fixed

- AI approvals and destructive confirmations (delete, edit, restore, remove) now show a real dialog on macOS, iPad, Android and Wear OS. Previously `window.confirm` was silently answered with “decline” inside the native WebView shells, so the assistant always reported “user declined action”.
- The approval prompt now names the affected event or calendar.
- Rebuilt all native bundles with the fix.

## Assets

| File | What it is |
| --- | --- |
| `nocta-android-1.2.apk` | Android phone app (Android 8+) |
| `nocta-watch-1.0.apk` | Wear OS app / round phone preview |
| `Nocta-macOS.zip` | macOS app (Apple silicon) |
| `SHA256SUMS.txt` | Checksums |

The iPad app is built from `ios/` with `npm run ipad` when the device is connected.
