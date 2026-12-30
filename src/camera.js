// game.camera: mods override fov, position or rotation of the main camera
import { image, unity, getComponents, nameOf } from "./unity.js";
import { eventHook } from "./events.js";
import { camera } from "./select.js";

let Camera; // UnityEngine.Camera
const held = {}; // "fov" | "position" | "rotation" -> { value, owner }
let seen = null; // handle of the camera already scanned
let normalFov = null; // the game's fov, saved before the first change

export function initCamera() {
    Camera = unity.class("UnityEngine.Camera");
}

const transformOf = view => view.method("get_transform").invoke();
const read = (view, property) => {
    const v = transformOf(view).method(property).invoke();
    return { x: v.field("x").value, y: v.field("y").value, z: v.field("z").value };
};

function write(view, getter, setter, value) {
    const transform = transformOf(view);
    const v = transform.method(getter).invoke();
    for (const axis of ["x", "y", "z"]) v.field(axis).value = value[axis];
    transform.method(setter).invoke(v);
}

function apply() {
    if (!held.fov && !held.position && !held.rotation) return;
    const view = camera();
    if (view.isNull()) return;
    if (held.fov) view.method("set_fieldOfView").invoke(held.fov.value);
    if (held.position) write(view, "get_position", "set_position", held.position.value);
    if (held.rotation) write(view, "get_eulerAngles", "set_eulerAngles", held.rotation.value);
}

// hooks the game's scripts on the camera and its parents, so our values are written after theirs
function follow(view) {
    let transform = transformOf(view);
    while (!transform.isNull()) {
        for (const part of getComponents(transform)) {
            const klass = image.tryClass(part.class.type.name);
            if (!klass) continue; // a Unity component
            console.log("camera: " + nameOf(transform) + " has " + klass.type.name);
            for (const method of ["Update", "LateUpdate", "FixedUpdate"]) {
                if (!klass.tryMethod(method)) continue;
                try {
                    eventHook(klass.type.name, method, (self, args, original) => {
                        const result = original();
                        try { apply(); } catch (e) { console.log("camera: " + e); }
                        return result;
                    });
                    console.log("camera: following " + klass.type.name + "." + method);
                } catch (e) {
                    console.log("camera: " + e);
                }
            }
        }
        transform = transform.method("get_parent").invoke();
    }
}

// called every frame of the player
export function cameraTick() {
    if (!held.fov && !held.position && !held.rotation) return;
    try {
        const view = camera();
        if (view.isNull()) return;
        const handle = view.handle.toString();
        if (handle !== seen) { // first use, or a new scene
            seen = handle;
            normalFov = view.method("get_fieldOfView").invoke();
            follow(view);
        }
        apply();
    } catch (e) {
        console.log("camera: " + e);
        for (const key of Object.keys(held)) delete held[key]; // or it prints every frame
    }
}

// one per game.camera call; reset() only drops what this one set
export function makeCamera() {
    const owner = {};
    const set = (key, value) => {
        if (key !== "fov" && ![value?.x, value?.y, value?.z].every(Number.isFinite)) throw new Error("camera " + key + " needs { x, y, z }");
        if (key === "fov" && !(value > 0 && value < 180)) throw new Error("camera fov must be between 0 and 180");
        if (key === "fov" && normalFov === null) normalFov = camera().method("get_fieldOfView").invoke();
        held[key] = { value: key === "fov" ? value : { x: value.x, y: value.y, z: value.z }, owner };
    };
    return {
        get fov() { return camera().method("get_fieldOfView").invoke(); },
        set fov(value) { set("fov", value); },
        get position() { return read(camera(), "get_position"); },
        set position(value) { set("position", value); },
        get rotation() { return read(camera(), "get_eulerAngles"); },
        set rotation(value) { set("rotation", value); },
        reset() {
            for (const key of Object.keys(held)) {
                if (held[key].owner !== owner) continue;
                delete held[key];
                // position and rotation come back by themselves, the game writes them every frame
                if (key === "fov" && normalFov !== null && !camera().isNull()) {
                    camera().method("set_fieldOfView").invoke(normalFov);
                }
            }
        },
    };
}
