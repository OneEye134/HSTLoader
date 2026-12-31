// the `game` object, and turning mods on and off
import { image } from "./unity.js";
import { hooked, events, listeners, hookTick, hookJump, queue, player } from "./events.js";
import { calls, spawns, npcTypes, kinds, vehicleList } from "./actions.js";
import { playerValues, nearest, positionOf, healthOf } from "./entities.js";
import { clearSelection, startPicking } from "./select.js";
import { openScreen, closeScreen } from "./screen.js";
import { buttons, renderButtons, removeButton } from "./buttons.js";
import { MODS, listMods } from "./files.js";
import { makeCamera } from "./camera.js";
import { questList } from "./quests.js";

// what one mod gets as `game`; everything it adds goes into `undos` so it can be disabled
export function makeGame(undos, mod) {
    const owner = {}; // this mod's dummies, so replacing one leaves other mods' alone
    const game = {
        // shares an API: factory(game) gets the game of the mod using it and returns the functions
        export(factory) {
            if (typeof factory !== "function") throw new Error("export needs a function");
            exported.set(mod.id, factory);
            undos.push(() => exported.delete(mod.id));
        },
        // what a dependency exported, set up for this mod so it is cleaned up with this mod
        dependency(id) {
            if (!mod.dependencies.includes(id)) throw new Error(id + " is not in dependencies");
            const factory = exported.get(id);
            if (!factory) throw new Error(id + " exports nothing");
            return factory(game);
        },
        hook(className, methodName, fn) {
            // full name first: some short names exist twice
            const klass = image.tryClass(className) ?? image.classes.find(c => c.name === className);
            if (!klass) throw new Error("no class " + className);
            const key = klass.type.name + "." + methodName;
            // a second implementation would silently replace the first
            if (hooked.has(key)) throw new Error(key + " is already hooked");
            const method = klass.method(methodName);
            method.implementation = function (...args) {
                const original = (...a) => this.method(methodName, a.length).invoke(...a);
                return fn(original, this, ...args);
            };
            hooked.add(key);
            undos.push(() => { method.revert(); hooked.delete(key); });
        },
        on(event, fn) {
            if (!events.hasOwnProperty(event)) throw new Error("no event " + event);
            events[event]();
            const set = listeners[event] ??= new Set();
            const listener = data => fn(data);
            set.add(listener);
            const off = () => { set.delete(listener); };
            undos.push(off);
            return off;
        },
        call(event, ...args) {
            if (!calls.hasOwnProperty(event)) throw new Error("cannot call " + event);
            hookTick();
            if (event === "jump") hookJump();
            queue.push(() => calls[event](...args));
        },
        // dummy only: { replace: false } keeps earlier dummies, for armies
        spawn(type, what = { npc: "civil", vehicle: "sport" }[type], options) {
            if (!spawns.hasOwnProperty(type)) throw new Error("cannot spawn " + type);
            if (type === "npc" && !npcTypes.includes(what)) throw new Error("no npc " + what);
            if (type === "dummy" && typeof what !== "function") throw new Error("spawn dummy needs a function");
            hookTick();
            queue.push(() => spawns[type](type === "dummy" ? [what, undos, options, owner] : what));
        },
        // the list arrives in fn, on the next frame
        vehicles(kind, fn) {
            if (!kinds.includes(kind)) throw new Error("no category " + kind);
            hookTick();
            queue.push(() => fn(vehicleList(kind)));
        },
        // the list of quests arrives in fn, on the next frame
        quests(fn) {
            hookTick();
            queue.push(() => fn(questList()));
        },
        // your own values, passed to fn on the next frame
        player(fn) {
            hookTick();
            queue.push(() => fn(playerValues()));
        },
        // fn gets the camera on the next frame; turning the mod off resets it
        camera(fn) {
            hookTick();
            const cam = makeCamera();
            queue.push(() => fn(cam));
            undos.push(cam.reset);
        },
        // the next tap on an NPC or vehicle selects it and passes it to fn
        select(fn) {
            hookTick();
            queue.push(() => { clearSelection(); startPicking(fn); console.log("select: tap an NPC or vehicle"); });
            if (!undos.includes(clearSelection)) undos.push(clearSelection);
        },
        // fn gets up to count living "npc" or "vehicle" entities, nearest first
        selectNearest(type, count, fn) {
            nearest(() => positionOf(player), null, type, count, fn);
        },
        // the same, measured from a position { x, y, z }
        selectNearestFromPos(pos, type, count, fn) {
            if (![pos?.x, pos?.y, pos?.z].every(Number.isFinite)) throw new Error("selectNearestFromPos needs { x, y, z }");
            const from = { x: pos.x, y: pos.y, z: pos.z };
            nearest(() => from, null, type, count, fn);
        },
        // the same, measured from an entity, which is left out of the result
        selectNearestFromEntity(entity, type, count, fn) {
            const health = healthOf.get(entity);
            if (!health) throw new Error("selectNearestFromEntity needs an entity");
            nearest(() => positionOf(health), health.handle.toString(), type, count, fn);
        },
        // a panel with options [label, fn]; a tap closes it unless fn returns true
        screen(title, options) {
            hookTick();
            queue.push(() => openScreen(title, options));
            if (!undos.includes(closeScreen)) undos.push(closeScreen);
            return closeScreen;
        },
        // place: "top", "float" (drag it anywhere) or "settings" (Options and Pause screens)
        button(label, fn, place = "top") {
            if (!["top", "float", "settings"].includes(place)) throw new Error("no button place " + place);
            const button = { label, fn, place };
            buttons.push(button);
            hookTick();
            queue.push(renderButtons); // drawn on Unity's thread
            const remove = () => removeButton(button);
            undos.push(remove);
            return remove;
        },
    };
    return game;
}

