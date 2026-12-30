// the game's GUI and fingers: taps, the movement stick, dragging to look
import { unity, nameOf } from "./unity.js";
import { emit, listeners } from "./events.js";

const STICK = 0.15; // drag distance for a full push, as a part of the screen height
const fingers = new Map(); // finger id -> { left, start, last }

// called every frame of the player: "joystick" (left half) and "look" (right half)
export function guiTick() {
    if (!listeners.joystick?.size && !listeners.look?.size) return fingers.clear();
    try {
        const Input = Il2Cpp.domain.assembly("UnityEngine.InputLegacyModule").image.class("UnityEngine.Input");
        const Screen = unity.class("UnityEngine.Screen");
        const width = Screen.method("get_width").invoke(), height = Screen.method("get_height").invoke();
        const down = new Set();
        const count = Input.method("get_touchCount").invoke();
        for (let i = 0; i < count; i++) {
            const touch = Input.method("GetTouch").invoke(i);
            const id = touch.method("get_fingerId").invoke();
            const position = touch.method("get_position").invoke();
            const now = { x: position.field("x").value, y: position.field("y").value };
            down.add(id);
            const finger = fingers.get(id);
            if (!finger) {
                fingers.set(id, { left: now.x < width / 2, start: now, last: now });
                continue;
            }
            if (finger.left) {
                let x = (now.x - finger.start.x) / (height * STICK), y = (now.y - finger.start.y) / (height * STICK);
                const length = Math.max(1, Math.hypot(x, y));
                emit("joystick", { x: x / length, y: y / length });
            } else {
                emit("look", { dx: (now.x - finger.last.x) / height, dy: (now.y - finger.last.y) / height });
            }
            finger.last = now;
        }
        for (const id of fingers.keys()) if (!down.has(id)) fingers.delete(id);
    } catch (e) {
        console.log("gui: " + e);
        listeners.joystick?.clear(); // or it prints every frame
        listeners.look?.clear();
    }
}

// called with the character's movement vector; block() keeps the character still
export function filterMove(vector) {
    if (!listeners.move?.size) return;
    const [x, y, z] = ["x", "y", "z"].map(axis => vector.field(axis).value);
    if (!emit("move", { x, y, z })) for (const axis of ["x", "y", "z"]) vector.field(axis).value = 0;
}

// called for every button tap; false means a mod blocked it
export function filterClick(button) {
    return !listeners.click?.size || emit("click", { name: nameOf(button) });
}
