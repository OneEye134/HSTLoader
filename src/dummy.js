// the dummy: a copy of the player that chases and fights you; hook.js spawns it
export function makeDummy(image, unity) {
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

    let fighter = null, attackZone = null, victim = null, punchUntil = 0, busy = false;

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

    const dummyHealth = dummy => dummy.method("GetComponent").overload("System.Type")
        .invoke(image.class("App.Util.Health").type.object).method("GetCurrentHealth").invoke();

    // NPCs call Run every frame while they fight, and start each attack with RunRandomMovement
    let downSince = 0;
    let dead = false;

    const fireOf = dummy => dummy.method("GetComponent").overload("System.Type")
        .invoke(image.class("App.Player.SkeletonEffect.HumanFireManager").type.object);

    let beingHit = false;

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

    const vec = v => ({ x: v.field("x").value, y: v.field("y").value, z: v.field("z").value });
    const positionOf = object => object.method("get_transform").invoke().method("get_position").invoke();

    // a fresh Vector3 holding these numbers
    function vector(dummy, x, y, z) {
        const v = positionOf(dummy);
        v.field("x").value = x;
        v.field("y").value = y;
        v.field("z").value = z;
        return v;
    }

    // corners of a walk over the game's NavMesh, without the starting point
    function findPath(from, to) {
        try {
            const ai = Il2Cpp.domain.assembly("UnityEngine.AIModule").image;
            const path = ai.class("UnityEngine.AI.NavMeshPath").alloc();
            path.method(".ctor").invoke();
            const found = ai.class("UnityEngine.AI.NavMesh").method("CalculatePath")
                .overload("UnityEngine.Vector3", "UnityEngine.Vector3", "System.Int32", "UnityEngine.AI.NavMeshPath")
                .invoke(from, to, -1, path);
            return found ? Array.from(path.method("get_corners").invoke(), vec).slice(1) : [];
        } catch (e) {
            console.log("path: " + e);
            return [];
        }
    }

    // keeps the body working (hits, dying, getting up); returns true while it cannot act
    function upkeep(dummy) {
        // while you are hitting it, leave the dummy alone so the hit animation can play
        const hit = dummy.method("GetComponent").overload("System.Type")
            .invoke(image.class("App.Player.FightSystem.HitHandler").type.object);
        if (Date.now() >= castUntil && (hit.method("Running").invoke() || hit.method("RunningKinematic").invoke())) {
            if (!beingHit) {
                beingHit = true;
                console.log("dummy is being hit");
                if (dummy.method("Running").invoke()) dummy.method("Stop").invoke();
            }
            punchUntil = 0;
            return true;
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
            return true;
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
            return true;
        }
        downSince = 0;
        if (ragdoll.method("get_StandingUp").invoke()) return true;
        // NPCs fall when lightning gets them, their AI does that part
        if (zapped) {
            console.log("dummy is electrified");
            ragdoll.method("set_Ragdolled").invoke(true);
            return true;
        }

        if (strikeAt !== 0 && Date.now() >= strikeAt) {
            strikeAt = 0;
            strike(dummy);
        }
        return Date.now() < castUntil; // stands still while casting
    }

    function removeFighter() {
        if (fighter === null) return;
        try {
            UObject.method("Destroy").overload("UnityEngine.Object")
                .invoke(fighter.method("get_gameObject").invoke());
        } catch (e) { console.log("dummy: " + e); }
        fighter = null;
    }

    // what a mod gets: the dummy's senses and controls, no decisions
    function actorFor(mine) {
        const alive = () => fighter === mine;
        const ready = () => alive() && !busy;
        return {
            alive,
            busy: () => busy,
            position: () => alive() ? vec(positionOf(mine)) : null,
            health: () => alive() ? dummyHealth(mine) : 0,
            path(to) {
                return alive() ? findPath(positionOf(mine), vector(mine, to.x, to.y, to.z)) : [];
            },
            // walks towards a point; move(null) stands still
            move(to, { jump = false, sprint = false } = {}) {
                if (!ready()) return;
                const here = vec(positionOf(mine));
                let x = to ? to.x - here.x : 0, z = to ? to.z - here.z : 0;
                const length = Math.hypot(x, z) || 1;
                // an attack that is still running holds it in place
                if (to && mine.method("Running").invoke()) mine.method("Stop").invoke();
                componentOf(mine, "App.Player.CharacterControl").method("Move")
                    .invoke(vector(mine, x / length, 0, z / length), sprint, false, jump, vector(mine, 0, 0, 0), -1);
            },
            face(to) {
                if (!ready()) return;
                const here = vec(positionOf(mine));
                const x = to.x - here.x, z = to.z - here.z, length = Math.hypot(x, z) || 1;
                mine.method("get_transform").invoke().method("set_forward")
                    .invoke(vector(mine, x / length, 0, z / length));
            },
            punch() {
                if (!ready()) return;
                punchUntil = Date.now() + 1000;
                mine.method("Run").invoke();
                mine.method("RunRandomMovement").invoke(false);
            },
            beam() {
                if (ready()) cast();
            },
            remove() {
                if (alive()) removeFighter();
            },
        };
    }

    return {
        spawn(player) {
            removeFighter(); // only one at a time
            victim = player;
            dead = beingHit = busy = false;
            downSince = strikeAt = castUntil = punchUntil = 0;
            spawnDummy(player);
            return actorFor(fighter);
        },
        // called on every frame of the player
        tick(player) {
            if (fighter === null) return;
            victim = player;
            // stop on the first error instead of printing it every time
            try {
                const mine = fighter;
                busy = upkeep(mine);
                // NPCs call Run every frame while they attack
                if (!busy && Date.now() < punchUntil) mine.method("Run").invoke();
            } catch (e) { console.log("dummy: " + e); fighter = null; }
        },
    };
}