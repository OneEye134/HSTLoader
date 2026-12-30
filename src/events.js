// game.on: the hooks behind each event, and the per-frame tick
import { image, isPlayer, nameOf, PLAYER, unity } from "./unity.js";
import { entityFor, isPerson } from "./entities.js";
import { selectionTick } from "./select.js";
import { cameraTick } from "./camera.js";
import { guiTick, filterMove } from "./gui.js";
import { makeDummy } from "./dummy.js";
export const hooked = new Set(); // "Class.method" already taken
export const eventHooks = new Set(); // the ones taken by game.on
export const listeners = {}; // event -> Set of functions
export const queue = []; // game.call jobs, run on Unity's thread
export let player = null; // the player's PlayerController, refreshed every frame
export let inWorld = false;
export let jumpQueued = false;
export let dummy;

// runs the listeners, returns false if one of them called block()
export function emit(event, data = {}) {
    let blocked = false;
    data.block = () => { blocked = true; };
    for (const fn of listeners[event] ?? []) {
        try { fn(data); } catch (e) {
            console.log(event + ": " + e);
            if (event === "tick") listeners[event].delete(fn); // or it prints every frame
        }
    }
    return !blocked;
}

export function eventHook(className, method, body) {
    const key = className + "." + method;
    if (eventHooks.has(key)) return;
    if (hooked.has(key)) throw new Error(key + " is taken by a game.hook");
    image.class(className).method(method).implementation = function (...args) {
        const original = () => this.method(method, args.length).invoke(...args);
        return body(this, args, original);
    };
    hooked.add(key);
    eventHooks.add(key);
}

// start/stop events: only when Running() would really change
export function toggleHook(className, method, event, from) {
    let last = 0, allowed = true;
    eventHook(className, method, (self, args, original) => {
        if (!isPlayer(self) || self.method("Running").invoke() !== from) return original();
        // getting on a vehicle calls Run twice, so ask the listeners only once
        if (event !== "vehicleOn" || Date.now() - last > 500) allowed = emit(event);
        last = Date.now();
        if (allowed) return original();
    });
}

export const dying = new Set(); // NPCs inside ApplyDamage, so a death is reported once

export const hearsNpcs = () => listeners.npcHurt?.size || listeners.npcDie?.size;

// runs the game's method and reports the NPC if that killed it
export function watchDeath(health, data, original) {
    const key = health.handle.toString();
    if (dying.has(key)) return original();
    dying.add(key);
    let result;
    try { result = original(); } finally { dying.delete(key); }
    if (health.method("Dead").invoke()) emit("npcDie", data);
    return result;
}

export function npcData(health, attacker, amount) {
    // beams name no attacker, so use whose beam is touching
    const by = !attacker.isNull() ? nameOf(attacker) : playerBeam ? PLAYER : "";
    return { entity: entityFor(health), amount, attacker: by, byPlayer: by === PLAYER };
}

export let playerBeam = false; // true while your beam is dealing damage

export function hookHealth() {
    for (const beam of ["LaserBeam", "LifeDrainBeam"]) {
        eventHook(beam, "OnTriggerStay", (self, args, original) => {
            const owner = self.field("<Owner>k__BackingField").value;
            playerBeam = !owner.isNull() && owner.class.name === "PlayerAgent";
            try { return original(); } finally { playerBeam = false; }
        });
    }
    eventHook("App.Util.Health", "ApplyDamage", (self, args, original) => {
        if (!isPlayer(self)) {
            if (!hearsNpcs() || !isPerson(self) || self.method("Dead").invoke()) return original();
            const hit = npcData(self, args[2], args[0]);
            if (!emit("npcHurt", hit)) return;
            args[0] = hit.amount;
            return watchDeath(self, hit, original);
        }
        if (self.method("Dead").invoke()) return original();
        const data = { amount: args[0], attacker: nameOf(args[2]) };
        if (!emit("hurt", data)) return;
        args[0] = data.amount;
        // shortcut: guesses death before armor is applied, so blocking "die" can stop a hit early
        if (data.amount >= self.field("currentHealth").value &&
            !emit("die", { amount: data.amount, attacker: data.attacker })) return;
        return original();
    });
    eventHook("App.Util.Health", "Kill", (self, args, original) => {
        if (!isPlayer(self)) {
            if (!hearsNpcs() || !isPerson(self) || self.method("Dead").invoke()) return original();
            return watchDeath(self, npcData(self, args[1], 0), original);
        }
        if (self.method("Dead").invoke()) return original();
        if (emit("die", { attacker: nameOf(args[1]) })) return original();
    });
}

