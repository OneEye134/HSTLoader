// reading .hstmod files

export const MODS = "/sdcard/HSTLoader/mods";
export const libc = (fn, ret, args) => new NativeFunction(Module.getGlobalExportByName(fn), ret, args);
export const mkdir = libc("mkdir", "int", ["pointer", "int"]);
export const opendir = libc("opendir", "pointer", ["pointer"]);
export const readdir = libc("readdir", "pointer", ["pointer"]);
export const closedir = libc("closedir", "int", ["pointer"]);
export const system = libc("system", "int", ["pointer"]);
export const sh = command => system(Memory.allocUtf8String(command));

// unzips <file>.hstmod into <file>/ and returns the card label
export function loadMod(file) {
    // the name goes into a shell command, so only allow safe characters
    if (!/^[\w +.-]+\.hstmod$/.test(file) || file.startsWith(".")) return { name: file + " (bad name)" };
    const folder = MODS + "/" + file.slice(0, -".hstmod".length);
    try {
        const status = sh(`unzip -o -q '${MODS}/${file}' -d '${folder}'`);
        if (status !== 0) throw new Error("unzip failed, status " + status);
        const manifest = JSON.parse(File.readAllText(folder + "/manifest.json"));
        return {
            file,
            folder,
            name: (manifest.name || file) + (manifest.version ? " " + manifest.version : ""),
            maker: manifest.maker,
            description: manifest.description,
            icon: folder + "/" + (manifest.icon || "icon.png"),
        };
    } catch (e) {
        console.log(file + ": " + e);
        return { name: file + " (error)" };
    }
}

export function listMods() {
    for (const path of ["/sdcard/HSTLoader", MODS]) mkdir(Memory.allocUtf8String(path), 0o775);
    const dir = opendir(Memory.allocUtf8String(MODS));
    if (dir.isNull()) {
        return [{ name: "No folder access" }];
    }
    const files = [];
    let entry;
    while (!(entry = readdir(dir)).isNull()) {
        const file = entry.add(19).readUtf8String(); // d_name
        if (file.endsWith(".hstmod")) files.push(file);
    }
    closedir(dir);
    return files.length ? files.sort().map(loadMod) : [{ name: "No mods" }];
}
