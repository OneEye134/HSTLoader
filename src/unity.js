// what everything else uses to talk to the game
export const VERSION = "1.3.0";
export let image;
export let unity;
export let ui;
export let UObject;
export let instantiate;
export let destroy;
export let textType;
export let componentType;
export let rectType;
export let findAll;

export const PLAYER = "HurricaneHero";

export const none = () => new Il2Cpp.Object(NULL);
export const nameOf = o => o.isNull() ? "" : o.method("get_name").invoke().content;
export const isPlayer = o => nameOf(o) === PLAYER;

// the live object of a manager class
export function manager(className) {
    for (const o of findAll.invoke(image.class(className).type.object)) return o;
    throw new Error("no " + className);
}

export const name = o => o.method("get_name").invoke().content;
export const find = (t, path) => t.method("Find").invoke(Il2Cpp.string(path));
export const gameObject = t => t.method("get_gameObject").invoke();
export const show = (t, on) => gameObject(t).method("SetActive").invoke(on);
export const getComponents = t => t.method("GetComponents").overload("System.Type").invoke(componentType);
export const setText = (o, value) => o.method("GetComponentInChildren").overload("System.Type").invoke(textType)
    .method("set_text").invoke(Il2Cpp.string(value));

export function children(t) {
    const list = [];
    const count = t.method("get_childCount").invoke();
    for (let i = 0; i < count; i++) list.push(t.method("GetChild").invoke(i));
    return list;
}

export function initUnity() {
    image = Il2Cpp.domain.assembly("Assembly-CSharp").image;
    unity = Il2Cpp.domain.assembly("UnityEngine.CoreModule").image;
    ui = Il2Cpp.domain.assembly("UnityEngine.UI").image;
    UObject = unity.class("UnityEngine.Object");
    instantiate = UObject.method("Instantiate").overload("UnityEngine.Object", "UnityEngine.Transform");
    destroy = UObject.method("Destroy").overload("UnityEngine.Object");
    textType = ui.class("UnityEngine.UI.Text").type.object;
    componentType = unity.class("UnityEngine.Component").type.object;
    rectType = unity.class("UnityEngine.RectTransform").type.object;
    findAll = unity.class("UnityEngine.Resources").method("FindObjectsOfTypeAll").overload("System.Type");
}
