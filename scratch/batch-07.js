// standalone spawn test. In the Frida console type: npc(0), npc(1), npc(2) or car()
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

    globalThis.car = () => queue.push(player => {
        const spawner = find("App.Spawn.VehicleSpawner");
        const prefab = spawner.method("GetRandomSportCarPrefab").invoke();
        const result = spawner.method("SpawnVehicle").invoke(inFront(player), prefab);
        console.log("car: " + (result.isNull() ? "nothing spawned" : result.method("get_name").invoke().content));
    });

    image.class("App.Player.PlayerController").method("Update").implementation = function () {
        for (const job of queue.splice(0)) {
            try { job(this); } catch (e) { console.log("spawn: " + e); }
        }
        this.method("Update").invoke();
    };
    console.log("ready: npc(0) npc(1) npc(2) car()");
});
