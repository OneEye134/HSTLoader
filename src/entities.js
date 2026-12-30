// what mods get for you, NPCs and vehicles
import { image, findAll, nameOf, PLAYER, none, manager } from "./unity.js";
import { hookTick, queue, player } from "./events.js";

export const healthOf = new WeakMap(); // entity -> its Health

// GetComponentInParent(Type) is missing from this game, so walk up by hand
export function inParent(component, type) {
    let transform = component.method("get_transform").invoke();
    while (!transform.isNull()) {
        const found = transform.method("GetComponent").overload("System.Type").invoke(type);
        if (!found.isNull()) return found;
        transform = transform.method("get_parent").invoke();
    }
    return null;
}

export const isPerson = health => !health.method("GetComponent").overload("System.Type")
    .invoke(image.class("App.Player.CharacterControl").type.object).isNull();

export function positionOf(component) {
    const point = component.method("get_transform").invoke().method("get_position").invoke();
    return { x: point.field("x").value, y: point.field("y").value, z: point.field("z").value };
}

export function nearest(origin, skip, type, count, fn) {
    if (type !== "npc" && type !== "vehicle") throw new Error("no entity type " + type);
    if (!Number.isInteger(count) || count < 1) throw new Error("count must be 1 or more");
    if (typeof fn !== "function") throw new Error("selectNearest needs a function");
    hookTick();
    queue.push(() => {
        const kind = image.class(type === "npc" ? "App.Player.CharacterControl" : "App.Vehicles.VehicleComponents")
            .type.object;
        const from = origin();
        const found = [];
        for (const health of findAll.invoke(image.class("App.Util.Health").type.object)) {
            const object = health.method("get_gameObject").invoke();
            if (!object.method("get_activeInHierarchy").invoke() || nameOf(health) === PLAYER) continue;
            if (health.handle.toString() === skip || health.method("Dead").invoke()) continue;
            if (inParent(health, kind) === null) continue;
            // a driver or rider is inside a vehicle, but is not one
            if (type === "vehicle" && isPerson(health)) continue;
            const at = positionOf(health);
            found.push({ health, distance: Math.hypot(at.x - from.x, at.y - from.y, at.z - from.z) });
        }
        found.sort((a, b) => a.distance - b.distance);
        fn(found.slice(0, count).map(f => entityFor(f.health)));
    });
}

