// standalone Frida script: prints what the player object is made of, once
import "frida-il2cpp-bridge";

Il2Cpp.perform(() => {
    const image = Il2Cpp.domain.assembly("Assembly-CSharp").image;
    const unity = Il2Cpp.domain.assembly("UnityEngine.CoreModule").image;
    const componentType = unity.class("UnityEngine.Component").type.object;
    const sceneManager = unity.class("UnityEngine.SceneManagement.SceneManager");
    const nameOf = o => o.method("get_name").invoke().content;

    function print(transform, depth) {
        const parts = Array.from(transform.method("GetComponents").overload("System.Type").invoke(componentType))
            .map(part => part.isNull() ? "missing" : part.class.type.name)
            .filter(type => !type.endsWith("Transform"));
        // bones and other empty objects are left out
        if (parts.length) console.log("  ".repeat(depth) + nameOf(transform) + ": " + parts.join(", "));
        const count = transform.method("get_childCount").invoke();
        for (let i = 0; i < count; i++) print(transform.method("GetChild").invoke(i), depth + 1);
    }

    let done = false;
    image.class("App.Player.PlayerController").method("Update").implementation = function () {
        const scene = sceneManager.method("GetActiveScene").invoke().method("get_name").invoke().content;
        if (!done && scene !== "Menu" && nameOf(this) === "HurricaneHero") {
            done = true;
            try {
                print(this.method("get_transform").invoke(), 0);
                console.log("-- end of player --");
            } catch (e) {
                console.log("dummy: " + e);
            }
        }
        return this.method("Update").invoke();
    };
    console.log("enter the world");
});