export function hookJump() {
    let held = false, allowed = true;
    eventHook("App.Player.CharacterControl", "Move", (self, args, original) => {
        if (!isPlayer(self)) return original();
        filterMove(args[0]);
        if (jumpQueued) { args[3] = true; jumpQueued = false; }
        if (args[3] && !held) allowed = emit("jump");
        held = args[3];
        if (!allowed) args[3] = false;
        return original();
    });
}

export let swimming = false;
export function hookSwim() {
    const swim = "App.Player.SwimController";
    eventHook(swim, "OnStartSwim", (self, args, original) => {
        if (isPlayer(self) && !swimming) {
            if (!emit("swimStart")) return;
            swimming = true;
        }
        return original();
    });
    // the game calls this all the time on land
    eventHook(swim, "OnEndSwim", (self, args, original) => {
        if (isPlayer(self) && swimming) {
            if (!emit("swimEnd")) return;
            swimming = false;
        }
        return original();
    });
}

export const FLY = "App.Player.FlyController", CLIMB = "App.Player.ClimbController";
export const VEHICLE = "App.Player.AbstractVehicleDriver";
export const FIGHT = "App.Player.FightSystem.AdvancedFightController", SHOT = "App.Player.ShotController";
export const TORNADO = "App.Abilities.Tornado.Tornado";

// an event that is just one method on the player
export const simple = (className, method, event) => () => eventHook(className, method, (self, args, original) => {
    if (!isPlayer(self) || emit(event)) return original();
});

export function hookEnd() {
    hookTick(); // the tick is what notices the start
    eventHook("App.Player.PlayerController", "OnDestroy", (self, args, original) => {
        if (isPlayer(self) && inWorld) {
            inWorld = false;
            player = null;
            emit("end");
        }
        return original();
    });
}

export const events = {
    start: () => hookEnd(), // needs the end too, so it can fire again
    end: hookEnd,
    tick: () => hookTick(),
    hurt: hookHealth,
    die: hookHealth,
    npcHurt: hookHealth,
    npcDie: hookHealth, // cannot be blocked
    jump: hookJump,
    move: hookJump, // the same method carries both
    joystick: () => hookTick(),
    look: () => hookTick(),
    click: () => {}, // the menu already hooks every button
    swimStart: hookSwim,
    swimEnd: hookSwim,
    flyStart: () => toggleHook(FLY, "Run", "flyStart", false),
    flyStop: () => toggleHook(FLY, "Stop", "flyStop", true),
    climbStart: () => toggleHook(CLIMB, "Run", "climbStart", false),
    climbStop: () => toggleHook(CLIMB, "Stop", "climbStop", true),
    vehicleOn: () => toggleHook(VEHICLE, "Run", "vehicleOn", false),
    vehicleOff: () => toggleHook(VEHICLE, "Stop", "vehicleOff", true),
    punch: simple(FIGHT, "OnStrike", "punch"),
    shot: simple(SHOT, "OnShot", "shot"),
    tornado: () => eventHook(TORNADO, "Activate", (self, args, original) => {
        if (emit("tornado")) return original(); // the tornado is not the player object
    }),
};

// calls wait for the player's next frame, so they run on Unity's thread
export const sceneName = () => unity.class("UnityEngine.SceneManagement.SceneManager")
    .method("GetActiveScene").invoke().method("get_name").invoke().content;

export function hookTick() {
    eventHook("App.Player.PlayerController", "Update", (self, args, original) => {
        if (isPlayer(self)) {
            player = self;
            // the main menu has its own player object, it does not count as a start
            const scene = inWorld ? null : sceneName();
            if (!inWorld && scene !== "Menu") {
                inWorld = true;
                emit("start", { scene });
            }
            for (const job of queue.splice(0)) {
                try { job(); } catch (e) { console.log("call: " + e); }
            }
            dummy.tick(self);
            if (listeners.tick?.size) {
                const at = self.method("get_transform").invoke().method("get_position").invoke();
                const health = self.method("GetComponent").overload("System.Type")
                    .invoke(image.class("App.Util.Health").type.object);
                emit("tick", { player: {
                    position: { x: at.field("x").value, y: at.field("y").value, z: at.field("z").value },
                    dead: health.method("Dead").invoke(),
                } });
            }
            selectionTick();
            guiTick();
            cameraTick();
        }
        return original();
    });
}

export function initEvents() {
    dummy = makeDummy(image, unity);
}

export function queueJump() { jumpQueued = true; }
