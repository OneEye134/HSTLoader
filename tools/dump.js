import "frida-il2cpp-bridge";

Il2Cpp.perform(() => {
    const unity = Il2Cpp.domain.assembly("UnityEngine.CoreModule").image;
    const ui = Il2Cpp.domain.assembly("UnityEngine.UI").image;
    const componentType = unity.class("UnityEngine.Component").type.object;
    const click = ui.class("UnityEngine.UI.Button").method("OnPointerClick");

    function parts(t) {
        const list = t.method("GetComponents").overload("System.Type").invoke(componentType);
        const names = [];
        for (const part of list) names.push(part.class.name);
        return names;
    }

    function print(t, depth) {
        console.log("  ".repeat(depth) + t.method("get_name").invoke().content + " [" + parts(t).join(", ") + "]");
        const count = t.method("get_childCount").invoke();
        for (let i = 0; i < count; i++) print(t.method("GetChild").invoke(i), depth + 1);
    }

    click.implementation = function (eventData) {
        let t = this.method("get_transform").invoke();
        while (!t.isNull() && t.method("get_name").invoke().content !== "CurrencyStore") {
            t = t.method("get_parent").invoke();
        }
        if (!t.isNull()) print(t, 0);

        this.method("OnPointerClick").invoke(eventData);
    };

    console.log("ready");
});