export const running = new Map(); // mod file -> { mod, undos }
export const offFile = MODS + "/disabled.json";
export let disabled = new Set();
export const errors = new Map(); // mod file -> why it did not start
const exported = new Map(); // mod id -> factory from game.export
let installed = []; // every mod in the folder, from the last scan

// reads the folder again; two mods cannot share an id
export function scanMods() {
    installed = listMods();
    const taken = new Set();
    for (const mod of installed) {
        if (!mod.folder || mod.problem) continue;
        if (taken.has(mod.id)) mod.problem = "duplicate id " + mod.id;
        taken.add(mod.id);
    }
    return installed;
}

const usable = mod => mod.folder && !mod.problem && !disabled.has(mod.file);

// starts the mod after its dependencies; chain catches mods that depend on each other
export function startMod(mod, chain = []) {
    if (running.has(mod.file)) return true;
    if (!usable(mod)) return false;
    const fail = why => {
        errors.set(mod.file, why);
        console.log(mod.name + ": " + why);
        return false;
    };
    if (chain.includes(mod.id)) return fail("dependency loop");
    for (const id of mod.dependencies) {
        const needed = installed.find(m => m.folder && !m.problem && m.id === id);
        if (!needed) return fail("missing " + id);
        if (disabled.has(needed.file)) return fail(id + " is off");
        if (!startMod(needed, [...chain, mod.id])) return fail(id + " did not start");
    }
    const undos = [];
    try {
        new Function("game", File.readAllText(mod.folder + "/main.js"))(makeGame(undos, mod));
    } catch (e) {
        for (const undo of undos) undo();
        return fail(String(e));
    }
    running.set(mod.file, { mod, undos });
    errors.delete(mod.file);
    console.log("ran " + mod.name);
    return true;
}

// stops the mods that use this one first
export function stopMod(file) {
    const entry = running.get(file);
    if (!entry) return;
    running.delete(file);
    for (const [other, { mod }] of running) {
        if (mod.dependencies.includes(entry.mod.id)) stopMod(other);
    }
    for (const undo of entry.undos) undo();
}

// what the MODS card shows
export function status(mod) {
    if (mod.problem) return { tag: "BLOCKED", why: mod.problem };
    if (disabled.has(mod.file)) return { tag: "OFF" };
    if (running.has(mod.file)) return { tag: "ON" };
    return { tag: "NOT RUNNING", why: errors.get(mod.file) };
}

export function toggleMod(mod) {
    if (mod.problem) return;
    if (disabled.delete(mod.file)) {
        errors.clear();
        for (const other of installed) startMod(other); // also the mods that were waiting for it
    } else {
        disabled.add(mod.file);
        errors.delete(mod.file);
        stopMod(mod.file);
        // records why the mods that used it are not running
        for (const other of installed) if (other.dependencies?.length && usable(other)) startMod(other);
    }
    try { File.writeAllText(offFile, JSON.stringify([...disabled])); }
    catch (e) { console.log("save " + offFile + ": " + e); }
}

// runs each enabled mod's main.js once, at launch
export function runMods() {
    for (const mod of scanMods()) startMod(mod);
}

export function initMods() {
    try { disabled = new Set(JSON.parse(File.readAllText(offFile))); } catch (e) {} // none yet
}
