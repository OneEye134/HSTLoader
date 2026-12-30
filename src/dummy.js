// dummies: copies of the player that chase and fight you; mods spawn them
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

    let victim = null; // the player every dummy is fighting
    const fighters = new Set(); // one state object per dummy
    let npcLayer = null; // cached, looking it up scans every CharacterControl

    function spawnDummy(player) {
        const slot = fighters.size;
        const debug = slot === 0; // the full log for every soldier is just spam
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
        if (debug) console.log("scripts left: " + unwanted().map(c => c.class.name).join(", "));

        const transform = dummy.method("get_transform").invoke();
        // these sensors are not needed
        for (const child of ["VehicleSensor", "ClimbableDetector"]) {
            const t = transform.method("Find").invoke(text(child));
            if (!t.isNull()) t.method("get_gameObject").invoke().method("SetActive").invoke(false);
        }
        const source = player.method("get_transform").invoke();
        const position = source.method("get_position").invoke();
        const forward = source.method("get_forward").invoke();
        const right = source.method("get_right").invoke();
        // a formation in front of the player, so an army does not spawn in one pile
        const side = [0, -1, 1, -2, 2][slot % 5] * 2;
        const ahead = 3 + Math.floor(slot / 5) * 2;
        for (const axis of ["x", "z"]) {
            position.field(axis).value += forward.field(axis).value * ahead + right.field(axis).value * side;
        }

        const fight = dummy.method("GetComponent").overload("System.Type")
            .invoke(image.class("App.Player.FightSystem.AdvancedFightController").type.object);
        // set before it switches on, so it sets itself up like an NPC and not like you
        fight.field("isPlayer").value = false;

        // the copy still has your list of targets, so give it yours: the player
        const zone = dummy.method("GetComponentInChildren").overload("System.Type", "System.Boolean")
            .invoke(image.class("App.Util.AttackZone").type.object, true);
        const tags = zone.field("targetTags").value;
        if (debug) console.log("your tag: " + player.method("get_tag").invoke().content + ", copied targets: " +
            Array.from(tags, tag => tag.content).join(", "));
        zone.field("targetTags").value = Il2Cpp.array(Il2Cpp.corlib.class("System.String"),
            [player.method("get_tag").invoke()]);

        transform.method("SetParent").overload("UnityEngine.Transform").invoke(new Il2Cpp.Object(NULL));
        transform.method("set_position").invoke(position);
        destroyNow.invoke(holder);
        const health = dummy.method("GetComponent").overload("System.Type")
            .invoke(image.class("App.Util.Health").type.object);
        if (health.method("GetCurrentHealth").invoke() <= 0) {
            health.field("currentHealth").value = health.field("maxHealth").value;
            console.log("new dummy was already dead, refilled its health");
        }
        console.log("dummy spawned (" + (fighters.size + 1) + " alive)");

        // powers probably look for NPCs by physics layer, so take the layer of one
        if (npcLayer === null) {
            const controls = unity.class("UnityEngine.Resources").method("FindObjectsOfTypeAll")
                .overload("System.Type").invoke(image.class("App.Player.CharacterControl").type.object);
            const npc = Array.from(controls).find(c => nameOf(c).includes("AICharacter"));
            if (npc) npcLayer = npc.method("get_gameObject").invoke().method("get_layer").invoke();
        }
        if (npcLayer !== null) {
            if (debug) console.log("layer: yours " + player.method("get_gameObject").invoke().method("get_layer").invoke() +
                ", NPC " + npcLayer);
            dummy.method("set_layer").invoke(npcLayer);
        } else if (debug) {
            console.log("no NPC found, layer not changed");
        }

        const control = dummy.method("GetComponent").overload("System.Type")
            .invoke(image.class("App.Player.CharacterControl").type.object);
        if (debug) for (const name of ["animatorHandler", "energy", "meleeWeaponController", "swimController"]) {
            console.log(name + (control.field(name).value.isNull() ? " missing" : " ok"));
        }
        return {
            fighter: fight, attackZone: zone, owner: null,
            punchUntil: 0, busy: false, downSince: 0, dead: false,
            beingHit: false, strikeAt: 0, castUntil: 0,
        };
    }

    const dummyHealth = dummy => dummy.method("GetComponent").overload("System.Type")
        .invoke(image.class("App.Util.Health").type.object).method("GetCurrentHealth").invoke();

    // NPCs call Run every frame while they fight, and start each attack with RunRandomMovement

    const fireOf = dummy => dummy.method("GetComponent").overload("System.Type")
        .invoke(image.class("App.Player.SkeletonEffect.HumanFireManager").type.object);

    const componentOf = (object, className) => object.method("GetComponent").overload("System.Type")
        .invoke(image.class(className).type.object);


    // your own beam ability, it holds the beam object
    function beamAbility() {
        const all = unity.class("UnityEngine.Resources").method("FindObjectsOfTypeAll")
            .overload("System.Type").invoke(image.class("App.Abilities.Beams.AbilityBeam").type.object);
        for (const ability of all) return ability;
        return null;
    }

    function cast(state) {
        if (beamAbility() === null) return console.log("use your beam once first");
        state.strikeAt = Date.now() + 300; // when the bolt comes down
        state.castUntil = Date.now() + 1500;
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
    function upkeep(state) {
        const dummy = state.fighter;
        // while you are hitting it, leave the dummy alone so the hit animation can play
        const hit = dummy.method("GetComponent").overload("System.Type")
            .invoke(image.class("App.Player.FightSystem.HitHandler").type.object);
        if (dummyHealth(dummy) > 0 && Date.now() >= state.castUntil && (hit.method("Running").invoke() || hit.method("RunningKinematic").invoke())) {
            if (!state.beingHit) {
                state.beingHit = true;
                console.log("dummy is being hit");
                if (dummy.method("Running").invoke()) dummy.method("Stop").invoke();
            }
            state.punchUntil = 0;
            return true;
        }
        state.beingHit = false;

        const ragdoll = dummy.method("GetComponent").overload("System.Type")
            .invoke(image.class("App.Player.RagdollHelper").type.object);
        // a dead dummy falls and does nothing more
        if (dummyHealth(dummy) <= 0) {
            if (!state.dead) {
                state.dead = true;
                console.log("dummy died");
                ragdoll.method("set_Ragdolled").invoke(true);
                // gone before paramedics can revive it
                UObject.method("Destroy").overload("UnityEngine.Object", "System.Single")
                    .invoke(dummy.method("get_gameObject").invoke(), 3);
                fighters.delete(state); // the body stays as a ragdoll a few seconds
            }
            return true;
        }
        const fire = fireOf(dummy);
        const zapped = fire.method("IsElectrified").invoke();

        // nothing else gets the dummy back up, and it must not move or punch while down
        if (ragdoll.method("get_Ragdolled").invoke()) {
            if (state.downSince === 0) state.downSince = Date.now();
            if (Date.now() - state.downSince >= 3000 && !zapped) {
                console.log("getting up");
                ragdoll.method("set_Ragdolled").invoke(false);
                state.downSince = Date.now(); // tries again if it is still down in 3 seconds
            }
            return true;
        }
        state.downSince = 0;
        if (ragdoll.method("get_StandingUp").invoke()) return true;
        // NPCs fall when lightning gets them, their AI does that part
        if (zapped) {
            console.log("dummy is electrified");
            ragdoll.method("set_Ragdolled").invoke(true);
            return true;
        }

        if (state.strikeAt !== 0 && Date.now() >= state.strikeAt) {
            state.strikeAt = 0;
            strike(dummy);
        }
        return Date.now() < state.castUntil; // stands still while casting
    }

    function removeFighter(state) {
        if (!fighters.has(state)) return;
        fighters.delete(state);
        try {
            UObject.method("Destroy").overload("UnityEngine.Object")
                .invoke(state.fighter.method("get_gameObject").invoke());
        } catch (e) { console.log("dummy: " + e); }
    }

    // what a mod gets: the dummy's senses and controls, no decisions
    function actorFor(state) {
        const mine = state.fighter;
        const alive = () => fighters.has(state);
        const ready = () => alive() && !state.busy;
        return {
            alive,
            busy: () => state.busy,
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
                state.punchUntil = Date.now() + 1000;
                mine.method("Run").invoke();
                mine.method("RunRandomMovement").invoke(false);
            },
            beam() {
                if (ready()) cast(state);
            },
            remove() {
                if (alive()) removeFighter(state);
            },
        };
    }

    // Dummies die with their scene. A new player object means a new scene, so forget
    // them without touching them: calling into a destroyed object can crash the game.
    let home = null;
    function enter(player) {
        const key = player.handle.toString();
        if (key !== home) fighters.clear();
        home = key;
    }

    return {
        // replace: remove this owner's earlier dummies first, so the Dummy mod
        // still gets one at a time while an army mod can keep spawning more
        spawn(player, replace = true, owner = null) {
            enter(player);
            if (replace) {
                for (const state of Array.from(fighters)) {
                    if (state.owner === owner) removeFighter(state);
                }
            }
            victim = player;
            const state = spawnDummy(player);
            state.owner = owner;
            fighters.add(state);
            return actorFor(state);
        },
        // called on every frame of the player
        tick(player) {
            enter(player);
            if (!fighters.size) return;
            victim = player;
            for (const state of Array.from(fighters)) {
                // stop on the first error instead of printing it every time,
                // and one broken dummy should not freeze the rest of the army
                try {
                    state.busy = upkeep(state);
                    // NPCs call Run every frame while they attack
                    if (!state.busy && Date.now() < state.punchUntil) state.fighter.method("Run").invoke();
                } catch (e) { console.log("dummy: " + e); fighters.delete(state); }
            }
        },
    };
}