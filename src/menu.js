// the MODS menu and the main menu buttons
import { gameObject, getComponents, unity, instantiate, find, show, destroy, setText, findAll, rectType, name, children, VERSION, ui, image, textType } from "./unity.js";
import { toggleMod, scanMods, status } from "./mods.js";
import { layer, renderButtons, template, styleLabel, menuDrags, buttons, makeLayer } from "./buttons.js";
import { openScreen } from "./screen.js";
import { filterClick } from "./gui.js";
export let click;
export let onRefresh;

export const done = new Set();
export const modsButtons = new Set();
export const changelogButtons = new Set();
export const closeButtons = new Map(); // close button -> our panel
export let undo = []; // puts the Shop screen back how it was
export const cards = new Map(); // mod card button -> tap action, so taps never reach the shop purchase
let relabel = []; // one toggle can change other cards too

// switch on everything above our panel
export function reveal(t) {
    while (!t.isNull()) {
        const go = gameObject(t);
        if (!go.method("get_activeSelf").invoke()) {
            go.method("SetActive").invoke(true);
            undo.push(() => go.method("SetActive").invoke(false));
        }
        for (const part of getComponents(t)) {
            if (part.class.name === "Canvas" && !part.method("get_enabled").invoke()) {
                part.method("set_enabled").invoke(true);
                undo.push(() => part.method("set_enabled").invoke(false));
            }
        }
        t = t.method("get_parent").invoke();
    }
}

// returns a sprite made from a png/jpg file, or null to leave the icon hidden
export function loadSprite(path) {
    try {
        const file = Il2Cpp.corlib.class("System.IO.File");
        // the icon is optional, and reading a missing file aborts
        if (!file.method("Exists").invoke(Il2Cpp.string(path))) return null;
        const bytes = file.method("ReadAllBytes").invoke(Il2Cpp.string(path));
        const texture = unity.class("UnityEngine.Texture2D").alloc();
        texture.method(".ctor").overload("System.Int32", "System.Int32").invoke(2, 2);
        Il2Cpp.domain.assembly("UnityEngine.ImageConversionModule").image
            .class("UnityEngine.ImageConversion").method("LoadImage")
            .overload("UnityEngine.Texture2D", "System.Byte[]").invoke(texture, bytes);

        const rect = unity.class("UnityEngine.Rect").alloc().unbox();
        rect.field("m_XMin").value = 0;
        rect.field("m_YMin").value = 0;
        rect.field("m_Width").value = texture.method("get_width").invoke();
        rect.field("m_Height").value = texture.method("get_height").invoke();
        const pivot = unity.class("UnityEngine.Vector2").alloc().unbox();
        pivot.field("x").value = pivot.field("y").value = 0.5;

        return unity.class("UnityEngine.Sprite").method("Create")
            .overload("UnityEngine.Texture2D", "UnityEngine.Rect", "UnityEngine.Vector2")
            .invoke(texture, rect, pivot);
    } catch (e) {
        console.log("icon " + path + ": " + e);
        return null;
    }
}

// a copy of the shop's 2500 dollar tile, filled with the mod's details
export function addCard(store, content, mod) {
    const frame = instantiate.invoke(find(store, "Scroll View/Viewport/Content/Frame_4"), content);
    show(frame, true);
    const card = find(frame, "2500 Dolars");
    const title = find(card, "Textfield (2)/popis");
    const info = find(card, "2500 price");
    for (const part of getComponents(title)) {
        if (part.class.name === "ConcatenationText") destroy.invoke(part);
    }
    const label = () => {
        const { tag, why } = mod.folder ? status(mod) : {};
        setText(title, mod.name + (tag ? " [" + tag + "]" : "") + (mod.maker ? "\nby " + mod.maker : ""));
        setText(info, why || mod.description || "");
    };
    relabel.push(label);
    label();
    for (const part of getComponents(card)) {
        if (part.class.name === "IAPButton") destroy.invoke(part);
        if (part.class.name === "Button") cards.set(part.handle.toString(), () => {
            if (!mod.folder) return;
            toggleMod(mod);
            for (const update of relabel) update();
        });
    }
    // shrink long text to fit instead of spilling out
    for (const t of [title, info]) {
        for (const part of getComponents(t)) {
            if (part.class.name !== "Text") continue;
            part.method("set_resizeTextMinSize").invoke(8);
            part.method("set_resizeTextMaxSize").invoke(part.method("get_fontSize").invoke());
            part.method("set_resizeTextForBestFit").invoke(true);
            part.method("set_horizontalOverflow").invoke(0); // wrap
            part.method("set_verticalOverflow").invoke(0); // truncate
        }
    }

    const icon = find(card, "Image (2)");
    const sprite = mod.icon ? loadSprite(mod.icon) : null;
    if (sprite === null) return show(icon, false);
    for (const part of getComponents(icon)) {
        if (part.class.name !== "Image") continue;
        part.method("set_sprite").invoke(sprite);
        part.method("set_preserveAspect").invoke(true);
    }
}

