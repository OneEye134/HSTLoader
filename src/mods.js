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
import { missionList } from "./missions.js";

// what one mod gets as `game`; everything it adds goes into `undos` so it can be disabled
export function makeGame(undos) {
    const owner = {}; // this mod's dummies, so replacing one leaves other mods' alone
    const game = {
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
        // the list of missions arrives in fn, on the next frame
        missions(fn) {
            hookTick();
            queue.push(() => fn(missionList()));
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

export const running = new Map(); // mod file -> undo list
export const offFile = MODS + "/disabled.json";
export let disabled = new Set();

export function startMod(mod) {
    const undos = [];
    try {
        new Function("game", File.readAllText(mod.folder + "/main.js"))(makeGame(undos));
        running.set(mod.file, undos);
        console.log("ran " + mod.name);
    } catch (e) {
        for (const undo of undos) undo();
        console.log(mod.name + ": " + e);
    }
}

export function toggleMod(mod) {
    if (disabled.delete(mod.file)) {
        startMod(mod);
    } else {
        disabled.add(mod.file);
        for (const undo of running.get(mod.file) ?? []) undo();
        running.delete(mod.file);
    }
    try { File.writeAllText(offFile, JSON.stringify([...disabled])); }
    catch (e) { console.log("save " + offFile + ": " + e); }
}

// runs each enabled mod's main.js once, at launch
export function runMods() {
    for (const mod of listMods()) {
        if (mod.folder && !disabled.has(mod.file)) startMod(mod);
    }
}

export function initMods() {
    try { disabled = new Set(JSON.parse(File.readAllText(offFile))); } catch (e) {} // none yet
}
