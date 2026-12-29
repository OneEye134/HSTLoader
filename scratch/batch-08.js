// standalone spawn test. In the Frida console: npc(0), list("sport"), car("police"), car("<id>")
import "frida-il2cpp-bridge";

Il2Cpp.perform(() => {
    const image = Il2Cpp.domain.assembly("Assembly-CSharp").image;
    const findAll = Il2Cpp.domain.assembly("UnityEngine.CoreModule").image
        .class("UnityEngine.Resources").method("FindObjectsOfTypeAll").overload("System.Type");
    const queue = []; // spawning has to run on Unity's thread

    // the live object of a manager class
    function find(className) {
        for (const o of findAll.invoke(image.class(className).type.object)) return o;
        throw new Error("no " + className + " (enter the world first)");
    }

    // a point 6 units in front of the player
    function inFront(player) {
        const transform = player.method("get_transform").invoke();
        const position = transform.method("get_position").invoke();
        const forward = transform.method("get_forward").invoke();
        for (const axis of ["x", "z"]) position.field(axis).value += forward.field(axis).value * 6;
        return position;
    }

    // type: 0 civilian, 1 police, 2 rescuer
    globalThis.npc = (type = 0) => queue.push(player => {
        const spawner = find("App.Spawn.HumanSpawner");
        const spawn = spawner.class.methods.find(m => m.name === "Spawn" &&
            m.parameters[0].type.name.endsWith("EnemyType"));
        const result = spawner.method("Spawn").overload(...spawn.parameters.map(p => p.type.name))
            .invoke(type, inFront(player), true, true, new Il2Cpp.Object(NULL));
        console.log("npc " + type + ": " + (result.isNull() ? "nothing spawned" : "spawned"));
    });

    // same order as the game's VehicleCategory enum
    const kinds = ["common", "sport", "police", "taxi", "ambulance", "firetruck", "garbage", "motorbike",
        "skateboard", "bicycle", "gyroboard", "tank", "tankAI", "mech", "mechAI", "airplane", "airplaneAI",
        "special", "helicopter"];

    // prints the ids and names in one category
    globalThis.list = (kind = "sport") => queue.push(() => {
        const items = find("App.Settings.VehicleSettings").method("get_Item")
            .overload("App.Settings.VehicleCategory").invoke(kinds.indexOf(kind));
        for (const item of items) {
            console.log(item.method("get_ID").invoke().content + "  " + item.method("get_Name").invoke().content);
        }
    });

    // car("police") for a random one of a kind, or car("an id from list")
    globalThis.car = (what = "sport") => queue.push(player => {
        const prefabs = find("App.Prefabs.PrefabsManager");
        const kind = kinds.indexOf(what);
        const prefab = kind >= 0
            ? prefabs.method("GetRandomVehicle").invoke(kind)
            : prefabs.method("GetVehicle").overload("System.String").invoke(Il2Cpp.string(what));
        if (prefab.isNull()) return console.log("no vehicle " + what);
        const result = find("App.Spawn.VehicleSpawner").method("SpawnVehicle").invoke(inFront(player), prefab);
        console.log("car: " + (result.isNull() ? "nothing spawned" : result.method("get_name").invoke().content));
    });

    image.class("App.Player.PlayerController").method("Update").implementation = function () {
        for (const job of queue.splice(0)) {
            try { job(this); } catch (e) { console.log("spawn: " + e); }
        }
        this.method("Update").invoke();
    };
    console.log('ready: npc(0)  list("sport")  car("police")  car("an id")');
});