export function openMenu() {
    let store = null;
    for (const t of findAll.invoke(rectType)) {
        if (name(t) === "CurrencyStore") { store = t; break; }
    }
    if (store === null) return console.log("CurrencyStore not found");

    const parent = store.method("get_parent").invoke();
    const panel = instantiate.invoke(store, parent);
    reveal(parent);
    if (layer !== null) {
        show(layer, false); // mod buttons would cover the panel
        undo.push(() => { show(layer, true); renderButtons(); });
    }

    if (gameObject(store).method("get_activeSelf").invoke()) {
        show(store, false);
        undo.push(() => show(store, true)); // bring the shop back on close
    }
    show(panel, true);
    show(find(panel, "Purchase Status"), false);

    // empty the item list
    const content = find(panel, "Scroll View/Viewport/Content");
    for (const item of children(content)) {
        show(item, false); // Destroy waits for the frame to end, hide it from the width below
        destroy.invoke(gameObject(item));
    }

    // one card per mod
    const mods = scanMods();
    relabel = [];
    for (const mod of mods) addCard(store, content, mod);

    // as wide as the cards so it can scroll, never narrower than the screen so few cards stay centred
    let width = 0;
    for (const part of getComponents(content)) {
        if (part.class.name === "HorizontalLayoutGroup") {
            part.method("set_childAlignment").invoke(4); // middle centre
            part.method("get_padding").invoke().method("set_top").invoke(120); // raise to move cards lower
            part.method("CalculateLayoutInputHorizontal").invoke();
            // the layout's own number can come out too small, so also count the cards
            const widthOf = t => t.method("get_rect").invoke().field("m_Width").value;
            const frame = find(store, "Scroll View/Viewport/Content/Frame_4");
            const cardWidth = Math.max(widthOf(frame), widthOf(find(frame, "2500 Dolars")));
            const padding = part.method("get_padding").invoke();
            const counted = mods.length * (cardWidth + part.method("get_spacing").invoke()) +
                padding.method("get_left").invoke() + padding.method("get_right").invoke();
            width = Math.max(counted, part.method("get_preferredWidth").invoke());
            console.log("mods: " + mods.length + " cards of " + cardWidth);
        }
    }
    const viewport = content.method("get_parent").invoke().method("get_rect").invoke();
    width = Math.max(width, viewport.method("get_width").invoke());
    console.log("mods row " + width + ", screen " + viewport.method("get_width").invoke());
    const layout = {
        anchorMin: [0, 0], anchorMax: [0, 1], pivot: [0, 0.5],
        sizeDelta: [width, 0], anchoredPosition: [0, 0],
    };
    for (const [prop, [x, y]] of Object.entries(layout)) {
        const v = content.method("get_" + prop).invoke();
        v.field("x").value = x;
        v.field("y").value = y;
        content.method("set_" + prop).invoke(v);
    }

    // keep only the title, footer text and close button
    const bar = find(panel, "Scroll View/RamecekPozadi (7)");
    const header = bar.isNull() ? find(panel, "RamecekPozadi (7)") : bar;
    for (const child of children(header)) {
        const childName = name(child);
        if (childName === "popis (1)") {
            for (const part of getComponents(child)) {
                if (part.class.name === "LocalizedText") destroy.invoke(part);
            }
            setText(child, "MODS");
        } else if (childName === "ButtonClose") {
            for (const part of getComponents(child)) {
                if (part.class.name === "Button") closeButtons.set(part.handle.toString(), panel);
            }
        } else if (childName === "Money" && Array.from(getComponents(child)).some(p => p.class.name === "ContentSizeFitter")) {
            show(child, true);
            for (const part of getComponents(child)) {
                if (part.class.name === "ShopMoneyText") destroy.invoke(part);
                if (part.class.name === "Text") {
                    part.method("set_text").invoke(Il2Cpp.string("HSTLoader v" + VERSION + " - Chidee1Eye"));
                }
            }
            for (const icon of children(child)) show(icon, false); // hide the money icon
            for (const prop of ["anchorMin", "anchorMax", "pivot", "anchoredPosition"]) {
                const v = child.method("get_" + prop).invoke();
                v.field("x").value = prop === "anchoredPosition" ? 0 : 0.5;
                child.method("set_" + prop).invoke(v);
            }
        } else {
            show(child, false);
        }
    }
}

