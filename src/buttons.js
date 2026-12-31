// game.button
import { unity, ui, UObject, instantiate, textType, getComponents, destroy, show, gameObject, image } from "./unity.js";
import { queue } from "./events.js";
export const menuDrags = new Map(); // drag handle -> draggable button on the main menu

// mod buttons live on our own canvas, which survives scene changes
export const buttons = []; // { label, fn, place, view }
export const openSettings = new Set(); // settings screens that are showing
export let layer = null; // the canvas transform
export let template = null; // a hidden copy of the Shop button

export function makeLayer(shop) {
    const GameObject = unity.class("UnityEngine.GameObject");
    const root = GameObject.alloc();
    root.method(".ctor").overload("System.String").invoke(Il2Cpp.string("HSTButtons"));
    const add = klass => root.method("AddComponent").overload("System.Type").invoke(klass.type.object);
    const canvas = add(Il2Cpp.domain.assembly("UnityEngine.UIModule").image.class("UnityEngine.Canvas"));
    canvas.method("set_renderMode").invoke(0); // screen overlay
    canvas.method("set_sortingOrder").invoke(100);
    const scaler = add(ui.class("UnityEngine.UI.CanvasScaler"));
    scaler.method("set_uiScaleMode").invoke(1); // scale with the screen
    const size = scaler.method("get_referenceResolution").invoke();
    size.field("x").value = 1280;
    size.field("y").value = 720;
    scaler.method("set_referenceResolution").invoke(size);
    scaler.method("set_matchWidthOrHeight").invoke(0.5);
    add(ui.class("UnityEngine.UI.GraphicRaycaster")); // makes taps work
    UObject.method("DontDestroyOnLoad").invoke(root);
    layer = root.method("get_transform").invoke();

    template = instantiate.invoke(shop, layer);
    const label = template.method("GetComponentInChildren").overload("System.Type").invoke(textType);
    if (!label.isNull()) {
        for (const part of getComponents(label.method("get_transform").invoke())) {
            if (part.class.name === "LocalizedText") destroy.invoke(part);
        }
    }
    for (const part of getComponents(template)) {
        if (part.class.name === "CurrenyShopButton") destroy.invoke(part);
    }
    show(template.method("get_transform").invoke(), false);
}

// the copied label is sized for the big Shop button, so stretch and shrink it to fit
export function styleLabel(view, value) {
    const text = view.method("GetComponentInChildren").overload("System.Type", "System.Boolean")
        .invoke(textType, true); // true: also while the buttons are hidden
    if (text.isNull()) return console.log("button " + value + ": no label");
    const rect = text.method("get_transform").invoke();
    for (const part of getComponents(rect)) {
        if (part.class.name === "LocalizedText") destroy.invoke(part);
    }
    for (const [prop, x, y] of [["anchorMin", 0, 0], ["anchorMax", 1, 1], ["sizeDelta", -12, -6], ["anchoredPosition", 0, 0]]) { // a small margin
        const v = rect.method("get_" + prop).invoke();
        v.field("x").value = x;
        v.field("y").value = y;
        rect.method("set_" + prop).invoke(v);
    }
    show(rect, true);
    text.method("set_text").invoke(Il2Cpp.string(value));
    text.method("set_resizeTextMinSize").invoke(8);
    text.method("set_resizeTextMaxSize").invoke(30);
    text.method("set_resizeTextForBestFit").invoke(true);
    text.method("set_alignment").invoke(4); // middle centre
    // wrap and stay inside the button, so best fit shrinks long text instead of letting it spill
    text.method("set_horizontalOverflow").invoke(0);
    text.method("set_verticalOverflow").invoke(0);
}

// creates the missing buttons
export function renderButtons() {
    if (template === null) return; // the main menu has not opened yet
    const counts = { top: 0, float: 0, settings: 0, screen: 0 };
    for (const button of buttons) {
        const i = counts[button.place]++;
        const fresh = !button.view;
        if (fresh) {
            button.view = instantiate.invoke(template, layer);
            show(button.view.method("get_transform").invoke(), true);
            styleLabel(button.view, button.label);
            if (button.place === "float") {
                // a ScrollRect only so that the button gets drag events
                button.drag = button.view.method("get_gameObject").invoke().method("AddComponent")
                    .overload("System.Type").invoke(ui.class("UnityEngine.UI.ScrollRect").type.object)
                    .handle.toString();
            }
        }
        const transform = button.view.method("get_transform").invoke();
        if (button.place === "settings") show(transform, openSettings.size > 0);
        if (button.place === "float" && !fresh) continue; // stays where you dragged it
        const [anchor, position] = {
            // rows of 4 at the top middle, away from the joystick
            top: [[0.5, 1], [((i % 4) - 1.5) * 160, -10 - Math.floor(i / 4) * 62]],
            float: [[1, 0.5], [-90, 120 - i * 62]],
            settings: [[0, 0.5], [90, 180 - i * 62]],
            screen: [[0.5, 0.5], [button.x, button.y]],
        }[button.place];
        const values = {
            anchorMin: anchor, anchorMax: anchor, pivot: [0.5, 0.5],
            sizeDelta: [button.place === "screen" ? 360 : 150, 55], anchoredPosition: position,
        };
        if (button.place === "top") values.pivot = [0.5, 1];
        for (const [prop, [x, y]] of Object.entries(values)) {
            const v = transform.method("get_" + prop).invoke();
            v.field("x").value = x;
            v.field("y").value = y;
            transform.method("set_" + prop).invoke(v);
        }
    }
}

export function removeButton(button) {
    const i = buttons.indexOf(button);
    if (i < 0) return;
    buttons.splice(i, 1);
    if (button.view) destroy.invoke(gameObject(button.view.method("get_transform").invoke()));
    queue.push(renderButtons); // close the gap
}

export function initButtons() {
    ui.class("UnityEngine.UI.ScrollRect").method("OnDrag").implementation = function (eventData) {
        const key = this.handle.toString();
        const view = menuDrags.get(key) ?? buttons.find(b => b.drag === key)?.view;
        if (!view) return this.method("OnDrag").invoke(eventData); // a real scroll list
        const transform = view.method("get_transform").invoke();
        const finger = eventData.method("get_position").invoke();
        const position = transform.method("get_position").invoke();
        for (const axis of ["x", "y"]) position.field(axis).value = finger.field(axis).value;
        transform.method("set_position").invoke(position);
    };
    // settings buttons only show while Options or Pause is open
    for (const screen of ["OptionsView", "PauseView"]) {
        for (const [method, open] of [["OnShow", true], ["OnHide", false]]) {
            image.class("App.GUI.MVC.Views." + screen).method(method).implementation = function (flag) {
                this.method(method).invoke(flag);
                if (open) openSettings.add(screen); else openSettings.delete(screen);
                try { renderButtons(); } catch (e) { console.log("buttons: " + e); }
            };
        }
    }
}