// what a mod gets for an entity: e.speed = 2 and e.set("speed", 2) do the same
export function entityFor(health, extra = {}) {
    const component = (className, key) => {
        const found = health.method("GetComponent").overload("System.Type")
            .invoke(image.class(className).type.object);
        if (found.isNull()) throw new Error(nameOf(health) + " has no " + key);
        return found;
    };
    const number = (key, value) => {
        if (!Number.isFinite(value)) throw new Error(key + " needs a number");
        return value;
    };
    // a number stored in a field of one of its components
    const field = (className, fieldName, key, readOnly) => ({
        get: () => component(className, key).field(fieldName).value,
        set: readOnly ? null : value => { component(className, key).field(fieldName).value = number(key, value); },
    });
    // a car can keep its Health on a part, so move the whole car
    const body = () => {
        const car = isPerson(health) ? null : inParent(health, image.class("App.Vehicles.VehicleComponents").type.object);
        return (car ?? health).method("get_transform").invoke();
    };
    const vector = (property, key) => ({
        get() {
            const v = body().method("get_" + property).invoke();
            return { x: v.field("x").value, y: v.field("y").value, z: v.field("z").value };
        },
        set(value) {
            const transform = body();
            const v = transform.method("get_" + property).invoke();
            for (const axis of ["x", "y", "z"]) v.field(axis).value = number(key + "." + axis, value?.[axis]);
            transform.method("set_" + property).invoke(v);
        },
    });

    const control = "App.Player.CharacterControl";
    const fly = "App.Player.FlyController";
    const swim = "App.Player.SwimController";
    const life = "App.Util.Health";
    const attributes = {
        health: {
            get: field(life, "currentHealth", "health").get,
            set(value) {
                // dying needs the game's own method
                if (number("health", value) <= 0) return health.method("Kill").invoke(0, none());
                health.field("currentHealth").value = value;
            },
        },
        maxHealth: field(life, "maxHealth", "maxHealth"),
        position: vector("position", "position"),
        rotation: vector("eulerAngles", "rotation"), // degrees
        size: {
            get: () => body().method("get_localScale").invoke().field("x").value,
            set(value) {
                const size = Math.min(Math.max(number("size", value), 0.2), 5);
                const transform = body();
                const v = transform.method("get_localScale").invoke();
                for (const axis of ["x", "y", "z"]) v.field(axis).value = size;
                transform.method("set_localScale").invoke(v);
            },
        },
        speed: field(control, "m_MoveSpeedMultiplier", "speed"),
        jumpPower: field(control, "m_JumpPower", "jumpPower"),
        gravity: field(control, "m_GravityMultiplier", "gravity"),
        animSpeed: field(control, "m_AnimSpeedMultiplier", "animSpeed"),
        turnSpeed: field(control, "m_MovingTurnSpeed", "turnSpeed"),
        grounded: field(control, "m_IsGrounded", "grounded", true),
        oxygen: field(swim, "currentOxygen", "oxygen"),
        maxOxygen: field(swim, "maxOxygen", "maxOxygen"),
        flySpeed: field(fly, "horizontalForce", "flySpeed"),
        flyLift: field(fly, "upForce", "flyLift"),
        ...extra,
    };

    const find = key => {
        if (!attributes.hasOwnProperty(key)) throw new Error("no attribute " + key);
        return attributes[key];
    };
    const write = (key, value) => {
        const attribute = find(key);
        if (!attribute.set) throw new Error(key + " is read only");
        attribute.set(value);
    };
    const entity = { name: nameOf(health), get: key => find(key).get(), set: write };
    for (const key of Object.keys(attributes)) {
        Object.defineProperty(entity, key, {
            enumerable: true,
            get: () => attributes[key].get(),
            set: value => write(key, value),
        });
    }
    healthOf.set(entity, health);
    return entity;
}

// you: everything an entity has, plus stars, energy, maxEnergy (read only) and money
export function playerValues() {
    const part = className => player.method("GetComponent").overload("System.Type")
        .invoke(image.class(className).type.object);
    const energy = () => part("App.Util.EnergyScript");
    const crime = () => manager("App.Player.CrimeManager");
    const wallet = () => {
        const found = Il2Cpp.gc.choose(image.class("App.CurrencyExchange.Managers.CurrencyManager"));
        if (!found.length) throw new Error("no money manager yet");
        return found[0];
    };
    const money = () => wallet().method("GetCurrencyQuantity").invoke(0); // 0: game money

    function setStars(stars) {
        if (stars <= 0) return crime().method("ResetStates").invoke();
        const levels = crime().field("criminalityTresholds").value;
        const i = Math.min(Math.round(stars), levels.length) - 1;
        const next = i + 1 < levels.length ? levels.get(i + 1) : crime().field("maxCrime").value;
        // between two thresholds, so it does not drop a star at once
        crime().method("SetCrime").invoke((levels.get(i) + next) / 2);
    }

    const number = (key, value) => {
        if (!Number.isFinite(value)) throw new Error(key + " needs a number");
        return value;
    };
    return entityFor(part("App.Util.Health"), {
        stars: {
            get: () => crime().method("get_StarCount").invoke(),
            set: value => setStars(number("stars", value)),
        },
        energy: {
            get: () => energy().field("currentEnergy").value,
            set: value => { energy().field("currentEnergy").value = number("energy", value); },
        },
        maxEnergy: { get: () => energy().method("get_MaxEnergy").invoke() },
        money: {
            get: money,
            set(value) {
                const change = Math.round(number("money", value)) - money();
                if (change === 0) return;
                wallet().method(change > 0 ? "Add" : "Remove")
                    .overload("App.CurrencyExchange.Enums.CurrencyType", "System.Int32")
                    .invoke(0, Math.abs(change));
            },
        },
    });
}
