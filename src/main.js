import { makeDummy } from "./dummy.js";

Il2Cpp.perform(() => {
    const image = Il2Cpp.domain.assembly("Assembly-CSharp").image;
    const unity = Il2Cpp.domain.assembly("UnityEngine.CoreModule").image;
    const ui = Il2Cpp.domain.assembly("UnityEngine.UI").image;
    const UObject = unity.class("UnityEngine.Object");
    const instantiate = UObject.method("Instantiate").overload("UnityEngine.Object", "UnityEngine.Transform");
    const destroy = UObject.method("Destroy").overload("UnityEngine.Object");
    const textType = ui.class("UnityEngine.UI.Text").type.object;
    const componentType = unity.class("UnityEngine.Component").type.object;
    const rectType = unity.class("UnityEngine.RectTransform").type.object;
    const findAll = unity.class("UnityEngine.Resources").method("FindObjectsOfTypeAll").overload("System.Type");
    const click = ui.class("UnityEngine.UI.Button").method("OnPointerClick");
    const onRefresh = image.class("App.GUI.MVC.Views.MainMenuView").method("OnRefresh");

    const done = new Set();
    const modsButtons = new Set();
    const changelogButtons = new Set();
    const menuDrags = new Map(); // drag handle -> draggable button on the main menu
    const closeButtons = new Map(); // close button -> our panel
    let undo = []; // puts the Shop screen back how it was
    const cards = new Map(); // mod card button -> tap action, so taps never reach the shop purchase

    const MODS = "/sdcard/HSTLoader/mods";
    const libc = (fn, ret, args) => new NativeFunction(Module.getGlobalExportByName(fn), ret, args);
    const mkdir = libc("mkdir", "int", ["pointer", "int"]);
    const opendir = libc("opendir", "pointer", ["pointer"]);
    const readdir = libc("readdir", "pointer", ["pointer"]);
    const closedir = libc("closedir", "int", ["pointer"]);
    const system = libc("system", "int", ["pointer"]);
    const sh = command => system(Memory.allocUtf8String(command));

    // unzips <file>.hstmod into <file>/ and returns the card label
    function loadMod(file) {
        // the name goes into a shell command, so only allow safe characters
        if (!/^[\w +.-]+\.hstmod$/.test(file) || file.startsWith(".")) return { name: file + " (bad name)" };
        const folder = MODS + "/" + file.slice(0, -".hstmod".length);
        try {
            const status = sh(`unzip -o -q '${MODS}/${file}' -d '${folder}'`);
            if (status !== 0) throw new Error("unzip failed, status " + status);
            const manifest = JSON.parse(File.readAllText(folder + "/manifest.json"));
            return {
                file,
                folder,
                name: (manifest.name || file) + (manifest.version ? " " + manifest.version : ""),
                maker: manifest.maker,
                description: manifest.description,
                icon: folder + "/" + (manifest.icon || "icon.png"),
            };
        } catch (e) {
            console.log(file + ": " + e);
            return { name: file + " (error)" };
        }
    }

    function listMods() {
        for (const path of ["/sdcard/HSTLoader", MODS]) mkdir(Memory.allocUtf8String(path), 0o775);
        const dir = opendir(Memory.allocUtf8String(MODS));
        if (dir.isNull()) {
            return [{ name: "No folder access" }];
        }
        const files = [];
        let entry;
        while (!(entry = readdir(dir)).isNull()) {
            const file = entry.add(19).readUtf8String(); // d_name
            if (file.endsWith(".hstmod")) files.push(file);
        }
        closedir(dir);
        return files.length ? files.sort().map(loadMod) : [{ name: "No mods" }];
    }

    const PLAYER = "HurricaneHero";
    const hooked = new Set(); // "Class.method" already taken
    const eventHooks = new Set(); // the ones taken by game.on
    const listeners = {}; // event -> Set of functions
    const queue = []; // game.call jobs, run on Unity's thread
    let player = null; // the player's PlayerController, refreshed every frame
    let inWorld = false;
    let jumpQueued = false;
    const dummy = makeDummy(image, unity);

    const none = () => new Il2Cpp.Object(NULL);
    const nameOf = o => o.isNull() ? "" : o.method("get_name").invoke().content;
    const isPlayer = o => nameOf(o) === PLAYER;

    // runs the listeners, returns false if one of them called block()
    function emit(event, data = {}) {
        let blocked = false;
        data.block = () => { blocked = true; };
        for (const fn of listeners[event] ?? []) {
            try { fn(data); } catch (e) {
                console.log(event + ": " + e);
                if (event === "tick") listeners[event].delete(fn); // or it prints every frame
            }
        }
        return !blocked;
    }

    function eventHook(className, method, body) {
        const key = className + "." + method;
        if (eventHooks.has(key)) return;
        if (hooked.has(key)) throw new Error(key + " is taken by a game.hook");
        image.class(className).method(method).implementation = function (...args) {
            const original = () => this.method(method, args.length).invoke(...args);
            return body(this, args, original);
        };
        hooked.add(key);
        eventHooks.add(key);
    }

    // start/stop events: only when Running() would really change
    function toggleHook(className, method, event, from) {
        let last = 0, allowed = true;
        eventHook(className, method, (self, args, original) => {
            if (!isPlayer(self) || self.method("Running").invoke() !== from) return original();
            // getting on a vehicle calls Run twice, so ask the listeners only once
            if (event !== "vehicleOn" || Date.now() - last > 500) allowed = emit(event);
            last = Date.now();
            if (allowed) return original();
        });
    }

    const dying = new Set(); // NPCs inside ApplyDamage, so a death is reported once

    const hearsNpcs = () => listeners.npcHurt?.size || listeners.npcDie?.size;

    // runs the game's method and reports the NPC if that killed it
    function watchDeath(health, data, original) {
        const key = health.handle.toString();
        if (dying.has(key)) return original();
        dying.add(key);
        let result;
        try { result = original(); } finally { dying.delete(key); }
        if (health.method("Dead").invoke()) emit("npcDie", data);
        return result;
    }

    function npcData(health, attacker, amount) {
        // beams name no attacker, so use whose beam is touching
        const by = !attacker.isNull() ? nameOf(attacker) : playerBeam ? PLAYER : "";
        return { entity: entityFor(health), amount, attacker: by, byPlayer: by === PLAYER };
    }

    let playerBeam = false; // true while your beam is dealing damage

    function hookHealth() {
        for (const beam of ["LaserBeam", "LifeDrainBeam"]) {
            eventHook(beam, "OnTriggerStay", (self, args, original) => {
                const owner = self.field("<Owner>k__BackingField").value;
                playerBeam = !owner.isNull() && owner.class.name === "PlayerAgent";
                try { return original(); } finally { playerBeam = false; }
            });
        }
        eventHook("App.Util.Health", "ApplyDamage", (self, args, original) => {
            if (!isPlayer(self)) {
                if (!hearsNpcs() || !isPerson(self) || self.method("Dead").invoke()) return original();
                const hit = npcData(self, args[2], args[0]);
                if (!emit("npcHurt", hit)) return;
                args[0] = hit.amount;
                return watchDeath(self, hit, original);
            }
            if (self.method("Dead").invoke()) return original();
            const data = { amount: args[0], attacker: nameOf(args[2]) };
            if (!emit("hurt", data)) return;
            args[0] = data.amount;
            // shortcut: guesses death before armor is applied, so blocking "die" can stop a hit early
            if (data.amount >= self.field("currentHealth").value &&
                !emit("die", { amount: data.amount, attacker: data.attacker })) return;
            return original();
        });
        eventHook("App.Util.Health", "Kill", (self, args, original) => {
            if (!isPlayer(self)) {
                if (!hearsNpcs() || !isPerson(self) || self.method("Dead").invoke()) return original();
                return watchDeath(self, npcData(self, args[1], 0), original);
            }
            if (self.method("Dead").invoke()) return original();
            if (emit("die", { attacker: nameOf(args[1]) })) return original();
        });
    }

    function hookJump() {
        let held = false, allowed = true;
        eventHook("App.Player.CharacterControl", "Move", (self, args, original) => {
            if (!isPlayer(self)) return original();
            if (jumpQueued) { args[3] = true; jumpQueued = false; }
            if (args[3] && !held) allowed = emit("jump");
            held = args[3];
            if (!allowed) args[3] = false;
            return original();
        });
    }

    let swimming = false;
    function hookSwim() {
        const swim = "App.Player.SwimController";
        eventHook(swim, "OnStartSwim", (self, args, original) => {
            if (isPlayer(self) && !swimming) {
                if (!emit("swimStart")) return;
                swimming = true;
            }
            return original();
        });
        // the game calls this all the time on land
        eventHook(swim, "OnEndSwim", (self, args, original) => {
            if (isPlayer(self) && swimming) {
                if (!emit("swimEnd")) return;
                swimming = false;
            }
            return original();
        });
    }

    const FLY = "App.Player.FlyController", CLIMB = "App.Player.ClimbController";
    const VEHICLE = "App.Player.AbstractVehicleDriver";
    const FIGHT = "App.Player.FightSystem.AdvancedFightController", SHOT = "App.Player.ShotController";
    const TORNADO = "App.Abilities.Tornado.Tornado";

    // an event that is just one method on the player
    const simple = (className, method, event) => () => eventHook(className, method, (self, args, original) => {
        if (!isPlayer(self) || emit(event)) return original();
    });

    function hookEnd() {
        hookTick(); // the tick is what notices the start
        eventHook("App.Player.PlayerController", "OnDestroy", (self, args, original) => {
            if (isPlayer(self) && inWorld) {
                inWorld = false;
                player = null;
                emit("end");
            }
            return original();
        });
    }

    const events = {
        start: () => hookEnd(), // needs the end too, so it can fire again
        end: hookEnd,
        tick: () => hookTick(),
        hurt: hookHealth,
        die: hookHealth,
        npcHurt: hookHealth,
        npcDie: hookHealth, // cannot be blocked
        jump: hookJump,
        swimStart: hookSwim,
        swimEnd: hookSwim,
        flyStart: () => toggleHook(FLY, "Run", "flyStart", false),
        flyStop: () => toggleHook(FLY, "Stop", "flyStop", true),
        climbStart: () => toggleHook(CLIMB, "Run", "climbStart", false),
        climbStop: () => toggleHook(CLIMB, "Stop", "climbStop", true),
        vehicleOn: () => toggleHook(VEHICLE, "Run", "vehicleOn", false),
        vehicleOff: () => toggleHook(VEHICLE, "Stop", "vehicleOff", true),
        punch: simple(FIGHT, "OnStrike", "punch"),
        shot: simple(SHOT, "OnShot", "shot"),
        tornado: () => eventHook(TORNADO, "Activate", (self, args, original) => {
            if (emit("tornado")) return original(); // the tornado is not the player object
        }),
    };

    // the player's components of one class
    function parts(className) {
        const list = player.method("GetComponents").overload("System.Type")
            .invoke(image.class(className).type.object);
        return Array.from(list);
    }
    const on = (className, method, ...args) => {
        for (const part of parts(className)) part.method(method, args.length).invoke(...args);
    };

    // holds fire until the gun has shot `times` times, or gives up (no ammo)
    function fire(times) {
        events.shot(); // hooks OnShot so the shots can be counted
        let left = times;
        const end = Date.now() + times * 2000;
        const set = listeners.shot ??= new Set();
        const count = () => { left--; };
        set.add(count);
        const press = () => {
            if (left <= 0 || Date.now() > end) return set.delete(count);
            for (const gun of parts(SHOT)) {
                if (!gun.method("Running").invoke()) gun.method("Run").invoke();
                gun.method("Control").invoke(true, true);
            }
            queue.push(press); // again next frame
        };
        press();
    }

    const calls = {
        hurt: (amount = 10) => on("App.Util.Health", "ApplyDamage", amount, 0, none()),
        die: () => on("App.Util.Health", "Kill", 0, none()),
        jump: () => { jumpQueued = true; },
        flyStart: () => on(FLY, "Run"),
        flyStop: () => on(FLY, "Stop"),
        climbStart: () => on(CLIMB, "Run"),
        climbStop: () => on(CLIMB, "Stop"),
        vehicleOn: () => {
            // one driver component per vehicle type: run the one with a vehicle in reach
            for (const driver of parts(VEHICLE)) {
                if (driver.method("Runnable").invoke(false, false)) {
                    return driver.method("Run").invoke(false, false, false);
                }
            }
            console.log("vehicleOn: no vehicle in reach");
        },
        vehicleOff: () => {
            for (const driver of parts(VEHICLE)) {
                if (driver.method("Running").invoke()) driver.method("Stop").invoke();
            }
        },
        // the game always calls Run before attacking
        punch: () => { on(FIGHT, "Run"); on(FIGHT, "Control", true, true, false); },
        shot: (times = 1) => fire(times),
        tornado: () => {
            for (const t of findAll.invoke(image.class(TORNADO).type.object)) return t.method("Activate").invoke();
        },
    };

    const npcTypes = ["civil", "police", "rescuer"]; // the game's EnemyType order
    // the game's VehicleCategory order
    const kinds = ["common", "sport", "police", "taxi", "ambulance", "firetruck", "garbage", "motorbike",
        "skateboard", "bicycle", "gyroboard", "tank", "tankAI", "mech", "mechAI", "airplane", "airplaneAI",
        "special", "helicopter"];

    // the live object of a manager class
    function manager(className) {
        for (const o of findAll.invoke(image.class(className).type.object)) return o;
        throw new Error("no " + className);
    }

    // a point 6 units in front of the player
    function inFront() {
        const transform = player.method("get_transform").invoke();
        const position = transform.method("get_position").invoke();
        const forward = transform.method("get_forward").invoke();
        for (const axis of ["x", "z"]) position.field(axis).value += forward.field(axis).value * 6;
        return position;
    }

    const spawns = {
        dummy([fn, undos, options, owner]) {
            const actor = dummy.spawn(player, options?.replace !== false, owner);
            undos.push(actor.remove); // turning the mod off removes it
            fn(actor);
        },
        npc(type) {
            const spawner = manager("App.Spawn.HumanSpawner");
            const spawn = spawner.class.methods.find(m => m.name === "Spawn" &&
                m.parameters[0].type.name.endsWith("EnemyType"));
            spawner.method("Spawn").overload(...spawn.parameters.map(p => p.type.name))
                .invoke(npcTypes.indexOf(type), inFront(), true, true, none());
        },
        vehicle(what) {
            const prefabs = manager("App.Prefabs.PrefabsManager");
            const kind = kinds.indexOf(what);
            const prefab = kind >= 0
                ? prefabs.method("GetRandomVehicle").invoke(kind)
                : prefabs.method("GetVehicle").overload("System.String").invoke(Il2Cpp.string(what));
            if (prefab.isNull()) return console.log("no vehicle " + what);
            manager("App.Spawn.VehicleSpawner").method("SpawnVehicle").invoke(inFront(), prefab);
        },
    };

    // [{id, name}] of one vehicle category
    function vehicleList(kind) {
        const items = manager("App.Settings.VehicleSettings").method("get_Item")
            .overload("App.Settings.VehicleCategory").invoke(kinds.indexOf(kind));
        return Array.from(items, item => ({
            id: item.method("get_ID").invoke().content,
            name: item.method("get_Name").invoke().content,
        }));
    }

    // calls wait for the player's next frame, so they run on Unity's thread
    const sceneName = () => unity.class("UnityEngine.SceneManagement.SceneManager")
        .method("GetActiveScene").invoke().method("get_name").invoke().content;

    function hookTick() {
        eventHook("App.Player.PlayerController", "Update", (self, args, original) => {
            if (isPlayer(self)) {
                player = self;
                // the main menu has its own player object, it does not count as a start
                const scene = inWorld ? null : sceneName();
                if (!inWorld && scene !== "Menu") {
                    inWorld = true;
                    emit("start", { scene });
                }
                for (const job of queue.splice(0)) {
                    try { job(); } catch (e) { console.log("call: " + e); }
                }
                dummy.tick(self);
                if (listeners.tick?.size) {
                    const at = self.method("get_transform").invoke().method("get_position").invoke();
                    const health = self.method("GetComponent").overload("System.Type")
                        .invoke(image.class("App.Util.Health").type.object);
                    emit("tick", { player: {
                        position: { x: at.field("x").value, y: at.field("y").value, z: at.field("z").value },
                        dead: health.method("Dead").invoke(),
                    } });
                }
                selectionTick();
            }
            return original();
        });
    }

    // what one mod gets as `game`; everything it adds goes into `undos` so it can be disabled
    function makeGame(undos) {
        const owner = {}; // this mod's dummies, so replacing one leaves other mods' alone
        const game = {
            hook(className, methodName, fn) {
                // full name first: some short names exist twice
                const klass = image.tryClass(className) ?? image.classes.find(c => c.name === className);
                if (!klass) throw new Error("no class " + className);
                const key = klass.type.name + "." + methodName;
                // a second implementation would silently replace the first
                if (hooked.has(key)) throw new Error(key + " is already hooked");
                const method = klass.method(methodName);
                method.implementation = function (...args) {
                    const original = (...a) => this.method(methodName, a.length).invoke(...a);
                    return fn(original, this, ...args);
                };
                hooked.add(key);
                undos.push(() => { method.revert(); hooked.delete(key); });
            },
            on(event, fn) {
                if (!events.hasOwnProperty(event)) throw new Error("no event " + event);
                events[event]();
                const set = listeners[event] ??= new Set();
                const listener = data => fn(data);
                set.add(listener);
                const off = () => { set.delete(listener); };
                undos.push(off);
                return off;
            },
            call(event, ...args) {
                if (!calls.hasOwnProperty(event)) throw new Error("cannot call " + event);
                hookTick();
                if (event === "jump") hookJump();
                queue.push(() => calls[event](...args));
            },
            // dummy only: { replace: false } keeps earlier dummies, for armies
            spawn(type, what = { npc: "civil", vehicle: "sport" }[type], options) {
                if (!spawns.hasOwnProperty(type)) throw new Error("cannot spawn " + type);
                if (type === "npc" && !npcTypes.includes(what)) throw new Error("no npc " + what);
                if (type === "dummy" && typeof what !== "function") throw new Error("spawn dummy needs a function");
                hookTick();
                queue.push(() => spawns[type](type === "dummy" ? [what, undos, options, owner] : what));
            },
            // the list arrives in fn, on the next frame
            vehicles(kind, fn) {
                if (!kinds.includes(kind)) throw new Error("no category " + kind);
                hookTick();
                queue.push(() => fn(vehicleList(kind)));
            },
            // your own values, passed to fn on the next frame
            player(fn) {
                hookTick();
                queue.push(() => fn(playerValues()));
            },
            // the next tap on an NPC or vehicle selects it and passes it to fn
            select(fn) {
                hookTick();
                queue.push(() => { clearSelection(); picking = fn; console.log("select: tap an NPC or vehicle"); });
                if (!undos.includes(clearSelection)) undos.push(clearSelection);
            },
            // fn gets up to count living "npc" or "vehicle" entities, nearest first
            selectNearest(type, count, fn) {
                nearest(() => positionOf(player), null, type, count, fn);
            },
            // the same, measured from a position { x, y, z }
            selectNearestFromPos(pos, type, count, fn) {
                if (![pos?.x, pos?.y, pos?.z].every(Number.isFinite)) throw new Error("selectNearestFromPos needs { x, y, z }");
                const from = { x: pos.x, y: pos.y, z: pos.z };
                nearest(() => from, null, type, count, fn);
            },
            // the same, measured from an entity, which is left out of the result
            selectNearestFromEntity(entity, type, count, fn) {
                const health = healthOf.get(entity);
                if (!health) throw new Error("selectNearestFromEntity needs an entity");
                nearest(() => positionOf(health), health.handle.toString(), type, count, fn);
            },
            // a panel with options [label, fn]; a tap closes it unless fn returns true
            screen(title, options) {
                hookTick();
                queue.push(() => openScreen(title, options));
                if (!undos.includes(closeScreen)) undos.push(closeScreen);
                return closeScreen;
            },
            // place: "top", "float" (drag it anywhere) or "settings" (Options and Pause screens)
            button(label, fn, place = "top") {
                if (!["top", "float", "settings"].includes(place)) throw new Error("no button place " + place);
                const button = { label, fn, place };
                buttons.push(button);
                hookTick();
                queue.push(renderButtons); // drawn on Unity's thread
                const remove = () => removeButton(button);
                undos.push(remove);
                return remove;
            },
        };
        return game;
    }

    const running = new Map(); // mod file -> undo list
    const offFile = MODS + "/disabled.json";
    let disabled = new Set();
    try { disabled = new Set(JSON.parse(File.readAllText(offFile))); } catch (e) {} // none yet

    function startMod(mod) {
        const undos = [];
        try {
            new Function("game", File.readAllText(mod.folder + "/main.js"))(makeGame(undos));
            running.set(mod.file, undos);
            console.log("ran " + mod.name);
        } catch (e) {
            for (const undo of undos) undo();
            console.log(mod.name + ": " + e);
        }
    }

    function toggleMod(mod) {
        if (disabled.delete(mod.file)) {
            startMod(mod);
        } else {
            disabled.add(mod.file);
            for (const undo of running.get(mod.file) ?? []) undo();
            running.delete(mod.file);
        }
        try { File.writeAllText(offFile, JSON.stringify([...disabled])); }
        catch (e) { console.log("save " + offFile + ": " + e); }
    }

    // runs each enabled mod's main.js once, at launch
    function runMods() {
        for (const mod of listMods()) {
            if (mod.folder && !disabled.has(mod.file)) startMod(mod);
        }
    }

    const name = o => o.method("get_name").invoke().content;
    const find = (t, path) => t.method("Find").invoke(Il2Cpp.string(path));
    const gameObject = t => t.method("get_gameObject").invoke();
    const show = (t, on) => gameObject(t).method("SetActive").invoke(on);
    const getComponents = t => t.method("GetComponents").overload("System.Type").invoke(componentType);
    const setText = (o, value) => o.method("GetComponentInChildren").overload("System.Type").invoke(textType)
        .method("set_text").invoke(Il2Cpp.string(value));

    function children(t) {
        const list = [];
        const count = t.method("get_childCount").invoke();
        for (let i = 0; i < count; i++) list.push(t.method("GetChild").invoke(i));
        return list;
    }

    // switch on everything above our panel
    function reveal(t) {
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
    function loadSprite(path) {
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
    function addCard(store, content, mod) {
        const frame = instantiate.invoke(find(store, "Scroll View/Viewport/Content/Frame_4"), content);
        show(frame, true);
        const card = find(frame, "2500 Dolars");
        const title = find(card, "Textfield (2)/popis");
        const info = find(card, "2500 price");
        for (const part of getComponents(title)) {
            if (part.class.name === "ConcatenationText") destroy.invoke(part);
        }
        const label = () => setText(title, mod.name +
            (mod.folder ? (disabled.has(mod.file) ? " [OFF]" : " [ON]") : "") +
            (mod.maker ? "\nby " + mod.maker : ""));
        label();
        for (const part of getComponents(card)) {
            if (part.class.name === "IAPButton") destroy.invoke(part);
            if (part.class.name === "Button") cards.set(part.handle.toString(), () => {
                if (!mod.folder) return;
                toggleMod(mod);
                label();
            });
        }
        setText(info, mod.description || "");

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

    function openMenu() {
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
        const mods = listMods();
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
                        part.method("set_text").invoke(Il2Cpp.string("HSTLoader v1.2.1 - Chidee1Eye"));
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

    // mod buttons live on our own canvas, which survives scene changes
    const buttons = []; // { label, fn, place, view }
    const openSettings = new Set(); // settings screens that are showing
    let layer = null; // the canvas transform
    let template = null; // a hidden copy of the Shop button

    function makeLayer(shop) {
        const GameObject = unity.class("UnityEngine.GameObject");
        const root = GameObject.alloc();
        root.method(".ctor").overload("System.String").invoke(Il2Cpp.string("HSTButtons"));
        const add = klass => root.method("AddComponent").overload("System.Type").invoke(klass.type.object);
        const canvas = add(Il2Cpp.domain.assembly("UnityEngine.UIModule").image.class("UnityEngine.Canvas"));
        canvas.method("set_renderMode").invoke(0); // screen overlay
        canvas.method("set_sortingOrder").invoke(100);
        const scaler = add(ui.class("UnityEngine.UI.CanvasScaler"));
        scaler.method("set_uiScaleMode").invoke(1); // scale with the screen
        const size = scaler.method("get_referenceResolution").invoke();
        size.field("x").value = 1280;
        size.field("y").value = 720;
        scaler.method("set_referenceResolution").invoke(size);
        scaler.method("set_matchWidthOrHeight").invoke(0.5);
        add(ui.class("UnityEngine.UI.GraphicRaycaster")); // makes taps work
        UObject.method("DontDestroyOnLoad").invoke(root);
        layer = root.method("get_transform").invoke();

        template = instantiate.invoke(shop, layer);
        const label = template.method("GetComponentInChildren").overload("System.Type").invoke(textType);
        if (!label.isNull()) {
            for (const part of getComponents(label.method("get_transform").invoke())) {
                if (part.class.name === "LocalizedText") destroy.invoke(part);
            }
        }
        for (const part of getComponents(template)) {
            if (part.class.name === "CurrenyShopButton") destroy.invoke(part);
        }
        show(template.method("get_transform").invoke(), false);
    }

    // the copied label is sized for the big Shop button, so stretch and shrink it to fit
    function styleLabel(view, value) {
        const text = view.method("GetComponentInChildren").overload("System.Type", "System.Boolean")
            .invoke(textType, true); // true: also while the buttons are hidden
        if (text.isNull()) return console.log("button " + value + ": no label");
        const rect = text.method("get_transform").invoke();
        for (const part of getComponents(rect)) {
            if (part.class.name === "LocalizedText") destroy.invoke(part);
        }
        for (const [prop, x, y] of [["anchorMin", 0, 0], ["anchorMax", 1, 1], ["sizeDelta", 0, 0], ["anchoredPosition", 0, 0]]) {
            const v = rect.method("get_" + prop).invoke();
            v.field("x").value = x;
            v.field("y").value = y;
            rect.method("set_" + prop).invoke(v);
        }
        show(rect, true);
        text.method("set_text").invoke(Il2Cpp.string(value));
        text.method("set_resizeTextMinSize").invoke(8);
        text.method("set_resizeTextMaxSize").invoke(30);
        text.method("set_resizeTextForBestFit").invoke(true);
        text.method("set_alignment").invoke(4); // middle centre
        text.method("set_verticalOverflow").invoke(1); // never cut the text off
    }

    // creates the missing buttons
    function renderButtons() {
        if (template === null) return; // the main menu has not opened yet
        const counts = { top: 0, float: 0, settings: 0, screen: 0 };
        for (const button of buttons) {
            const i = counts[button.place]++;
            const fresh = !button.view;
            if (fresh) {
                button.view = instantiate.invoke(template, layer);
                show(button.view.method("get_transform").invoke(), true);
                styleLabel(button.view, button.label);
                if (button.place === "float") {
                    // a ScrollRect only so that the button gets drag events
                    button.drag = button.view.method("get_gameObject").invoke().method("AddComponent")
                        .overload("System.Type").invoke(ui.class("UnityEngine.UI.ScrollRect").type.object)
                        .handle.toString();
                }
            }
            const transform = button.view.method("get_transform").invoke();
            if (button.place === "settings") show(transform, openSettings.size > 0);
            if (button.place === "float" && !fresh) continue; // stays where you dragged it
            const [anchor, position] = {
                // rows of 4 at the top middle, away from the joystick
                top: [[0.5, 1], [((i % 4) - 1.5) * 160, -10 - Math.floor(i / 4) * 62]],
                float: [[1, 0.5], [-90, 120 - i * 62]],
                settings: [[0, 0.5], [90, 180 - i * 62]],
                screen: [[0.5, 0.5], [button.x, button.y]],
            }[button.place];
            const values = {
                anchorMin: anchor, anchorMax: anchor, pivot: [0.5, 0.5],
                sizeDelta: [150, 55], anchoredPosition: position,
            };
            if (button.place === "top") values.pivot = [0.5, 1];
            for (const [prop, [x, y]] of Object.entries(values)) {
                const v = transform.method("get_" + prop).invoke();
                v.field("x").value = x;
                v.field("y").value = y;
                transform.method("set_" + prop).invoke(v);
            }
        }
    }

    ui.class("UnityEngine.UI.ScrollRect").method("OnDrag").implementation = function (eventData) {
        const key = this.handle.toString();
        const view = menuDrags.get(key) ?? buttons.find(b => b.drag === key)?.view;
        if (!view) return this.method("OnDrag").invoke(eventData); // a real scroll list
        const transform = view.method("get_transform").invoke();
        const finger = eventData.method("get_position").invoke();
        const position = transform.method("get_position").invoke();
        for (const axis of ["x", "y"]) position.field(axis).value = finger.field(axis).value;
        transform.method("set_position").invoke(position);
    };

    // settings buttons only show while Options or Pause is open
    for (const screen of ["OptionsView", "PauseView"]) {
        for (const [method, open] of [["OnShow", true], ["OnHide", false]]) {
            image.class("App.GUI.MVC.Views." + screen).method(method).implementation = function (flag) {
                this.method(method).invoke(flag);
                if (open) openSettings.add(screen); else openSettings.delete(screen);
                try { renderButtons(); } catch (e) { console.log("buttons: " + e); }
            };
        }
    }

    let panel = null; // the open screen: { object, buttons }

    // a child of the main menu, so it only shows there
    function addChangelogButton(menu) {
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

    function closeScreen() {
        if (panel === null) return;
        for (const button of panel.buttons) removeButton(button);
        destroy.invoke(panel.object);
        panel = null;
    }

    function openScreen(title, options, body) {
        if (layer === null) return console.log("screen: open the main menu first");
        closeScreen(); // one at a time
        const GameObject = unity.class("UnityEngine.GameObject");
        const create = (label, parent, type) => {
            const object = GameObject.alloc();
            object.method(".ctor").overload("System.String").invoke(Il2Cpp.string(label));
            const part = object.method("AddComponent").overload("System.Type").invoke(ui.class(type).type.object);
            object.method("get_transform").invoke().method("SetParent")
                .overload("UnityEngine.Transform", "System.Boolean").invoke(parent, false);
            return [object, part];
        };
        const place = (object, width, height, y, x = 0) => {
            const transform = object.method("get_transform").invoke();
            for (const [prop, a, b] of [["sizeDelta", width, height], ["anchoredPosition", x, y]]) {
                const v = transform.method("get_" + prop).invoke();
                v.field("x").value = a;
                v.field("y").value = b;
                transform.method("set_" + prop).invoke(v);
            }
        };
        const paint = (graphic, shade, alpha) => {
            const color = unity.class("UnityEngine.Color").alloc().unbox();
            for (const channel of ["r", "g", "b"]) color.field(channel).value = shade;
            color.field("a").value = alpha;
            graphic.method("set_color").invoke(color);
        };

        const rows = options.length + 1; // and Close
        // room for the body text, guessing how many lines it wraps to
        const lines = body ? body.split("\n").reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 45)), 0) : 0;
        const bodyHeight = Math.min(450, lines * 34);
        const width = body ? 700 : 420;
        const height = 90 + rows * 65 + bodyHeight;
        const [object, background] = create("HSTScreen", layer, "UnityEngine.UI.Image");
        const side = selected === null ? 0 : 380; // beside the selection, not over it
        place(object, width, height, 0, side);
        paint(background, 0, 0.85);

        const [heading, text] = create("Title", object.method("get_transform").invoke(), "UnityEngine.UI.Text");
        place(heading, 400, 50, height / 2 - 40);
        const sample = template.method("GetComponentInChildren").overload("System.Type", "System.Boolean")
            .invoke(textType, true);
        text.method("set_font").invoke(sample.method("get_font").invoke());
        text.method("set_fontSize").invoke(32);
        text.method("set_alignment").invoke(4); // middle centre
        text.method("set_text").invoke(Il2Cpp.string(title));
        paint(text, 1, 1);

        if (body) {
            const [holder, content] = create("Body", object.method("get_transform").invoke(), "UnityEngine.UI.Text");
            place(holder, width - 40, bodyHeight, height / 2 - 70 - bodyHeight / 2);
            content.method("set_font").invoke(sample.method("get_font").invoke());
            content.method("set_fontSize").invoke(26);
            content.method("set_resizeTextMinSize").invoke(10);
            content.method("set_resizeTextMaxSize").invoke(26);
            content.method("set_resizeTextForBestFit").invoke(true);
            content.method("set_horizontalOverflow").invoke(0); // wrap
            content.method("set_text").invoke(Il2Cpp.string(body));
            paint(content, 1, 1);
        }

        const added = [...options, ["Close", () => {}]].map(([label, fn], i) => ({
            label,
            place: "screen",
            x: side,
            y: height / 2 - 105 - bodyHeight - i * 65,
            fn: () => { if (fn() !== true) { closeScreen(); clearSelection(); } },
        }));
        panel = { object, buttons: added };
        buttons.push(...added);
        renderButtons();
    }

    let picking = null; // the fn waiting for a tap
    let selected = null; // the Health of the selected entity
    let box = null; // the blue box over it
    let healthText = null, shown = ""; // the health above the box

    function clearSelection() {
        picking = null;
        selected = null;
        if (box !== null) box.method("SetActive").invoke(false);
    }

    const camera = () => unity.class("UnityEngine.Camera").method("get_main").invoke();

    // where a point `up` above the entity is on the screen
    function onScreen(view, health, up) {
        const point = health.method("get_transform").invoke().method("get_position").invoke();
        point.field("y").value += up;
        const spot = view.method("WorldToScreenPoint").overload("UnityEngine.Vector3").invoke(point);
        return { x: spot.field("x").value, y: spot.field("y").value, depth: spot.field("z").value };
    }

    // the entity nearest to the finger, or null
    function entityAt(view, x, y) {
        const limit = unity.class("UnityEngine.Screen").method("get_height").invoke() * 0.12;
        let best = null, bestDistance = limit;
        for (const health of findAll.invoke(image.class("App.Util.Health").type.object)) {
            const object = health.method("get_gameObject").invoke();
            if (!object.method("get_activeInHierarchy").invoke() || nameOf(health) === PLAYER) continue;
            const spot = onScreen(view, health, 1);
            const distance = Math.hypot(spot.x - x, spot.y - y);
            if (spot.depth > 0 && distance < bestDistance) [best, bestDistance] = [health, distance];
        }
        return best;
    }

    const healthOf = new WeakMap(); // entity -> its Health

    // GetComponentInParent(Type) is missing from this game, so walk up by hand
    function inParent(component, type) {
        let transform = component.method("get_transform").invoke();
        while (!transform.isNull()) {
            const found = transform.method("GetComponent").overload("System.Type").invoke(type);
            if (!found.isNull()) return found;
            transform = transform.method("get_parent").invoke();
        }
        return null;
    }

    const isPerson = health => !health.method("GetComponent").overload("System.Type")
        .invoke(image.class("App.Player.CharacterControl").type.object).isNull();

    function positionOf(component) {
        const point = component.method("get_transform").invoke().method("get_position").invoke();
        return { x: point.field("x").value, y: point.field("y").value, z: point.field("z").value };
    }

    function nearest(origin, skip, type, count, fn) {
        if (type !== "npc" && type !== "vehicle") throw new Error("no entity type " + type);
        if (!Number.isInteger(count) || count < 1) throw new Error("count must be 1 or more");
        if (typeof fn !== "function") throw new Error("selectNearest needs a function");
        hookTick();
        queue.push(() => {
            const kind = image.class(type === "npc" ? "App.Player.CharacterControl" : "App.Vehicles.VehicleComponents")
                .type.object;
            const from = origin();
            const found = [];
            for (const health of findAll.invoke(image.class("App.Util.Health").type.object)) {
                const object = health.method("get_gameObject").invoke();
                if (!object.method("get_activeInHierarchy").invoke() || nameOf(health) === PLAYER) continue;
                if (health.handle.toString() === skip || health.method("Dead").invoke()) continue;
                if (inParent(health, kind) === null) continue;
                // a driver or rider is inside a vehicle, but is not one
                if (type === "vehicle" && isPerson(health)) continue;
                const at = positionOf(health);
                found.push({ health, distance: Math.hypot(at.x - from.x, at.y - from.y, at.z - from.z) });
            }
            found.sort((a, b) => a.distance - b.distance);
            fn(found.slice(0, count).map(f => entityFor(f.health)));
        });
    }

    // what a mod gets for an entity: e.speed = 2 and e.set("speed", 2) do the same
    function entityFor(health, extra = {}) {
        const component = (className, key) => {
            const found = health.method("GetComponent").overload("System.Type")
                .invoke(image.class(className).type.object);
            if (found.isNull()) throw new Error(nameOf(health) + " has no " + key);
            return found;
        };
        const number = (key, value) => {
            if (!Number.isFinite(value)) throw new Error(key + " needs a number");
            return value;
        };
        // a number stored in a field of one of its components
        const field = (className, fieldName, key, readOnly) => ({
            get: () => component(className, key).field(fieldName).value,
            set: readOnly ? null : value => { component(className, key).field(fieldName).value = number(key, value); },
        });
        // a car can keep its Health on a part, so move the whole car
        const body = () => {
            const car = isPerson(health) ? null : inParent(health, image.class("App.Vehicles.VehicleComponents").type.object);
            return (car ?? health).method("get_transform").invoke();
        };
        const vector = (property, key) => ({
            get() {
                const v = body().method("get_" + property).invoke();
                return { x: v.field("x").value, y: v.field("y").value, z: v.field("z").value };
            },
            set(value) {
                const transform = body();
                const v = transform.method("get_" + property).invoke();
                for (const axis of ["x", "y", "z"]) v.field(axis).value = number(key + "." + axis, value?.[axis]);
                transform.method("set_" + property).invoke(v);
            },
        });

        const control = "App.Player.CharacterControl";
        const fly = "App.Player.FlyController";
        const swim = "App.Player.SwimController";
        const life = "App.Util.Health";
        const attributes = {
            health: {
                get: field(life, "currentHealth", "health").get,
                set(value) {
                    // dying needs the game's own method
                    if (number("health", value) <= 0) return health.method("Kill").invoke(0, none());
                    health.field("currentHealth").value = value;
                },
            },
            maxHealth: field(life, "maxHealth", "maxHealth"),
            position: vector("position", "position"),
            rotation: vector("eulerAngles", "rotation"), // degrees
            size: {
                get: () => body().method("get_localScale").invoke().field("x").value,
                set(value) {
                    const size = Math.min(Math.max(number("size", value), 0.2), 5);
                    const transform = body();
                    const v = transform.method("get_localScale").invoke();
                    for (const axis of ["x", "y", "z"]) v.field(axis).value = size;
                    transform.method("set_localScale").invoke(v);
                },
            },
            speed: field(control, "m_MoveSpeedMultiplier", "speed"),
            jumpPower: field(control, "m_JumpPower", "jumpPower"),
            gravity: field(control, "m_GravityMultiplier", "gravity"),
            animSpeed: field(control, "m_AnimSpeedMultiplier", "animSpeed"),
            turnSpeed: field(control, "m_MovingTurnSpeed", "turnSpeed"),
            grounded: field(control, "m_IsGrounded", "grounded", true),
            oxygen: field(swim, "currentOxygen", "oxygen"),
            maxOxygen: field(swim, "maxOxygen", "maxOxygen"),
            flySpeed: field(fly, "horizontalForce", "flySpeed"),
            flyLift: field(fly, "upForce", "flyLift"),
            ...extra,
        };

        const find = key => {
            if (!attributes.hasOwnProperty(key)) throw new Error("no attribute " + key);
            return attributes[key];
        };
        const write = (key, value) => {
            const attribute = find(key);
            if (!attribute.set) throw new Error(key + " is read only");
            attribute.set(value);
        };
        const entity = { name: nameOf(health), get: key => find(key).get(), set: write };
        for (const key of Object.keys(attributes)) {
            Object.defineProperty(entity, key, {
                enumerable: true,
                get: () => attributes[key].get(),
                set: value => write(key, value),
            });
        }
        healthOf.set(entity, health);
        return entity;
    }

    // you: everything an entity has, plus stars, energy, maxEnergy (read only) and money
    function playerValues() {
        const part = className => player.method("GetComponent").overload("System.Type")
            .invoke(image.class(className).type.object);
        const energy = () => part("App.Util.EnergyScript");
        const crime = () => manager("App.Player.CrimeManager");
        const wallet = () => {
            const found = Il2Cpp.gc.choose(image.class("App.CurrencyExchange.Managers.CurrencyManager"));
            if (!found.length) throw new Error("no money manager yet");
            return found[0];
        };
        const money = () => wallet().method("GetCurrencyQuantity").invoke(0); // 0: game money

        function setStars(stars) {
            if (stars <= 0) return crime().method("ResetStates").invoke();
            const levels = crime().field("criminalityTresholds").value;
            const i = Math.min(Math.round(stars), levels.length) - 1;
            const next = i + 1 < levels.length ? levels.get(i + 1) : crime().field("maxCrime").value;
            // between two thresholds, so it does not drop a star at once
            crime().method("SetCrime").invoke((levels.get(i) + next) / 2);
        }

        const number = (key, value) => {
            if (!Number.isFinite(value)) throw new Error(key + " needs a number");
            return value;
        };
        return entityFor(part("App.Util.Health"), {
            stars: {
                get: () => crime().method("get_StarCount").invoke(),
                set: value => setStars(number("stars", value)),
            },
            energy: {
                get: () => energy().field("currentEnergy").value,
                set: value => { energy().field("currentEnergy").value = number("energy", value); },
            },
            maxEnergy: { get: () => energy().method("get_MaxEnergy").invoke() },
            money: {
                get: money,
                set(value) {
                    const change = Math.round(number("money", value)) - money();
                    if (change === 0) return;
                    wallet().method(change > 0 ? "Add" : "Remove")
                        .overload("App.CurrencyExchange.Enums.CurrencyType", "System.Int32")
                        .invoke(0, Math.abs(change));
                },
            },
        });
    }

    function drawBox() {
        const view = camera();
        const feet = onScreen(view, selected, 0), head = onScreen(view, selected, 2);
        if (box === null) {
            box = unity.class("UnityEngine.GameObject").alloc();
            box.method(".ctor").overload("System.String").invoke(Il2Cpp.string("HSTSelection"));
            const paint = box.method("AddComponent").overload("System.Type")
                .invoke(ui.class("UnityEngine.UI.Image").type.object);
            box.method("get_transform").invoke().method("SetParent")
                .overload("UnityEngine.Transform", "System.Boolean").invoke(layer, false);
            const color = unity.class("UnityEngine.Color").alloc().unbox();
            for (const [channel, v] of [["r", 0.1], ["g", 0.5], ["b", 1], ["a", 0.4]]) color.field(channel).value = v;
            paint.method("set_color").invoke(color);
            paint.method("set_raycastTarget").invoke(false); // taps go through it

            const label = unity.class("UnityEngine.GameObject").alloc();
            label.method(".ctor").overload("System.String").invoke(Il2Cpp.string("Health"));
            healthText = label.method("AddComponent").overload("System.Type")
                .invoke(ui.class("UnityEngine.UI.Text").type.object);
            const rect = label.method("get_transform").invoke();
            rect.method("SetParent").overload("UnityEngine.Transform", "System.Boolean")
                .invoke(box.method("get_transform").invoke(), false);
            for (const [prop, x, y] of [["anchorMin", 0.5, 1], ["anchorMax", 0.5, 1],
                ["sizeDelta", 240, 36], ["anchoredPosition", 0, 22]]) {
                const v = rect.method("get_" + prop).invoke();
                v.field("x").value = x;
                v.field("y").value = y;
                rect.method("set_" + prop).invoke(v);
            }
            const sample = template.method("GetComponentInChildren").overload("System.Type", "System.Boolean")
                .invoke(textType, true);
            healthText.method("set_font").invoke(sample.method("get_font").invoke());
            healthText.method("set_fontSize").invoke(28);
            healthText.method("set_alignment").invoke(4); // middle centre
            healthText.method("set_raycastTarget").invoke(false);
            const white = unity.class("UnityEngine.Color").alloc().unbox();
            for (const channel of ["r", "g", "b", "a"]) white.field(channel).value = 1;
            healthText.method("set_color").invoke(white);
        }
        box.method("SetActive").invoke(feet.depth > 0);
        const value = Math.ceil(selected.field("currentHealth").value) + " / " +
            Math.ceil(selected.field("maxHealth").value) + " HP";
        if (value !== shown) healthText.method("set_text").invoke(Il2Cpp.string(shown = value));
        const transform = box.method("get_transform").invoke();
        const position = transform.method("get_position").invoke();
        position.field("x").value = (feet.x + head.x) / 2;
        position.field("y").value = (feet.y + head.y) / 2;
        transform.method("set_position").invoke(position);
        const scale = layer.method("GetComponent").overload("System.Type").invoke(
            Il2Cpp.domain.assembly("UnityEngine.UIModule").image.class("UnityEngine.Canvas").type.object)
            .method("get_scaleFactor").invoke();
        const height = Math.max(Math.abs(head.y - feet.y), 30) / scale;
        const size = transform.method("get_sizeDelta").invoke();
        size.field("x").value = height * 0.6;
        size.field("y").value = height;
        transform.method("set_sizeDelta").invoke(size);
    }

    // runs on every frame of the player
    function selectionTick() {
        try {
            if (picking !== null) {
                const input = Il2Cpp.domain.assembly("UnityEngine.InputLegacyModule").image.class("UnityEngine.Input");
                if (!input.method("GetMouseButtonDown").invoke(0)) return; // a touch counts as the mouse
                const finger = input.method("get_mousePosition").invoke();
                const health = entityAt(camera(), finger.field("x").value, finger.field("y").value);
                if (health === null) return; // missed, keep waiting
                const fn = picking;
                picking = null;
                selected = health;
                fn(entityFor(health));
            }
            if (selected !== null && layer !== null) drawBox();
        } catch (e) {
            console.log("select: " + e);
            clearSelection();
        }
    }

    function removeButton(button) {
        const i = buttons.indexOf(button);
        if (i < 0) return;
        buttons.splice(i, 1);
        if (button.view) destroy.invoke(gameObject(button.view.method("get_transform").invoke()));
        queue.push(renderButtons); // close the gap
    }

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
        this.method("OnPointerClick").invoke(eventData);
    };

    onRefresh.implementation = function (force) {
        this.method("OnRefresh").invoke(force); // run the original first
        this.field("textTitle").value.method("set_text").invoke(Il2Cpp.string("Huricane Superhero Typhoon by HGames-ArtWorks, HSTLoader v1.2.1"));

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

    runMods();
});