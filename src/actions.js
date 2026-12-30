// game.call, game.spawn and game.vehicles
import { player, events, listeners, SHOT, queue, queueJump, FLY, CLIMB, VEHICLE, FIGHT, TORNADO, dummy } from "./events.js";
import { image, none, findAll, manager } from "./unity.js";

// the player's components of one class
export function parts(className) {
    const list = player.method("GetComponents").overload("System.Type")
        .invoke(image.class(className).type.object);
    return Array.from(list);
}
export const on = (className, method, ...args) => {
    for (const part of parts(className)) part.method(method, args.length).invoke(...args);
};

// holds fire until the gun has shot `times` times, or gives up (no ammo)
export function fire(times) {
    events.shot(); // hooks OnShot so the shots can be counted
    let left = times;
    const end = Date.now() + times * 2000;
    const set = listeners.shot ??= new Set();
    const count = () => { left--; };
    set.add(count);
    const press = () => {
        if (left <= 0 || Date.now() > end) return set.delete(count);
        for (const gun of parts(SHOT)) {
            if (!gun.method("Running").invoke()) gun.method("Run").invoke();
            gun.method("Control").invoke(true, true);
        }
        queue.push(press); // again next frame
    };
    press();
}

export const calls = {
    hurt: (amount = 10) => on("App.Util.Health", "ApplyDamage", amount, 0, none()),
    die: () => on("App.Util.Health", "Kill", 0, none()),
    jump: () => { queueJump(); },
    flyStart: () => on(FLY, "Run"),
    flyStop: () => on(FLY, "Stop"),
    climbStart: () => on(CLIMB, "Run"),
    climbStop: () => on(CLIMB, "Stop"),
    vehicleOn: () => {
        // one driver component per vehicle type: run the one with a vehicle in reach
        for (const driver of parts(VEHICLE)) {
            if (driver.method("Runnable").invoke(false, false)) {
                return driver.method("Run").invoke(false, false, false);
            }
        }
        console.log("vehicleOn: no vehicle in reach");
    },
    vehicleOff: () => {
        for (const driver of parts(VEHICLE)) {
            if (driver.method("Running").invoke()) driver.method("Stop").invoke();
        }
    },
    // the game always calls Run before attacking
    punch: () => { on(FIGHT, "Run"); on(FIGHT, "Control", true, true, false); },
    shot: (times = 1) => fire(times),
    tornado: () => {
        for (const t of findAll.invoke(image.class(TORNADO).type.object)) return t.method("Activate").invoke();
    },
};

export const npcTypes = ["civil", "police", "rescuer"]; // the game's EnemyType order
// the game's VehicleCategory order
export const kinds = ["common", "sport", "police", "taxi", "ambulance", "firetruck", "garbage", "motorbike",
    "skateboard", "bicycle", "gyroboard", "tank", "tankAI", "mech", "mechAI", "airplane", "airplaneAI",
    "special", "helicopter"];

// a point 6 units in front of the player
export function inFront() {
    const transform = player.method("get_transform").invoke();
    const position = transform.method("get_position").invoke();
    const forward = transform.method("get_forward").invoke();
    for (const axis of ["x", "z"]) position.field(axis).value += forward.field(axis).value * 6;
    return position;
}

export const spawns = {
    dummy([fn, undos, options, owner]) {
        const actor = dummy.spawn(player, options?.replace !== false, owner);
        undos.push(actor.remove); // turning the mod off removes it
        fn(actor);
    },
    npc(type) {
        const spawner = manager("App.Spawn.HumanSpawner");
        const spawn = spawner.class.methods.find(m => m.name === "Spawn" &&
            m.parameters[0].type.name.endsWith("EnemyType"));
        spawner.method("Spawn").overload(...spawn.parameters.map(p => p.type.name))
            .invoke(npcTypes.indexOf(type), inFront(), true, true, none());
    },
    vehicle(what) {
        const prefabs = manager("App.Prefabs.PrefabsManager");
        const kind = kinds.indexOf(what);
        const prefab = kind >= 0
            ? prefabs.method("GetRandomVehicle").invoke(kind)
            : prefabs.method("GetVehicle").overload("System.String").invoke(Il2Cpp.string(what));
        if (prefab.isNull()) return console.log("no vehicle " + what);
        manager("App.Spawn.VehicleSpawner").method("SpawnVehicle").invoke(inFront(), prefab);
    },
};

// [{id, name}] of one vehicle category
export function vehicleList(kind) {
    const items = manager("App.Settings.VehicleSettings").method("get_Item")
        .overload("App.Settings.VehicleCategory").invoke(kinds.indexOf(kind));
    return Array.from(items, item => ({
        id: item.method("get_ID").invoke().content,
        name: item.method("get_Name").invoke().content,
    }));
}
