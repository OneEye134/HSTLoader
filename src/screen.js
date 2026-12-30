// game.screen
import { removeButton, layer, template, buttons, renderButtons } from "./buttons.js";
import { destroy, unity, ui, textType } from "./unity.js";
import { selected, clearSelection } from "./select.js";

export let panel = null; // the open screen: { object, buttons }

export function closeScreen() {
    if (panel === null) return;
    for (const button of panel.buttons) removeButton(button);
    destroy.invoke(panel.object);
    panel = null;
}

export function openScreen(title, options, body) {
    if (layer === null) return console.log("screen: open the main menu first");
    closeScreen(); // one at a time
    const GameObject = unity.class("UnityEngine.GameObject");
    const create = (label, parent, type) => {
        const object = GameObject.alloc();
        object.method(".ctor").overload("System.String").invoke(Il2Cpp.string(label));
        const part = object.method("AddComponent").overload("System.Type").invoke(ui.class(type).type.object);
        object.method("get_transform").invoke().method("SetParent")
            .overload("UnityEngine.Transform", "System.Boolean").invoke(parent, false);
        return [object, part];
    };
    const place = (object, width, height, y, x = 0) => {
        const transform = object.method("get_transform").invoke();
        for (const [prop, a, b] of [["sizeDelta", width, height], ["anchoredPosition", x, y]]) {
            const v = transform.method("get_" + prop).invoke();
            v.field("x").value = a;
            v.field("y").value = b;
            transform.method("set_" + prop).invoke(v);
        }
    };
    const paint = (graphic, shade, alpha) => {
        const color = unity.class("UnityEngine.Color").alloc().unbox();
        for (const channel of ["r", "g", "b"]) color.field(channel).value = shade;
        color.field("a").value = alpha;
        graphic.method("set_color").invoke(color);
    };

    const rows = options.length + 1; // and Close
    // room for the body text, guessing how many lines it wraps to
    const lines = body ? body.split("\n").reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 45)), 0) : 0;
    const bodyHeight = Math.min(450, lines * 34);
    const width = body ? 700 : 420;
    const height = 90 + rows * 65 + bodyHeight;
    const [object, background] = create("HSTScreen", layer, "UnityEngine.UI.Image");
    const side = selected === null ? 0 : 380; // beside the selection, not over it
    place(object, width, height, 0, side);
    paint(background, 0, 0.85);

    const [heading, text] = create("Title", object.method("get_transform").invoke(), "UnityEngine.UI.Text");
    place(heading, 400, 50, height / 2 - 40);
    const sample = template.method("GetComponentInChildren").overload("System.Type", "System.Boolean")
        .invoke(textType, true);
    text.method("set_font").invoke(sample.method("get_font").invoke());
    text.method("set_fontSize").invoke(32);
    text.method("set_alignment").invoke(4); // middle centre
    text.method("set_text").invoke(Il2Cpp.string(title));
    paint(text, 1, 1);

    if (body) {
        const [holder, content] = create("Body", object.method("get_transform").invoke(), "UnityEngine.UI.Text");
        place(holder, width - 40, bodyHeight, height / 2 - 70 - bodyHeight / 2);
        content.method("set_font").invoke(sample.method("get_font").invoke());
        content.method("set_fontSize").invoke(26);
        content.method("set_resizeTextMinSize").invoke(10);
        content.method("set_resizeTextMaxSize").invoke(26);
        content.method("set_resizeTextForBestFit").invoke(true);
        content.method("set_horizontalOverflow").invoke(0); // wrap
        content.method("set_text").invoke(Il2Cpp.string(body));
        paint(content, 1, 1);
    }

    const added = [...options, ["Close", () => {}]].map(([label, fn], i) => ({
        label,
        place: "screen",
        x: side,
        y: height / 2 - 105 - bodyHeight - i * 65,
        fn: () => { if (fn() !== true) { closeScreen(); clearSelection(); } },
    }));
    panel = { object, buttons: added };
    buttons.push(...added);
    renderButtons();
}
