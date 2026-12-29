// minimal loader: downloads the latest core.js from GitHub and runs it
import "frida-il2cpp-bridge";
import Java from "frida-java-bridge";

// forks: change this, or players can change OTA_REPO in settings.txt
const DEFAULT_REPO = "OneEye134/HSTLoader";
const FOLDER = "/sdcard/HSTLoader";
const SETTINGS = FOLDER + "/settings.txt";

// also send console.log to logcat: adb logcat -s HSTLoader
const logWrite = new NativeFunction(Module.getGlobalExportByName("__android_log_write"),
    "int", ["int", "pointer", "pointer"]);
const logTag = Memory.allocUtf8String("HSTLoader");
const consoleLog = console.log;
console.log = (...parts) => {
    logWrite(4, logTag, Memory.allocUtf8String(parts.join(" ")));
    consoleLog(...parts);
};

// opens the "All files access" page if the game does not have it yet
function askForAccess(app) {
    if (Java.use("android.os.Environment").isExternalStorageManager()) return;
    const uri = Java.use("android.net.Uri").parse("package:" + app.getPackageName());
    const intent = Java.use("android.content.Intent")
        .$new("android.settings.MANAGE_APP_ALL_FILES_ACCESS_PERMISSION", uri);
    intent.addFlags(0x10000000); // new task
    app.startActivity(intent);
}

function download(url) {
    const connection = Java.use("java.net.URL").$new(url).openConnection();
    connection.setConnectTimeout(5000);
    connection.setReadTimeout(10000);
    const scanner = Java.use("java.util.Scanner")
        .$new(connection.getInputStream(), "UTF-8").useDelimiter("\\A");
    try {
        return "" + scanner.next();
    } finally {
        scanner.close();
    }
}

// compares "X.Y.Z" versions number by number
function isNewer(a, b) {
    const x = a.split("."), y = b.split(".");
    for (let i = 0; i < 3; i++) {
        const difference = (parseInt(x[i]) || 0) - (parseInt(y[i]) || 0);
        if (difference !== 0) return difference > 0;
    }
    return false;
}

function readSaved(path) {
    try { return File.readAllText(path); } catch (_) { return null; }
}

// KEY=value lines; missing keys get defaults
function readSettings() {
    const settings = { OTA_REPO: DEFAULT_REPO, CORE_VERSION: "0.0.0" };
    for (const line of (readSaved(SETTINGS) || "").split("\n")) {
        const at = line.indexOf("=");
        if (at > 0) settings[line.slice(0, at).trim()] = line.slice(at + 1).trim();
    }
    return settings;
}

function saveSettings(settings) {
    try {
        Java.use("java.io.File").$new(FOLDER).mkdirs();
        File.writeAllText(SETTINGS, Object.entries(settings).map(([k, v]) => k + "=" + v).join("\n") + "\n");
    } catch (e) {
        console.log("could not save settings.txt: " + e); // no file access yet
    }
}

// a moment later, so the game is up
setTimeout(() => Java.perform(() => {
    const app = Java.use("android.app.ActivityThread").currentApplication();
	const load = Java.use("android.view.animation.AnimationUtils")
		.loadAnimation.overload("android.content.Context", "int");
	load.implementation = function (context, id) {
		try {
			return load.call(this, context, id);
		} catch (e) {
			console.log("missing animation " + id);
			return Java.use("android.view.animation.AlphaAnimation").$new(1.0, 1.0);
		}
	};
    try { askForAccess(app); } catch (e) { console.log("storage permission: " + e); }

    // the last good download is kept, with the repo it came from
    const dir = app.getFilesDir().getAbsolutePath();
    const settings = readSettings();
    const repo = settings.OTA_REPO;
    let code = readSaved(dir + "/core.js");
    // a different repo has its own version numbers, so start over
    const current = code && readSaved(dir + "/core.repo") === repo ? settings.CORE_VERSION : "0.0.0";
    const BASE = "https://raw.githubusercontent.com/" + repo + "/main/dist/";

    try {
        const info = JSON.parse(download(BASE + "versions.json"));
        const latest = info.latest_version;
        if (!/^\d+\.\d+\.\d+$/.test(latest)) throw new Error("bad latest_version: " + latest);
        if (isNewer(latest, current)) {
            code = download(BASE + "core-" + latest + ".js");
            File.writeAllText(dir + "/core.js", code);
            File.writeAllText(dir + "/core.repo", repo);
            settings.CORE_VERSION = latest;
            console.log("updated " + current + " -> " + latest);
        } else {
            console.log("up to date: " + current);
        }
        File.writeAllText(dir + "/changelog.txt", String(info.changelog || ""));
    } catch (e) {
        console.log("update failed, using saved copy: " + e);
    }
    saveSettings(settings);

    if (!code) return console.log("no saved copy yet");
    const changelog = readSaved(dir + "/changelog.txt") || "No changelog";
    new Function("HST", code)({ changelog });
}), 3000);