// standalone Frida script: a copy of the player that walks back and forth
import "frida-il2cpp-bridge";

Il2Cpp.perform(() => {
    const image = Il2Cpp.domain.assembly("Assembly-CSharp").image;
    const unity = Il2Cpp.domain.assembly("UnityEngine.CoreModule").image;
    const UObject = unity.class("UnityEngine.Object");
    const GameObject = unity.class("UnityEngine.GameObject");
    const componentType = unity.class("UnityEngine.Component").type.object;
    const sceneManager = unity.class("UnityEngine.SceneManagement.SceneManager");
    const nameOf = o => o.method("get_name").invoke().content;
    const text = value => Il2Cpp.string(value);

    const isScript = klass => {
        for (let k = klass; k !== null; k = k.parent) {
            if (k.name === "MonoBehaviour") return true;
        }
        return false;
    };

    // the movement script and the parts it holds on to
    const KEEP = ["CharacterControl", "PlayerAnimatorHandler", "EnergyScript", "MeleeWeaponController",
        "SwimController"];

    function spawnDummy(player) {
        const instantiate = UObject.method("Instantiate").overload("UnityEngine.Object", "UnityEngine.Transform");
        const destroyNow = UObject.method("DestroyImmediate").overload("UnityEngine.Object");

        // a copy made inside a switched off object does not run any of its scripts
        const holder = GameObject.alloc();
        holder.method(".ctor").overload("System.String").invoke(text("DummyHolder"));
        holder.method("SetActive").invoke(false);
        const dummy = instantiate.invoke(player.method("get_gameObject").invoke(),
            holder.method("get_transform").invoke());
        dummy.method("set_name").invoke(text("PlayerDummy"));
        dummy.method("set_tag").invoke(text("Untagged"));

        // a few passes, because some scripts can only go after the ones that need them
        const unwanted = () => Array.from(dummy.method("GetComponentsInChildren")
            .overload("System.Type", "System.Boolean").invoke(componentType, true))
            .filter(c => !c.isNull() && !KEEP.includes(c.class.name) &&
                (isScript(c.class) || c.class.name === "NavMeshAgent"));
        for (let pass = 0; pass < 4; pass++) {
            for (const part of unwanted()) destroyNow.invoke(part);
        }
        console.log("scripts left: " + unwanted().map(c => c.class.name).join(", "));

        const transform = dummy.method("get_transform").invoke();
        // sensors and hit zones are not needed for a still copy
        for (const child of ["AttackZone", "VehicleSensor", "ClimbableDetector"]) {
            const t = transform.method("Find").invoke(text(child));
            if (!t.isNull()) t.method("get_gameObject").invoke().method("SetActive").invoke(false);
        }
        const source = player.method("get_transform").invoke();
        const position = source.method("get_position").invoke();
        const forward = source.method("get_forward").invoke();
        for (const axis of ["x", "z"]) position.field(axis).value += forward.field(axis).value * 3;

        transform.method("SetParent").overload("UnityEngine.Transform").invoke(new Il2Cpp.Object(NULL));
        transform.method("set_position").invoke(position);
        destroyNow.invoke(holder);
        console.log("dummy spawned");

        const control = dummy.method("GetComponent").overload("System.Type")
            .invoke(image.class("App.Player.CharacterControl").type.object);
        for (const name of ["animatorHandler", "energy", "meleeWeaponController", "swimController"]) {
            console.log(name + (control.field(name).value.isNull() ? " missing" : " ok"));
        }
        // walks between where it appeared and 7 units further on
        const near = transform.method("get_position").invoke();
        const far = transform.method("get_position").invoke();
        for (const axis of ["x", "z"]) far.field(axis).value += forward.field(axis).value * 7;
        walker = { control, transform, points: [far, near] };
    }

    let walker = null;

    function walk() {
        const [target] = walker.points;
        const move = walker.transform.method("get_position").invoke();
        const x = target.field("x").value - move.field("x").value;
        const z = target.field("z").value - move.field("z").value;
        const distance = Math.hypot(x, z);
        if (distance < 0.5) walker.points.reverse();
        // half length is a walk, full length is a run
        move.field("x").value = x / distance * 0.5;
        move.field("y").value = 0;
        move.field("z").value = z / distance * 0.5;
        const unused = walker.transform.method("get_position").invoke(); // camera direction
        for (const axis of ["x", "y", "z"]) unused.field(axis).value = 0;
        walker.control.method("Move").invoke(move, false, false, false, unused, -1);
    }

    let frames = 0;
    image.class("App.Player.PlayerController").method("Update").implementation = function () {
        this.method("Update").invoke();
        const scene = sceneManager.method("GetActiveScene").invoke().method("get_name").invoke().content;
        // wait a bit so the player is fully loaded
        if (scene !== "Menu" && nameOf(this) === "HurricaneHero" && ++frames === 200) {
            try { spawnDummy(this); } catch (e) { console.log("dummy: " + e); }
        }
        if (walker !== null) {
            // stop on the first error instead of printing it every frame
            try { walk(); } catch (e) { console.log("walk: " + e); walker = null; }
        }
    };
    console.log("enter the world");
});