// a child of the main menu, so it only shows there
export function addChangelogButton(menu) {
    const view = instantiate.invoke(template, menu);
    const transform = view.method("get_transform").invoke();
    show(transform, true);
    styleLabel(view, "Changelog");
    const drag = gameObject(transform).method("AddComponent").overload("System.Type")
        .invoke(ui.class("UnityEngine.UI.ScrollRect").type.object);
    menuDrags.set(drag.handle.toString(), view);
    changelogButtons.add(view.handle.toString());
    for (const [prop, x, y] of [["anchorMin", 1, 1], ["anchorMax", 1, 1], ["pivot", 1, 1],
        ["sizeDelta", 150, 55], ["anchoredPosition", -20, -20]]) {
        const v = transform.method("get_" + prop).invoke();
        v.field("x").value = x;
        v.field("y").value = y;
        transform.method("set_" + prop).invoke(v);
    }
}

export function initMenu() {
    click = ui.class("UnityEngine.UI.Button").method("OnPointerClick");
    onRefresh = image.class("App.GUI.MVC.Views.MainMenuView").method("OnRefresh");
    click.implementation = function (eventData) {
        const key = this.handle.toString();
        // mod buttons first: a destroyed button's address can be reused, and still be in the sets below
        const button = buttons.find(b => b.view && b.view.handle.toString() === key);
        if (button) {
            if (eventData.method("get_dragging").invoke()) return; // it was moved, not tapped
            try { button.fn(); } catch (e) { console.log(button.label + ": " + e); }
            return;
        }

        if (modsButtons.has(key)) return openMenu();
        if (cards.has(key)) return cards.get(key)(); // turn the mod on or off
        if (changelogButtons.has(key)) {
            if (!eventData.method("get_dragging").invoke()) openScreen("Changelog", [], HST.changelog);
            return;
        }

        const panel = closeButtons.get(key);
        if (panel !== undefined) {
            closeButtons.delete(key);
            destroy.invoke(gameObject(panel));
            for (const restore of undo) restore();
            undo = [];
            cards.clear();
            return;
        }
        if (!filterClick(this)) return;
        this.method("OnPointerClick").invoke(eventData);
    };
    onRefresh.implementation = function (force) {
        this.method("OnRefresh").invoke(force); // run the original first
        this.field("textTitle").value.method("set_text").invoke(Il2Cpp.string("Huricane Superhero Typhoon by HGames-ArtWorks, HSTLoader v" + VERSION));

        try {
            if (template === null) makeLayer(this.field("buttonShop").value);
            renderButtons();
        } catch (e) {
            console.log("buttons: " + e);
        }

        const view = this.handle.toString();
        if (done.has(view)) return; // only copy once per menu
        done.add(view);

        try { addChangelogButton(this.method("get_transform").invoke()); }
        catch (e) { console.log("changelog: " + e); }

        const shop = this.field("buttonShop").value;
        const parent = shop.method("get_transform").invoke().method("get_parent").invoke();
        const copy = instantiate.invoke(shop, parent);
        modsButtons.add(copy.handle.toString());

        const label = copy.method("GetComponentInChildren").overload("System.Type").invoke(textType);
        if (!label.isNull()) {
            for (const part of getComponents(label.method("get_transform").invoke())) {
                if (part.class.name === "LocalizedText") destroy.invoke(part);
            }
            label.method("set_text").invoke(Il2Cpp.string("MODS"));
        }

        for (const part of getComponents(copy)) {
            if (part.class.name === "CurrenyShopButton") destroy.invoke(part);
        }
    };
}
