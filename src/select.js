// game.select: tapping an entity, and the box over it
import { unity, findAll, image, nameOf, PLAYER, ui, textType } from "./unity.js";
import { layer, template } from "./buttons.js";
import { entityFor } from "./entities.js";

export let picking = null; // the fn waiting for a tap
export let selected = null; // the Health of the selected entity
export let box = null; // the blue box over it
export let healthText = null, shown = ""; // the health above the box

export function clearSelection() {
    picking = null;
    selected = null;
    if (box !== null) box.method("SetActive").invoke(false);
}

export const camera = () => unity.class("UnityEngine.Camera").method("get_main").invoke();

// where a point `up` above the entity is on the screen
export function onScreen(view, health, up) {
    const point = health.method("get_transform").invoke().method("get_position").invoke();
    point.field("y").value += up;
    const spot = view.method("WorldToScreenPoint").overload("UnityEngine.Vector3").invoke(point);
    return { x: spot.field("x").value, y: spot.field("y").value, depth: spot.field("z").value };
}

// the entity nearest to the finger, or null
export function entityAt(view, x, y) {
    const limit = unity.class("UnityEngine.Screen").method("get_height").invoke() * 0.12;
    let best = null, bestDistance = limit;
    for (const health of findAll.invoke(image.class("App.Util.Health").type.object)) {
        const object = health.method("get_gameObject").invoke();
        if (!object.method("get_activeInHierarchy").invoke() || nameOf(health) === PLAYER) continue;
        const spot = onScreen(view, health, 1);
        const distance = Math.hypot(spot.x - x, spot.y - y);
        if (spot.depth > 0 && distance < bestDistance) [best, bestDistance] = [health, distance];
    }
    return best;
}

export function drawBox() {
    const view = camera();
    const feet = onScreen(view, selected, 0), head = onScreen(view, selected, 2);
    if (box === null) {
        box = unity.class("UnityEngine.GameObject").alloc();
        box.method(".ctor").overload("System.String").invoke(Il2Cpp.string("HSTSelection"));
        const paint = box.method("AddComponent").overload("System.Type")
            .invoke(ui.class("UnityEngine.UI.Image").type.object);
        box.method("get_transform").invoke().method("SetParent")
            .overload("UnityEngine.Transform", "System.Boolean").invoke(layer, false);
        const color = unity.class("UnityEngine.Color").alloc().unbox();
        for (const [channel, v] of [["r", 0.1], ["g", 0.5], ["b", 1], ["a", 0.4]]) color.field(channel).value = v;
        paint.method("set_color").invoke(color);
        paint.method("set_raycastTarget").invoke(false); // taps go through it

        const label = unity.class("UnityEngine.GameObject").alloc();
        label.method(".ctor").overload("System.String").invoke(Il2Cpp.string("Health"));
        healthText = label.method("AddComponent").overload("System.Type")
            .invoke(ui.class("UnityEngine.UI.Text").type.object);
        const rect = label.method("get_transform").invoke();
        rect.method("SetParent").overload("UnityEngine.Transform", "System.Boolean")
            .invoke(box.method("get_transform").invoke(), false);
        for (const [prop, x, y] of [["anchorMin", 0.5, 1], ["anchorMax", 0.5, 1],
            ["sizeDelta", 240, 36], ["anchoredPosition", 0, 22]]) {
            const v = rect.method("get_" + prop).invoke();
            v.field("x").value = x;
            v.field("y").value = y;
            rect.method("set_" + prop).invoke(v);
        }
        const sample = template.method("GetComponentInChildren").overload("System.Type", "System.Boolean")
            .invoke(textType, true);
        healthText.method("set_font").invoke(sample.method("get_font").invoke());
        healthText.method("set_fontSize").invoke(28);
        healthText.method("set_alignment").invoke(4); // middle centre
        healthText.method("set_raycastTarget").invoke(false);
        const white = unity.class("UnityEngine.Color").alloc().unbox();
        for (const channel of ["r", "g", "b", "a"]) white.field(channel).value = 1;
        healthText.method("set_color").invoke(white);
    }
    box.method("SetActive").invoke(feet.depth > 0);
    const value = Math.ceil(selected.field("currentHealth").value) + " / " +
        Math.ceil(selected.field("maxHealth").value) + " HP";
    if (value !== shown) healthText.method("set_text").invoke(Il2Cpp.string(shown = value));
    const transform = box.method("get_transform").invoke();
    const position = transform.method("get_position").invoke();
    position.field("x").value = (feet.x + head.x) / 2;
    position.field("y").value = (feet.y + head.y) / 2;
    transform.method("set_position").invoke(position);
    const scale = layer.method("GetComponent").overload("System.Type").invoke(
        Il2Cpp.domain.assembly("UnityEngine.UIModule").image.class("UnityEngine.Canvas").type.object)
        .method("get_scaleFactor").invoke();
    const height = Math.max(Math.abs(head.y - feet.y), 30) / scale;
    const size = transform.method("get_sizeDelta").invoke();
    size.field("x").value = height * 0.6;
    size.field("y").value = height;
    transform.method("set_sizeDelta").invoke(size);
}

// runs on every frame of the player
export function selectionTick() {
    try {
        if (picking !== null) {
            const input = Il2Cpp.domain.assembly("UnityEngine.InputLegacyModule").image.class("UnityEngine.Input");
            if (!input.method("GetMouseButtonDown").invoke(0)) return; // a touch counts as the mouse
            const finger = input.method("get_mousePosition").invoke();
            const health = entityAt(camera(), finger.field("x").value, finger.field("y").value);
            if (health === null) return; // missed, keep waiting
            const fn = picking;
            picking = null;
            selected = health;
            fn(entityFor(health));
        }
        if (selected !== null && layer !== null) drawBox();
    } catch (e) {
        console.log("select: " + e);
        clearSelection();
    }
}

export function startPicking(fn) { picking = fn; }
