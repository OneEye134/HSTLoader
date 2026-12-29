// standalone Frida script: a copy of the player that chases and fights you; type lightning() or fists()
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

    // the movement and fight scripts and the parts they hold on to
    const KEEP = ["CharacterControl", "PlayerAnimatorHandler", "EnergyScript", "MeleeWeaponController",
        "SwimController", "AdvancedFightController", "HitHandler", "RagdollHelper", "RigidbodyHelper",
        "AttackZone", "Health",
        "HumanFireManager", "MultiSkinnableMeshRenderClothesManager"];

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
        // "Enemy" is in your list of targets, so you can hit it
        dummy.method("set_tag").invoke(text("Enemy"));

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
        // these sensors are not needed
        for (const child of ["VehicleSensor", "ClimbableDetector"]) {
            const t = transform.method("Find").invoke(text(child));
            if (!t.isNull()) t.method("get_gameObject").invoke().method("SetActive").invoke(false);
        }
        const source = player.method("get_transform").invoke();
        const position = source.method("get_position").invoke();
        const forward = source.method("get_forward").invoke();
        for (const axis of ["x", "z"]) position.field(axis).value += forward.field(axis).value * 3;

        const fight = dummy.method("GetComponent").overload("System.Type")
            .invoke(image.class("App.Player.FightSystem.AdvancedFightController").type.object);
        // set before it switches on, so it sets itself up like an NPC and not like you
        fight.field("isPlayer").value = false;

        // the copy still has your list of targets, so give it yours: the player
        const zone = dummy.method("GetComponentInChildren").overload("System.Type", "System.Boolean")
            .invoke(image.class("App.Util.AttackZone").type.object, true);
        const tags = zone.field("targetTags").value;
        console.log("your tag: " + player.method("get_tag").invoke().content + ", copied targets: " +
            Array.from(tags, tag => tag.content).join(", "));
        zone.field("targetTags").value = Il2Cpp.array(Il2Cpp.corlib.class("System.String"),
            [player.method("get_tag").invoke()]);
        attackZone = zone;

        transform.method("SetParent").overload("UnityEngine.Transform").invoke(new Il2Cpp.Object(NULL));
        transform.method("set_position").invoke(position);
        destroyNow.invoke(holder);
        console.log("dummy spawned");

        // powers probably look for NPCs by physics layer, so take the layer of one
        const controls = unity.class("UnityEngine.Resources").method("FindObjectsOfTypeAll")
            .overload("System.Type").invoke(image.class("App.Player.CharacterControl").type.object);
        const npc = Array.from(controls).find(c => nameOf(c).includes("AICharacter"));
        if (npc) {
            const layer = npc.method("get_gameObject").invoke().method("get_layer").invoke();
            console.log("layer: yours " + player.method("get_gameObject").invoke().method("get_layer").invoke() +
                ", " + nameOf(npc) + " " + layer);
            dummy.method("set_layer").invoke(layer);
        } else {
            console.log("no NPC found, layer not changed");
        }

        const control = dummy.method("GetComponent").overload("System.Type")
            .invoke(image.class("App.Player.CharacterControl").type.object);
        for (const name of ["animatorHandler", "energy", "meleeWeaponController", "swimController"]) {
            console.log(name + (control.field(name).value.isNull() ? " missing" : " ok"));
        }
        fighter = fight;
    }

    let fighter = null;
    let attackZone = null;

    const dummyHealth = dummy => dummy.method("GetComponent").overload("System.Type")
        .invoke(image.class("App.Util.Health").type.object).method("GetCurrentHealth").invoke();
    let lastPunch = 0;
    let lastWalkLog = 0;

    // NPCs call Run every frame while they fight, and start each attack with RunRandomMovement
    let downSince = 0;
    let dead = false;

    const fireOf = dummy => dummy.method("GetComponent").overload("System.Type")
        .invoke(image.class("App.Player.SkeletonEffect.HumanFireManager").type.object);

    let beingHit = false;
    let victim = null; // you
    let mode = "fists";

    // type these in the Frida console
    globalThis.lightning = () => { mode = "lightning"; return "dummy attacks with lightning"; };
    globalThis.fists = () => { mode = "fists"; return "dummy attacks with fists"; };

    const componentOf = (object, className) => object.method("GetComponent").overload("System.Type")
        .invoke(image.class(className).type.object);

    let strikeAt = 0; // when the bolt of the current cast comes down
    let castUntil = 0;

    // your own beam ability, it holds the beam object
    function beamAbility() {
        const all = unity.class("UnityEngine.Resources").method("FindObjectsOfTypeAll")
            .overload("System.Type").invoke(image.class("App.Abilities.Beams.AbilityBeam").type.object);
        for (const ability of all) return ability;
        return null;
    }

    function cast() {
        if (beamAbility() === null) return console.log("use your beam once first");
        strikeAt = Date.now() + 300;
        castUntil = Date.now() + 1500;
    }

    // a copy of your beam object, from the dummy's chest towards yours
    function showBeam(dummy) {
        const source = beamAbility().field("controlledObject").value;
        if (source.isNull()) return console.log("no beam object");
        const from = dummy.method("get_transform").invoke().method("get_position").invoke();
        const to = victim.method("get_transform").invoke().method("get_position").invoke();
        from.field("y").value += 1.3;
        const aim = dummy.method("get_transform").invoke().method("get_position").invoke();
        for (const axis of ["x", "y", "z"]) aim.field(axis).value = to.field(axis).value - from.field(axis).value;
        aim.field("y").value += 1;
        const rotation = unity.class("UnityEngine.Quaternion").method("LookRotation")
            .overload("UnityEngine.Vector3").invoke(aim);
        const beam = UObject.method("Instantiate")
            .overload("UnityEngine.Object", "UnityEngine.Vector3", "UnityEngine.Quaternion")
            .invoke(source, from, rotation);
        beam.method("SetActive").invoke(true);
        UObject.method("Destroy").overload("UnityEngine.Object", "System.Single").invoke(beam, 1);
        // tells us what drives the beam, if it looks wrong
        console.log("beam: " + nameOf(source) + " [" + Array.from(beam.method("GetComponentsInChildren")
            .overload("System.Type", "System.Boolean").invoke(componentType, true), c => c.class.name).join(", ") + "]");
    }

    function strike(dummy) {
        // the damage still happens if the beam cannot be drawn
        try { showBeam(dummy); } catch (e) { console.log("beam: " + e); }
        // the game's own electricity and fire, the same parts that burn NPCs
        const burn = componentOf(victim, "App.Player.SkeletonEffect.HumanFireManager");
        const attacker = dummy.method("get_gameObject").invoke();
        burn.method("StartElectricity").invoke(attacker, 10);
        burn.method("StartFire").invoke(attacker, false);
    }

    function punch(dummy) {
        // while you are hitting it, leave the dummy alone so the hit animation can play
        const hit = dummy.method("GetComponent").overload("System.Type")
            .invoke(image.class("App.Player.FightSystem.HitHandler").type.object);
        if (Date.now() >= castUntil && (hit.method("Running").invoke() || hit.method("RunningKinematic").invoke())) {
            if (!beingHit) {
                beingHit = true;
                console.log("dummy is being hit");
                if (dummy.method("Running").invoke()) dummy.method("Stop").invoke();
            }
            lastPunch = Date.now(); // waits a moment before punching again
            return;
        }
        beingHit = false;

        const ragdoll = dummy.method("GetComponent").overload("System.Type")
            .invoke(image.class("App.Player.RagdollHelper").type.object);
        // a dead dummy falls and does nothing more
        if (dummyHealth(dummy) <= 0) {
            if (!dead) {
                dead = true;
                console.log("dummy died");
                ragdoll.method("set_Ragdolled").invoke(true);
                // gone before paramedics can revive it
                UObject.method("Destroy").overload("UnityEngine.Object", "System.Single")
                    .invoke(dummy.method("get_gameObject").invoke(), 3);
                fighter = null;
            }
            return;
        }
        const fire = fireOf(dummy);
        const zapped = fire.method("IsElectrified").invoke();

        // nothing else gets the dummy back up, and it must not move or punch while down
        if (ragdoll.method("get_Ragdolled").invoke()) {
            if (downSince === 0) downSince = Date.now();
            if (Date.now() - downSince >= 3000 && !zapped) {
                console.log("getting up");
                ragdoll.method("set_Ragdolled").invoke(false);
                downSince = Date.now(); // tries again if it is still down in 3 seconds
            }
            return;
        }
        downSince = 0;
        if (ragdoll.method("get_StandingUp").invoke()) return;
        // NPCs fall when lightning gets them, their AI does that part
        if (zapped) {
            console.log("dummy is electrified");
            ragdoll.method("set_Ragdolled").invoke(true);
            return;
        }

        if (strikeAt !== 0 && Date.now() >= strikeAt) {
            strikeAt = 0;
            strike(dummy);
        }
        if (Date.now() < castUntil) return; // stands still while casting

        const transform = dummy.method("get_transform").invoke();
        const position = transform.method("get_position").invoke();
        const there = victim.method("get_transform").invoke().method("get_position").invoke();
        const x = there.field("x").value - position.field("x").value;
        const z = there.field("z").value - position.field("z").value;
        const distance = Math.hypot(x, z) || 1;
        const reach = mode === "lightning" ? 8 : 1.5;
        const alive = !componentOf(victim, "App.Util.Health").method("Dead").invoke();

        // runs towards you until you are in reach (0 stands still, 0.5 walks, 1 runs)
        const speed = alive && distance > reach ? 1 : 0;
        // an attack that is still running holds it in place
        if (speed > 0 && dummy.method("Running").invoke()) dummy.method("Stop").invoke();
        if (Date.now() - lastWalkLog >= 1000) {
            lastWalkLog = Date.now();
            console.log("walk: " + mode + ", distance " + distance.toFixed(1) + ", speed " + speed +
                ", dummy at " + position.field("x").value.toFixed(1) + " " + position.field("z").value.toFixed(1));
        }
        const move = transform.method("get_position").invoke();
        move.field("x").value = x / distance * speed;
        move.field("y").value = 0;
        move.field("z").value = z / distance * speed;
        const unused = transform.method("get_position").invoke(); // camera direction
        for (const axis of ["x", "y", "z"]) unused.field(axis).value = 0;
        componentOf(dummy, "App.Player.CharacterControl")
            .method("Move").invoke(move, false, false, false, unused, -1);
        if (!alive || speed > 0) return;

        // turns to face you
        const facing = transform.method("get_position").invoke();
        facing.field("x").value = x / distance;
        facing.field("y").value = 0;
        facing.field("z").value = z / distance;
        transform.method("set_forward").invoke(facing);

        const since = Date.now() - lastPunch;
        if (mode === "lightning") {
            if (since >= 4000) {
                lastPunch = Date.now();
                cast();
            }
        } else if (since >= 2000) {
            lastPunch = Date.now();
            dummy.method("Run").invoke();
            dummy.method("RunRandomMovement").invoke(false);
        } else if (since < 1000) {
            dummy.method("Run").invoke();
        }
    }

    // says when an attack of the dummy lands its strike
    image.class("App.Player.FightSystem.AdvancedFightController").method("OnStrike").implementation = function (index) {
        if (nameOf(this) === "PlayerDummy") console.log("dummy strike");
        return this.method("OnStrike").invoke(index);
    };

    let frames = 0;
    image.class("App.Player.PlayerController").method("Update").implementation = function () {
        this.method("Update").invoke();
        const scene = sceneManager.method("GetActiveScene").invoke().method("get_name").invoke().content;
        // wait a bit so the player is fully loaded
        if (scene !== "Menu" && nameOf(this) === "HurricaneHero") victim = this;
        if (scene !== "Menu" && nameOf(this) === "HurricaneHero" && ++frames === 200) {
            try { spawnDummy(this); } catch (e) { console.log("dummy: " + e); }
        }
        if (fighter !== null) {
            // stop on the first error instead of printing it every time
            try { punch(fighter); } catch (e) { console.log("punch: " + e); fighter = null; }
        }
    };
    console.log("enter the world");
});
