# HANDOFF: HSTLoader (Hurricane Superhero Tornado mod loader)

**Working rule: small steps only. No big changes unless asked.**

## NEXT TASK
Load Frida Gadget (.so) with our agent.js inside the launcher app.

## Status (2026-12-29)
- **Launcher works fully** (user confirmed): the installed, unmodified game runs inside `com.chidee.hstloader`. No Frida in it yet.
- Frida + Gadget patched APK with `frida -l agent.js`: mod menu, `.hstmod` cards and storage access worked.
- Written but NOT confirmed on device: OTA loader, settings.txt, low-level dummy API, Changelog button (core 1.0.4), inject.bat.

## Environment
- Windows 10, cmd + Clink. Node, Python, Java, Gradle. **No Android Studio.** Gradle: no daemon, RAM capped.
- Android SDK `C:\Android`. Frida 17.32.3, frida-il2cpp-bridge, frida-java-bridge, APKEditor, objection.
- Phone 25028RN03A, Android 15, arm64. No access to the game's Android/data.
- Project: `C:\Users\Chidee\Desktop\Code\Modding\HSTloader\Hurricane+Superhero+Tornado_1.8.0_APKPure`

## Game
`com.hgamesart.hurricanehero` 1.8.0, Unity 2022.3.62f2, IL2CPP. Code in Assembly-CSharp.

## Layout
- `hook.js`: loader. Reads `/sdcard/HSTLoader/settings.txt` (OTA_REPO, CORE_VERSION), fetches `dist/versions.json` (latest_version, changelog), then `core-X.Y.Z.js`. `DEFAULT_REPO` is still a placeholder unless changed.
- `src/main.js`, `src/dummy.js`: core. Build: `npx esbuild src/main.js --bundle --format=iife --outfile=dist/core-X.Y.Z.js`
- Agent: `npx frida-compile hook.js -o agent.js`
- Mods: `/sdcard/HSTLoader/mods/*.hstmod` = zip with manifest.json, main.js, icon.png
- `launcher/`: Gradle project (`gradle assembleDebug`)

## Launcher: how it works
- `createPackageContext` on the game, loads `UnityPlayer` from its class loader, passes the launcher Activity
- Activity overrides assets/resources/class loader/application info; `Resources.getIdentifier` maps our package name to the game's
- Manifest has stubs for `AssetPackExtractionService`, `ExtractionForegroundService`, and meta-data `com.google.android.gms.version` = 12451000

## Plan for the .so (untried)
1. In `launcher/src/main/jniLibs/arm64-v8a/`: `libfrida-gadget.so`, `libfrida-gadget.script.so` (agent.js), `libfrida-gadget.config.so` containing `{"interaction":{"type":"script","path":"libfrida-gadget.script.so"}}`
2. Make sure native libs are extracted (`useLegacyPackaging true`)
3. `System.loadLibrary("frida-gadget")` in MainActivity; first test with a script that only logs
4. Add `MANAGE_EXTERNAL_STORAGE` to the launcher manifest (not there yet)
5. Watch for: the Java bridge inside the launcher (class loader differs from the game's), script loading before Unity

## Known limits / gotchas
- Launcher saves are separate from the normal game's; ads and purchases may not work
- `Java.use` once crashed (access violation) when called from a Unity UI click
- `Button.ButtonClickedEvent.AddListener` with Il2Cpp.delegate aborts; hook `Button.OnPointerClick`
- Never commit game files (APK, libil2cpp.so, metadata, dumps)

## Later
Native loader (QuickJS + Dobby); split main.js into modules.
