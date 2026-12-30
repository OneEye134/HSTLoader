# HSTLoader

A mod loader for the game Hurricane Superhero Typhoon. Mods are `.hstmod` files written in plain JavaScript.

HSTLoader is unofficial and not made or endorsed by HGames-ArtWorks. It does not include or change the game: its launcher runs the copy you have installed.

## Requirements
- An arm64 Android phone, Android 11 or newer
- The game installed, version 1.8.0

## Install
1. Install the game.
2. Download the HSTLoader APK from the [Releases page](https://github.com/OneEye134/HSTLoader/releases) and install it.
3. Open HSTLoader and allow **All files access** when asked, then open HSTLoader again.

Keep the internet on for the first start: the loader downloads its latest version from this repository. After that it can use the saved copy offline.

The launcher keeps its own save data, so your progress from the normal game does not appear in it.

## Mods
1. Put `.hstmod` files in `/sdcard/HSTLoader/mods/`.
2. Restart HSTLoader.
3. Tap **MODS** on the main menu. Tap a mod to turn it on or off.

A mod runs code inside the game with the loader's file access, so only install mods from people you trust.

To write your own, see [API.md](API.md).

## Updates
The loader checks this repository at every start. To use a fork, change `OTA_REPO` in `/sdcard/HSTLoader/settings.txt`.

## Problems
The game may crash or lag, mostly with mods that spawn a lot. Turn your mods off to find the one causing it. To collect a log from a computer:

```
adb logcat -d -s HSTLoader Frida Unity DEBUG > log.txt
```

## License
GPL-3.0, see [LICENSE](LICENSE).