(() => {
  // src/unity.js
  var VERSION = "2.0.0";
  var image;
  var unity;
  var ui;
  var UObject;
  var instantiate;
  var destroy;
  var textType;
  var componentType;
  var rectType;
  var findAll;
  var PLAYER = "HurricaneHero";
  var none = () => new Il2Cpp.Object(NULL);
  var nameOf = (o) => o.isNull() ? "" : o.method("get_name").invoke().content;
  var isPlayer = (o) => nameOf(o) === PLAYER;
  function manager(className) {
    for (const o of findAll.invoke(image.class(className).type.object)) return o;
    throw new Error("no " + className);
  }
  var name = (o) => o.method("get_name").invoke().content;
  var find = (t, path) => t.method("Find").invoke(Il2Cpp.string(path));
  var gameObject = (t) => t.method("get_gameObject").invoke();
  var show = (t, on2) => gameObject(t).method("SetActive").invoke(on2);
  var getComponents = (t) => t.method("GetComponents").overload("System.Type").invoke(componentType);
  var setText = (o, value) => o.method("GetComponentInChildren").overload("System.Type").invoke(textType).method("set_text").invoke(Il2Cpp.string(value));
  function children(t) {
    const list = [];
    const count = t.method("get_childCount").invoke();
    for (let i = 0; i < count; i++) list.push(t.method("GetChild").invoke(i));
    return list;
  }
  function initUnity() {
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

  // src/entities.js
  var healthOf = /* @__PURE__ */ new WeakMap();
  function inParent(component, type) {
    let transform = component.method("get_transform").invoke();
    while (!transform.isNull()) {
      const found = transform.method("GetComponent").overload("System.Type").invoke(type);
      if (!found.isNull()) return found;
      transform = transform.method("get_parent").invoke();
    }
    return null;
  }
  var isPerson = (health) => !health.method("GetComponent").overload("System.Type").invoke(image.class("App.Player.CharacterControl").type.object).isNull();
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
      const kind = image.class(type === "npc" ? "App.Player.CharacterControl" : "App.Vehicles.VehicleComponents").type.object;
      const from = origin();
      const found = [];
      for (const health of findAll.invoke(image.class("App.Util.Health").type.object)) {
        const object = health.method("get_gameObject").invoke();
        if (!object.method("get_activeInHierarchy").invoke() || nameOf(health) === PLAYER) continue;
        if (health.handle.toString() === skip || health.method("Dead").invoke()) continue;
        if (inParent(health, kind) === null) continue;
        if (type === "vehicle" && isPerson(health)) continue;
        const at = positionOf(health);
        found.push({ health, distance: Math.hypot(at.x - from.x, at.y - from.y, at.z - from.z) });
      }
      found.sort((a, b) => a.distance - b.distance);
      fn(found.slice(0, count).map((f) => entityFor(f.health)));
    });
  }
  function entityFor(health, extra = {}) {
    const component = (className, key) => {
      const found = health.method("GetComponent").overload("System.Type").invoke(image.class(className).type.object);
      if (found.isNull()) throw new Error(nameOf(health) + " has no " + key);
      return found;
    };
    const number = (key, value) => {
      if (!Number.isFinite(value)) throw new Error(key + " needs a number");
      return value;
    };
    const field = (className, fieldName, key, readOnly) => ({
      get: () => component(className, key).field(fieldName).value,
      set: readOnly ? null : (value) => {
        component(className, key).field(fieldName).value = number(key, value);
      }
    });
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
      }
    });
    const control = "App.Player.CharacterControl";
    const fly = "App.Player.FlyController";
    const swim = "App.Player.SwimController";
    const life = "App.Util.Health";
    const attributes = {
      health: {
        get: field(life, "currentHealth", "health").get,
        set(value) {
          if (number("health", value) <= 0) return health.method("Kill").invoke(0, none());
          health.field("currentHealth").value = value;
        }
      },
      maxHealth: field(life, "maxHealth", "maxHealth"),
      position: vector("position", "position"),
      rotation: vector("eulerAngles", "rotation"),
      // degrees
      size: {
        get: () => body().method("get_localScale").invoke().field("x").value,
        set(value) {
          const size = Math.min(Math.max(number("size", value), 0.2), 5);
          const transform = body();
          const v = transform.method("get_localScale").invoke();
          for (const axis of ["x", "y", "z"]) v.field(axis).value = size;
          transform.method("set_localScale").invoke(v);
        }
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
      ...extra
    };
    const find2 = (key) => {
      if (!attributes.hasOwnProperty(key)) throw new Error("no attribute " + key);
      return attributes[key];
    };
    const write2 = (key, value) => {
      const attribute = find2(key);
      if (!attribute.set) throw new Error(key + " is read only");
      attribute.set(value);
    };
    const entity = { name: nameOf(health), get: (key) => find2(key).get(), set: write2 };
    for (const key of Object.keys(attributes)) {
      Object.defineProperty(entity, key, {
        enumerable: true,
        get: () => attributes[key].get(),
        set: (value) => write2(key, value)
      });
    }
    healthOf.set(entity, health);
    return entity;
  }
  function playerValues() {
    const part = (className) => player.method("GetComponent").overload("System.Type").invoke(image.class(className).type.object);
    const energy = () => part("App.Util.EnergyScript");
    const crime = () => manager("App.Player.CrimeManager");
    const wallet = () => {
      const found = Il2Cpp.gc.choose(image.class("App.CurrencyExchange.Managers.CurrencyManager"));
      if (!found.length) throw new Error("no money manager yet");
      return found[0];
    };
    const money = () => wallet().method("GetCurrencyQuantity").invoke(0);
    function setStars(stars) {
      if (stars <= 0) return crime().method("ResetStates").invoke();
      const levels = crime().field("criminalityTresholds").value;
      const i = Math.min(Math.round(stars), levels.length) - 1;
      const next = i + 1 < levels.length ? levels.get(i + 1) : crime().field("maxCrime").value;
      crime().method("SetCrime").invoke((levels.get(i) + next) / 2);
    }
    const number = (key, value) => {
      if (!Number.isFinite(value)) throw new Error(key + " needs a number");
      return value;
    };
    return entityFor(part("App.Util.Health"), {
      stars: {
        get: () => crime().method("get_StarCount").invoke(),
        set: (value) => setStars(number("stars", value))
      },
      energy: {
        get: () => energy().field("currentEnergy").value,
        set: (value) => {
          energy().field("currentEnergy").value = number("energy", value);
        }
      },
      maxEnergy: { get: () => energy().method("get_MaxEnergy").invoke() },
      money: {
        get: money,
        set(value) {
          const change = Math.round(number("money", value)) - money();
          if (change === 0) return;
          wallet().method(change > 0 ? "Add" : "Remove").overload("App.CurrencyExchange.Enums.CurrencyType", "System.Int32").invoke(0, Math.abs(change));
        }
      }
    });
  }

  // src/gui.js
  var STICK = 0.15;
  var fingers = /* @__PURE__ */ new Map();
  function guiTick() {
    if (!listeners.joystick?.size && !listeners.look?.size) return fingers.clear();
    try {
      const Input = Il2Cpp.domain.assembly("UnityEngine.InputLegacyModule").image.class("UnityEngine.Input");
      const Screen = unity.class("UnityEngine.Screen");
      const width = Screen.method("get_width").invoke(), height = Screen.method("get_height").invoke();
      const down = /* @__PURE__ */ new Set();
      const count = Input.method("get_touchCount").invoke();
      for (let i = 0; i < count; i++) {
        const touch = Input.method("GetTouch").invoke(i);
        const id = touch.method("get_fingerId").invoke();
        const position = touch.method("get_position").invoke();
        const now = { x: position.field("x").value, y: position.field("y").value };
        down.add(id);
        const finger = fingers.get(id);
        if (!finger) {
          fingers.set(id, { left: now.x < width / 2, start: now, last: now });
          continue;
        }
        if (finger.left) {
          let x = (now.x - finger.start.x) / (height * STICK), y = (now.y - finger.start.y) / (height * STICK);
          const length = Math.max(1, Math.hypot(x, y));
          emit("joystick", { x: x / length, y: y / length });
        } else {
          emit("look", { dx: (now.x - finger.last.x) / height, dy: (now.y - finger.last.y) / height });
        }
        finger.last = now;
      }
      for (const id of fingers.keys()) if (!down.has(id)) fingers.delete(id);
    } catch (e) {
      console.log("gui: " + e);
      listeners.joystick?.clear();
      listeners.look?.clear();
    }
  }
  function filterMove(vector) {
    if (!listeners.move?.size) return;
    const [x, y, z] = ["x", "y", "z"].map((axis) => vector.field(axis).value);
    if (!emit("move", { x, y, z })) for (const axis of ["x", "y", "z"]) vector.field(axis).value = 0;
  }
  function filterClick(button) {
    return !listeners.click?.size || emit("click", { name: nameOf(button) });
  }

  // src/dummy.js
  function makeDummy(image2, unity2) {
    const UObject2 = unity2.class("UnityEngine.Object");
    const GameObject = unity2.class("UnityEngine.GameObject");
    const componentType2 = unity2.class("UnityEngine.Component").type.object;
    const sceneManager = unity2.class("UnityEngine.SceneManagement.SceneManager");
    const nameOf2 = (o) => o.method("get_name").invoke().content;
    const text = (value) => Il2Cpp.string(value);
    const isScript = (klass) => {
      for (let k = klass; k !== null; k = k.parent) {
        if (k.name === "MonoBehaviour") return true;
      }
      return false;
    };
    const KEEP = [
      "CharacterControl",
      "PlayerAnimatorHandler",
      "EnergyScript",
      "MeleeWeaponController",
      "SwimController",
      "AdvancedFightController",
      "HitHandler",
      "RagdollHelper",
      "RigidbodyHelper",
      "AttackZone",
      "Health",
      "HumanFireManager",
      "MultiSkinnableMeshRenderClothesManager"
    ];
    let victim = null;
    const fighters = /* @__PURE__ */ new Set();
    let npcLayer = null;
    function spawnDummy(player2) {
      const slot = fighters.size;
      const debug = slot === 0;
      const instantiate2 = UObject2.method("Instantiate").overload("UnityEngine.Object", "UnityEngine.Transform");
      const destroyNow = UObject2.method("DestroyImmediate").overload("UnityEngine.Object");
      const holder = GameObject.alloc();
      holder.method(".ctor").overload("System.String").invoke(text("DummyHolder"));
      holder.method("SetActive").invoke(false);
      const dummy2 = instantiate2.invoke(
        player2.method("get_gameObject").invoke(),
        holder.method("get_transform").invoke()
      );
      dummy2.method("set_name").invoke(text("PlayerDummy"));
      dummy2.method("set_tag").invoke(text("Enemy"));
      const unwanted = () => Array.from(dummy2.method("GetComponentsInChildren").overload("System.Type", "System.Boolean").invoke(componentType2, true)).filter((c) => !c.isNull() && !KEEP.includes(c.class.name) && (isScript(c.class) || c.class.name === "NavMeshAgent"));
      for (let pass = 0; pass < 4; pass++) {
        for (const part of unwanted()) destroyNow.invoke(part);
      }
      if (debug) console.log("scripts left: " + unwanted().map((c) => c.class.name).join(", "));
      const transform = dummy2.method("get_transform").invoke();
      for (const child of ["VehicleSensor", "ClimbableDetector"]) {
        const t = transform.method("Find").invoke(text(child));
        if (!t.isNull()) t.method("get_gameObject").invoke().method("SetActive").invoke(false);
      }
      const source = player2.method("get_transform").invoke();
      const position = source.method("get_position").invoke();
      const forward = source.method("get_forward").invoke();
      const right = source.method("get_right").invoke();
      const side = [0, -1, 1, -2, 2][slot % 5] * 2;
      const ahead = 3 + Math.floor(slot / 5) * 2;
      for (const axis of ["x", "z"]) {
        position.field(axis).value += forward.field(axis).value * ahead + right.field(axis).value * side;
      }
      const fight = dummy2.method("GetComponent").overload("System.Type").invoke(image2.class("App.Player.FightSystem.AdvancedFightController").type.object);
      fight.field("isPlayer").value = false;
      const zone = dummy2.method("GetComponentInChildren").overload("System.Type", "System.Boolean").invoke(image2.class("App.Util.AttackZone").type.object, true);
      const tags = zone.field("targetTags").value;
      if (debug) console.log("your tag: " + player2.method("get_tag").invoke().content + ", copied targets: " + Array.from(tags, (tag) => tag.content).join(", "));
      zone.field("targetTags").value = Il2Cpp.array(
        Il2Cpp.corlib.class("System.String"),
        [player2.method("get_tag").invoke()]
      );
      transform.method("SetParent").overload("UnityEngine.Transform").invoke(new Il2Cpp.Object(NULL));
      transform.method("set_position").invoke(position);
      destroyNow.invoke(holder);
      const health = dummy2.method("GetComponent").overload("System.Type").invoke(image2.class("App.Util.Health").type.object);
      if (health.method("GetCurrentHealth").invoke() <= 0) {
        health.field("currentHealth").value = health.field("maxHealth").value;
        console.log("new dummy was already dead, refilled its health");
      }
      console.log("dummy spawned (" + (fighters.size + 1) + " alive)");
      if (npcLayer === null) {
        const controls = unity2.class("UnityEngine.Resources").method("FindObjectsOfTypeAll").overload("System.Type").invoke(image2.class("App.Player.CharacterControl").type.object);
        const npc = Array.from(controls).find((c) => nameOf2(c).includes("AICharacter"));
        if (npc) npcLayer = npc.method("get_gameObject").invoke().method("get_layer").invoke();
      }
      if (npcLayer !== null) {
        if (debug) console.log("layer: yours " + player2.method("get_gameObject").invoke().method("get_layer").invoke() + ", NPC " + npcLayer);
        dummy2.method("set_layer").invoke(npcLayer);
      } else if (debug) {
        console.log("no NPC found, layer not changed");
      }
      const control = dummy2.method("GetComponent").overload("System.Type").invoke(image2.class("App.Player.CharacterControl").type.object);
      if (debug) for (const name2 of ["animatorHandler", "energy", "meleeWeaponController", "swimController"]) {
        console.log(name2 + (control.field(name2).value.isNull() ? " missing" : " ok"));
      }
      return {
        fighter: fight,
        attackZone: zone,
        owner: null,
        punchUntil: 0,
        busy: false,
        downSince: 0,
        dead: false,
        beingHit: false,
        strikeAt: 0,
        castUntil: 0
      };
    }
    const dummyHealth = (dummy2) => dummy2.method("GetComponent").overload("System.Type").invoke(image2.class("App.Util.Health").type.object).method("GetCurrentHealth").invoke();
    const fireOf = (dummy2) => dummy2.method("GetComponent").overload("System.Type").invoke(image2.class("App.Player.SkeletonEffect.HumanFireManager").type.object);
    const componentOf = (object, className) => object.method("GetComponent").overload("System.Type").invoke(image2.class(className).type.object);
    function beamAbility() {
      const all = unity2.class("UnityEngine.Resources").method("FindObjectsOfTypeAll").overload("System.Type").invoke(image2.class("App.Abilities.Beams.AbilityBeam").type.object);
      for (const ability of all) return ability;
      return null;
    }
    function cast(state) {
      if (beamAbility() === null) return console.log("use your beam once first");
      state.strikeAt = Date.now() + 300;
      state.castUntil = Date.now() + 1500;
    }
    function showBeam(dummy2) {
      const source = beamAbility().field("controlledObject").value;
      if (source.isNull()) return console.log("no beam object");
      const from = dummy2.method("get_transform").invoke().method("get_position").invoke();
      const to = victim.method("get_transform").invoke().method("get_position").invoke();
      from.field("y").value += 1.3;
      const aim = dummy2.method("get_transform").invoke().method("get_position").invoke();
      for (const axis of ["x", "y", "z"]) aim.field(axis).value = to.field(axis).value - from.field(axis).value;
      aim.field("y").value += 1;
      const rotation = unity2.class("UnityEngine.Quaternion").method("LookRotation").overload("UnityEngine.Vector3").invoke(aim);
      const beam = UObject2.method("Instantiate").overload("UnityEngine.Object", "UnityEngine.Vector3", "UnityEngine.Quaternion").invoke(source, from, rotation);
      beam.method("SetActive").invoke(true);
      UObject2.method("Destroy").overload("UnityEngine.Object", "System.Single").invoke(beam, 1);
      console.log("beam: " + nameOf2(source) + " [" + Array.from(beam.method("GetComponentsInChildren").overload("System.Type", "System.Boolean").invoke(componentType2, true), (c) => c.class.name).join(", ") + "]");
    }
    function strike(dummy2) {
      try {
        showBeam(dummy2);
      } catch (e) {
        console.log("beam: " + e);
      }
      const burn = componentOf(victim, "App.Player.SkeletonEffect.HumanFireManager");
      const attacker = dummy2.method("get_gameObject").invoke();
      burn.method("StartElectricity").invoke(attacker, 10);
      burn.method("StartFire").invoke(attacker, false);
    }
    const vec = (v) => ({ x: v.field("x").value, y: v.field("y").value, z: v.field("z").value });
    const positionOf2 = (object) => object.method("get_transform").invoke().method("get_position").invoke();
    function vector(dummy2, x, y, z) {
      const v = positionOf2(dummy2);
      v.field("x").value = x;
      v.field("y").value = y;
      v.field("z").value = z;
      return v;
    }
    function findPath(from, to) {
      try {
        const ai = Il2Cpp.domain.assembly("UnityEngine.AIModule").image;
        const path = ai.class("UnityEngine.AI.NavMeshPath").alloc();
        path.method(".ctor").invoke();
        const found = ai.class("UnityEngine.AI.NavMesh").method("CalculatePath").overload("UnityEngine.Vector3", "UnityEngine.Vector3", "System.Int32", "UnityEngine.AI.NavMeshPath").invoke(from, to, -1, path);
        return found ? Array.from(path.method("get_corners").invoke(), vec).slice(1) : [];
      } catch (e) {
        console.log("path: " + e);
        return [];
      }
    }
    function upkeep(state) {
      const dummy2 = state.fighter;
      const hit = dummy2.method("GetComponent").overload("System.Type").invoke(image2.class("App.Player.FightSystem.HitHandler").type.object);
      if (dummyHealth(dummy2) > 0 && Date.now() >= state.castUntil && (hit.method("Running").invoke() || hit.method("RunningKinematic").invoke())) {
        if (!state.beingHit) {
          state.beingHit = true;
          console.log("dummy is being hit");
          if (dummy2.method("Running").invoke()) dummy2.method("Stop").invoke();
        }
        state.punchUntil = 0;
        return true;
      }
      state.beingHit = false;
      const ragdoll = dummy2.method("GetComponent").overload("System.Type").invoke(image2.class("App.Player.RagdollHelper").type.object);
      if (dummyHealth(dummy2) <= 0) {
        if (!state.dead) {
          state.dead = true;
          console.log("dummy died");
          ragdoll.method("set_Ragdolled").invoke(true);
          UObject2.method("Destroy").overload("UnityEngine.Object", "System.Single").invoke(dummy2.method("get_gameObject").invoke(), 3);
          fighters.delete(state);
        }
        return true;
      }
      const fire2 = fireOf(dummy2);
      const zapped = fire2.method("IsElectrified").invoke();
      if (ragdoll.method("get_Ragdolled").invoke()) {
        if (state.downSince === 0) state.downSince = Date.now();
        if (Date.now() - state.downSince >= 3e3 && !zapped) {
          console.log("getting up");
          ragdoll.method("set_Ragdolled").invoke(false);
          state.downSince = Date.now();
        }
        return true;
      }
      state.downSince = 0;
      if (ragdoll.method("get_StandingUp").invoke()) return true;
      if (zapped) {
        console.log("dummy is electrified");
        ragdoll.method("set_Ragdolled").invoke(true);
        return true;
      }
      if (state.strikeAt !== 0 && Date.now() >= state.strikeAt) {
        state.strikeAt = 0;
        strike(dummy2);
      }
      return Date.now() < state.castUntil;
    }
    function removeFighter(state) {
      if (!fighters.has(state)) return;
      fighters.delete(state);
      try {
        UObject2.method("Destroy").overload("UnityEngine.Object").invoke(state.fighter.method("get_gameObject").invoke());
      } catch (e) {
        console.log("dummy: " + e);
      }
    }
    function actorFor(state) {
      const mine = state.fighter;
      const alive = () => fighters.has(state);
      const ready = () => alive() && !state.busy;
      return {
        alive,
        busy: () => state.busy,
        position: () => alive() ? vec(positionOf2(mine)) : null,
        health: () => alive() ? dummyHealth(mine) : 0,
        path(to) {
          return alive() ? findPath(positionOf2(mine), vector(mine, to.x, to.y, to.z)) : [];
        },
        // walks towards a point; move(null) stands still
        move(to, { jump = false, sprint = false } = {}) {
          if (!ready()) return;
          const here = vec(positionOf2(mine));
          let x = to ? to.x - here.x : 0, z = to ? to.z - here.z : 0;
          const length = Math.hypot(x, z) || 1;
          if (to && mine.method("Running").invoke()) mine.method("Stop").invoke();
          componentOf(mine, "App.Player.CharacterControl").method("Move").invoke(vector(mine, x / length, 0, z / length), sprint, false, jump, vector(mine, 0, 0, 0), -1);
        },
        face(to) {
          if (!ready()) return;
          const here = vec(positionOf2(mine));
          const x = to.x - here.x, z = to.z - here.z, length = Math.hypot(x, z) || 1;
          mine.method("get_transform").invoke().method("set_forward").invoke(vector(mine, x / length, 0, z / length));
        },
        punch() {
          if (!ready()) return;
          state.punchUntil = Date.now() + 1e3;
          mine.method("Run").invoke();
          mine.method("RunRandomMovement").invoke(false);
        },
        beam() {
          if (ready()) cast(state);
        },
        remove() {
          if (alive()) removeFighter(state);
        }
      };
    }
    let home2 = null;
    function enter(player2) {
      const key = player2.handle.toString();
      if (key !== home2) fighters.clear();
      home2 = key;
    }
    return {
      // replace: remove this owner's earlier dummies first, so the Dummy mod
      // still gets one at a time while an army mod can keep spawning more
      spawn(player2, replace = true, owner = null) {
        enter(player2);
        if (replace) {
          for (const state2 of Array.from(fighters)) {
            if (state2.owner === owner) removeFighter(state2);
          }
        }
        victim = player2;
        const state = spawnDummy(player2);
        state.owner = owner;
        fighters.add(state);
        return actorFor(state);
      },
      // called on every frame of the player
      tick(player2) {
        enter(player2);
        if (!fighters.size) return;
        victim = player2;
        for (const state of Array.from(fighters)) {
          try {
            state.busy = upkeep(state);
            if (!state.busy && Date.now() < state.punchUntil) state.fighter.method("Run").invoke();
          } catch (e) {
            console.log("dummy: " + e);
            fighters.delete(state);
          }
        }
      }
    };
  }

  // src/events.js
  var hooked = /* @__PURE__ */ new Set();
  var eventHooks = /* @__PURE__ */ new Set();
  var listeners = {};
  var queue = [];
  var player = null;
  var inWorld = false;
  var jumpQueued = false;
  var dummy;
  function emit(event, data = {}) {
    let blocked = false;
    data.block = () => {
      blocked = true;
    };
    for (const fn of listeners[event] ?? []) {
      try {
        fn(data);
      } catch (e) {
        console.log(event + ": " + e);
        if (event === "tick") listeners[event].delete(fn);
      }
    }
    return !blocked;
  }
  function eventHook(className, method, body) {
    const key = className + "." + method;
    if (eventHooks.has(key)) return;
    if (hooked.has(key)) throw new Error(key + " is taken by a game.hook");
    image.class(className).method(method).implementation = function(...args) {
      const original = () => this.method(method, args.length).invoke(...args);
      return body(this, args, original);
    };
    hooked.add(key);
    eventHooks.add(key);
  }
  function toggleHook(className, method, event, from) {
    let last = 0, allowed = true;
    eventHook(className, method, (self, args, original) => {
      if (!isPlayer(self) || self.method("Running").invoke() !== from) return original();
      if (event !== "vehicleOn" || Date.now() - last > 500) allowed = emit(event);
      last = Date.now();
      if (allowed) return original();
    });
  }
  var dying = /* @__PURE__ */ new Set();
  var hearsNpcs = () => listeners.npcHurt?.size || listeners.npcDie?.size;
  function watchDeath(health, data, original) {
    const key = health.handle.toString();
    if (dying.has(key)) return original();
    dying.add(key);
    let result;
    try {
      result = original();
    } finally {
      dying.delete(key);
    }
    if (health.method("Dead").invoke()) emit("npcDie", data);
    return result;
  }
  function npcData(health, attacker, amount) {
    const by = !attacker.isNull() ? nameOf(attacker) : playerBeam ? PLAYER : "";
    return { entity: entityFor(health), amount, attacker: by, byPlayer: by === PLAYER };
  }
  var playerBeam = false;
  function hookHealth() {
    for (const beam of ["LaserBeam", "LifeDrainBeam"]) {
      eventHook(beam, "OnTriggerStay", (self, args, original) => {
        const owner = self.field("<Owner>k__BackingField").value;
        playerBeam = !owner.isNull() && owner.class.name === "PlayerAgent";
        try {
          return original();
        } finally {
          playerBeam = false;
        }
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
      if (data.amount >= self.field("currentHealth").value && !emit("die", { amount: data.amount, attacker: data.attacker })) return;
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
    let held2 = false, allowed = true;
    eventHook("App.Player.CharacterControl", "Move", (self, args, original) => {
      if (!isPlayer(self)) return original();
      filterMove(args[0]);
      if (jumpQueued) {
        args[3] = true;
        jumpQueued = false;
      }
      if (args[3] && !held2) allowed = emit("jump");
      held2 = args[3];
      if (!allowed) args[3] = false;
      return original();
    });
  }
  var swimming = false;
  function hookSwim() {
    const swim = "App.Player.SwimController";
    eventHook(swim, "OnStartSwim", (self, args, original) => {
      if (isPlayer(self) && !swimming) {
        if (!emit("swimStart")) return;
        swimming = true;
      }
      return original();
    });
    eventHook(swim, "OnEndSwim", (self, args, original) => {
      if (isPlayer(self) && swimming) {
        if (!emit("swimEnd")) return;
        swimming = false;
      }
      return original();
    });
  }
  var FLY = "App.Player.FlyController";
  var CLIMB = "App.Player.ClimbController";
  var VEHICLE = "App.Player.AbstractVehicleDriver";
  var FIGHT = "App.Player.FightSystem.AdvancedFightController";
  var SHOT = "App.Player.ShotController";
  var TORNADO = "App.Abilities.Tornado.Tornado";
  var simple = (className, method, event) => () => eventHook(className, method, (self, args, original) => {
    if (!isPlayer(self) || emit(event)) return original();
  });
  function hookEnd() {
    hookTick();
    eventHook("App.Player.PlayerController", "OnDestroy", (self, args, original) => {
      if (isPlayer(self) && inWorld) {
        inWorld = false;
        player = null;
        emit("end");
      }
      return original();
    });
  }
  var events = {
    start: () => hookEnd(),
    // needs the end too, so it can fire again
    end: hookEnd,
    tick: () => hookTick(),
    hurt: hookHealth,
    die: hookHealth,
    npcHurt: hookHealth,
    npcDie: hookHealth,
    // cannot be blocked
    jump: hookJump,
    move: hookJump,
    // the same method carries both
    joystick: () => hookTick(),
    look: () => hookTick(),
    click: () => {
    },
    // the menu already hooks every button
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
      if (emit("tornado")) return original();
    })
  };
  var sceneName = () => unity.class("UnityEngine.SceneManagement.SceneManager").method("GetActiveScene").invoke().method("get_name").invoke().content;
  function hookTick() {
    eventHook("App.Player.PlayerController", "Update", (self, args, original) => {
      if (isPlayer(self)) {
        player = self;
        const scene = inWorld ? null : sceneName();
        if (!inWorld && scene !== "Menu") {
          inWorld = true;
          emit("start", { scene });
        }
        for (const job of queue.splice(0)) {
          try {
            job();
          } catch (e) {
            console.log("call: " + e);
          }
        }
        dummy.tick(self);
        if (listeners.tick?.size) {
          const at = self.method("get_transform").invoke().method("get_position").invoke();
          const health = self.method("GetComponent").overload("System.Type").invoke(image.class("App.Util.Health").type.object);
          emit("tick", { player: {
            position: { x: at.field("x").value, y: at.field("y").value, z: at.field("z").value },
            dead: health.method("Dead").invoke()
          } });
        }
        selectionTick();
        guiTick();
        cameraTick();
      }
      return original();
    });
  }
  function initEvents() {
    dummy = makeDummy(image, unity);
  }
  function queueJump() {
    jumpQueued = true;
  }

  // src/buttons.js
  var menuDrags = /* @__PURE__ */ new Map();
  var buttons = [];
  var openSettings = /* @__PURE__ */ new Set();
  var layer = null;
  var template = null;
  function makeLayer(shop) {
    const GameObject = unity.class("UnityEngine.GameObject");
    const root = GameObject.alloc();
    root.method(".ctor").overload("System.String").invoke(Il2Cpp.string("HSTButtons"));
    const add = (klass) => root.method("AddComponent").overload("System.Type").invoke(klass.type.object);
    const canvas = add(Il2Cpp.domain.assembly("UnityEngine.UIModule").image.class("UnityEngine.Canvas"));
    canvas.method("set_renderMode").invoke(0);
    canvas.method("set_sortingOrder").invoke(100);
    const scaler = add(ui.class("UnityEngine.UI.CanvasScaler"));
    scaler.method("set_uiScaleMode").invoke(1);
    const size = scaler.method("get_referenceResolution").invoke();
    size.field("x").value = 1280;
    size.field("y").value = 720;
    scaler.method("set_referenceResolution").invoke(size);
    scaler.method("set_matchWidthOrHeight").invoke(0.5);
    add(ui.class("UnityEngine.UI.GraphicRaycaster"));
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
  function styleLabel(view, value) {
    const text = view.method("GetComponentInChildren").overload("System.Type", "System.Boolean").invoke(textType, true);
    if (text.isNull()) return console.log("button " + value + ": no label");
    const rect = text.method("get_transform").invoke();
    for (const part of getComponents(rect)) {
      if (part.class.name === "LocalizedText") destroy.invoke(part);
    }
    for (const [prop, x, y] of [["anchorMin", 0, 0], ["anchorMax", 1, 1], ["sizeDelta", -12, -6], ["anchoredPosition", 0, 0]]) {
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
    text.method("set_alignment").invoke(4);
    text.method("set_horizontalOverflow").invoke(0);
    text.method("set_verticalOverflow").invoke(0);
  }
  function renderButtons() {
    if (template === null) return;
    const counts = { top: 0, float: 0, settings: 0, screen: 0 };
    for (const button of buttons) {
      const i = counts[button.place]++;
      const fresh = !button.view;
      if (fresh) {
        button.view = instantiate.invoke(template, layer);
        show(button.view.method("get_transform").invoke(), true);
        styleLabel(button.view, button.label);
        if (button.place === "float") {
          button.drag = button.view.method("get_gameObject").invoke().method("AddComponent").overload("System.Type").invoke(ui.class("UnityEngine.UI.ScrollRect").type.object).handle.toString();
        }
      }
      const transform = button.view.method("get_transform").invoke();
      if (button.place === "settings") show(transform, openSettings.size > 0);
      if (button.place === "float" && !fresh) continue;
      const [anchor, position] = {
        // rows of 4 at the top middle, away from the joystick
        top: [[0.5, 1], [(i % 4 - 1.5) * 160, -10 - Math.floor(i / 4) * 62]],
        float: [[1, 0.5], [-90, 120 - i * 62]],
        settings: [[0, 0.5], [90, 180 - i * 62]],
        screen: [[0.5, 0.5], [button.x, button.y]]
      }[button.place];
      const values = {
        anchorMin: anchor,
        anchorMax: anchor,
        pivot: [0.5, 0.5],
        sizeDelta: [button.place === "screen" ? 360 : 150, 55],
        anchoredPosition: position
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
  function removeButton(button) {
    const i = buttons.indexOf(button);
    if (i < 0) return;
    buttons.splice(i, 1);
    if (button.view) destroy.invoke(gameObject(button.view.method("get_transform").invoke()));
    queue.push(renderButtons);
  }
  function initButtons() {
    ui.class("UnityEngine.UI.ScrollRect").method("OnDrag").implementation = function(eventData) {
      const key = this.handle.toString();
      const view = menuDrags.get(key) ?? buttons.find((b) => b.drag === key)?.view;
      if (!view) return this.method("OnDrag").invoke(eventData);
      const transform = view.method("get_transform").invoke();
      const finger = eventData.method("get_position").invoke();
      const position = transform.method("get_position").invoke();
      for (const axis of ["x", "y"]) position.field(axis).value = finger.field(axis).value;
      transform.method("set_position").invoke(position);
    };
    for (const screen of ["OptionsView", "PauseView"]) {
      for (const [method, open] of [["OnShow", true], ["OnHide", false]]) {
        image.class("App.GUI.MVC.Views." + screen).method(method).implementation = function(flag) {
          this.method(method).invoke(flag);
          if (open) openSettings.add(screen);
          else openSettings.delete(screen);
          try {
            renderButtons();
          } catch (e) {
            console.log("buttons: " + e);
          }
        };
      }
    }
  }

  // src/select.js
  var picking = null;
  var selected = null;
  var box = null;
  var healthText = null;
  var shown = "";
  function clearSelection() {
    picking = null;
    selected = null;
    if (box !== null) box.method("SetActive").invoke(false);
  }
  var camera = () => unity.class("UnityEngine.Camera").method("get_main").invoke();
  function onScreen(view, health, up) {
    const point = health.method("get_transform").invoke().method("get_position").invoke();
    point.field("y").value += up;
    const spot = view.method("WorldToScreenPoint").overload("UnityEngine.Vector3").invoke(point);
    return { x: spot.field("x").value, y: spot.field("y").value, depth: spot.field("z").value };
  }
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
  function drawBox() {
    const view = camera();
    const feet = onScreen(view, selected, 0), head = onScreen(view, selected, 2);
    if (box === null) {
      box = unity.class("UnityEngine.GameObject").alloc();
      box.method(".ctor").overload("System.String").invoke(Il2Cpp.string("HSTSelection"));
      const paint = box.method("AddComponent").overload("System.Type").invoke(ui.class("UnityEngine.UI.Image").type.object);
      box.method("get_transform").invoke().method("SetParent").overload("UnityEngine.Transform", "System.Boolean").invoke(layer, false);
      const color = unity.class("UnityEngine.Color").alloc().unbox();
      for (const [channel, v] of [["r", 0.1], ["g", 0.5], ["b", 1], ["a", 0.4]]) color.field(channel).value = v;
      paint.method("set_color").invoke(color);
      paint.method("set_raycastTarget").invoke(false);
      const label = unity.class("UnityEngine.GameObject").alloc();
      label.method(".ctor").overload("System.String").invoke(Il2Cpp.string("Health"));
      healthText = label.method("AddComponent").overload("System.Type").invoke(ui.class("UnityEngine.UI.Text").type.object);
      const rect = label.method("get_transform").invoke();
      rect.method("SetParent").overload("UnityEngine.Transform", "System.Boolean").invoke(box.method("get_transform").invoke(), false);
      for (const [prop, x, y] of [
        ["anchorMin", 0.5, 1],
        ["anchorMax", 0.5, 1],
        ["sizeDelta", 240, 36],
        ["anchoredPosition", 0, 22]
      ]) {
        const v = rect.method("get_" + prop).invoke();
        v.field("x").value = x;
        v.field("y").value = y;
        rect.method("set_" + prop).invoke(v);
      }
      const sample = template.method("GetComponentInChildren").overload("System.Type", "System.Boolean").invoke(textType, true);
      healthText.method("set_font").invoke(sample.method("get_font").invoke());
      healthText.method("set_fontSize").invoke(28);
      healthText.method("set_alignment").invoke(4);
      healthText.method("set_raycastTarget").invoke(false);
      const white = unity.class("UnityEngine.Color").alloc().unbox();
      for (const channel of ["r", "g", "b", "a"]) white.field(channel).value = 1;
      healthText.method("set_color").invoke(white);
    }
    box.method("SetActive").invoke(feet.depth > 0);
    const value = Math.ceil(selected.field("currentHealth").value) + " / " + Math.ceil(selected.field("maxHealth").value) + " HP";
    if (value !== shown) healthText.method("set_text").invoke(Il2Cpp.string(shown = value));
    const transform = box.method("get_transform").invoke();
    const position = transform.method("get_position").invoke();
    position.field("x").value = (feet.x + head.x) / 2;
    position.field("y").value = (feet.y + head.y) / 2;
    transform.method("set_position").invoke(position);
    const scale = layer.method("GetComponent").overload("System.Type").invoke(
      Il2Cpp.domain.assembly("UnityEngine.UIModule").image.class("UnityEngine.Canvas").type.object
    ).method("get_scaleFactor").invoke();
    const height = Math.max(Math.abs(head.y - feet.y), 30) / scale;
    const size = transform.method("get_sizeDelta").invoke();
    size.field("x").value = height * 0.6;
    size.field("y").value = height;
    transform.method("set_sizeDelta").invoke(size);
  }
  function selectionTick() {
    try {
      if (picking !== null) {
        const input = Il2Cpp.domain.assembly("UnityEngine.InputLegacyModule").image.class("UnityEngine.Input");
        if (!input.method("GetMouseButtonDown").invoke(0)) return;
        const finger = input.method("get_mousePosition").invoke();
        const health = entityAt(camera(), finger.field("x").value, finger.field("y").value);
        if (health === null) return;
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
  function startPicking(fn) {
    picking = fn;
  }

  // src/camera.js
  var Camera;
  var held = {};
  var seen = null;
  var normalFov = null;
  var home = {};
  var local = { position: ["get_localPosition", "set_localPosition"], rotation: ["get_localEulerAngles", "set_localEulerAngles"] };
  function initCamera() {
    Camera = unity.class("UnityEngine.Camera");
  }
  var transformOf = (view) => view.method("get_transform").invoke();
  var read = (view, property) => {
    const v = transformOf(view).method(property).invoke();
    return { x: v.field("x").value, y: v.field("y").value, z: v.field("z").value };
  };
  function write(view, getter, setter, value) {
    const transform = transformOf(view);
    const v = transform.method(getter).invoke();
    for (const axis of ["x", "y", "z"]) v.field(axis).value = value[axis];
    transform.method(setter).invoke(v);
  }
  function apply() {
    if (!held.fov && !held.position && !held.rotation) return;
    const view = camera();
    if (view.isNull()) return;
    if (held.fov) view.method("set_fieldOfView").invoke(held.fov.value);
    for (const key of ["position", "rotation"]) {
      if (held[key] && !home[key]) home[key] = read(view, local[key][0]);
    }
    if (held.position) write(view, "get_position", "set_position", held.position.value);
    if (held.rotation) write(view, "get_eulerAngles", "set_eulerAngles", held.rotation.value);
  }
  var hooked2 = false;
  function hookRender() {
    if (hooked2) return;
    const canvas = Il2Cpp.domain.assembly("UnityEngine.UIModule").image.class("UnityEngine.Canvas");
    canvas.method("SendWillRenderCanvases").implementation = function() {
      this.method("SendWillRenderCanvases").invoke();
      try {
        apply();
      } catch (e) {
        console.log("camera: " + e);
      }
    };
    hooked2 = true;
    console.log("camera: writing before render");
  }
  function cameraTick() {
    if (!held.fov && !held.position && !held.rotation) return;
    try {
      const view = camera();
      if (view.isNull()) return;
      const handle = view.handle.toString();
      if (handle !== seen) {
        seen = handle;
        delete home.position;
        delete home.rotation;
        normalFov = view.method("get_fieldOfView").invoke();
        hookRender();
      }
    } catch (e) {
      console.log("camera: " + e);
      for (const key of Object.keys(held)) delete held[key];
    }
  }
  function makeCamera() {
    const owner = {};
    const set = (key, value) => {
      if (key !== "fov" && ![value?.x, value?.y, value?.z].every(Number.isFinite)) throw new Error("camera " + key + " needs { x, y, z }");
      if (key === "fov" && !(value > 0 && value < 180)) throw new Error("camera fov must be between 0 and 180");
      if (key === "fov" && normalFov === null) normalFov = camera().method("get_fieldOfView").invoke();
      held[key] = { value: key === "fov" ? value : { x: value.x, y: value.y, z: value.z }, owner };
    };
    return {
      get fov() {
        return camera().method("get_fieldOfView").invoke();
      },
      set fov(value) {
        set("fov", value);
      },
      get position() {
        return read(camera(), "get_position");
      },
      set position(value) {
        set("position", value);
      },
      get rotation() {
        return read(camera(), "get_eulerAngles");
      },
      set rotation(value) {
        set("rotation", value);
      },
      reset() {
        for (const key of Object.keys(held)) {
          if (held[key].owner !== owner) continue;
          delete held[key];
          if (home[key] && !camera().isNull()) {
            write(camera(), ...local[key], home[key]);
            delete home[key];
          }
          if (key === "fov" && normalFov !== null && !camera().isNull()) {
            camera().method("set_fieldOfView").invoke(normalFov);
          }
        }
      }
    };
  }

  // src/ads.js
  var CHECKS = /^(isInterstitialReady|isRewardedVideoAvailable)$/i;
  function blockAdChecks() {
    let blocked = 0;
    for (const assembly of Il2Cpp.domain.assemblies) {
      for (const klass of assembly.image.classes) {
        if (!/ironsource/i.test(klass.name)) continue;
        for (const method of klass.methods) {
          if (!CHECKS.test(method.name) || method.returnType.name !== "System.Boolean") continue;
          try {
            method.implementation = () => false;
            blocked++;
            console.log("ads: blocked " + klass.name + "." + method.name);
          } catch (e) {
            console.log("ads: " + method.name + ": " + e);
          }
        }
      }
    }
    if (blocked === 0) console.log("ads: no ready checks found");
  }

  // src/actions.js
  function parts(className) {
    const list = player.method("GetComponents").overload("System.Type").invoke(image.class(className).type.object);
    return Array.from(list);
  }
  var on = (className, method, ...args) => {
    for (const part of parts(className)) part.method(method, args.length).invoke(...args);
  };
  function fire(times) {
    events.shot();
    let left = times;
    const end = Date.now() + times * 2e3;
    const set = listeners.shot ??= /* @__PURE__ */ new Set();
    const count = () => {
      left--;
    };
    set.add(count);
    const press = () => {
      if (left <= 0 || Date.now() > end) return set.delete(count);
      for (const gun of parts(SHOT)) {
        if (!gun.method("Running").invoke()) gun.method("Run").invoke();
        gun.method("Control").invoke(true, true);
      }
      queue.push(press);
    };
    press();
  }
  var calls = {
    hurt: (amount = 10) => on("App.Util.Health", "ApplyDamage", amount, 0, none()),
    die: () => on("App.Util.Health", "Kill", 0, none()),
    jump: () => {
      queueJump();
    },
    flyStart: () => on(FLY, "Run"),
    flyStop: () => on(FLY, "Stop"),
    climbStart: () => on(CLIMB, "Run"),
    climbStop: () => on(CLIMB, "Stop"),
    vehicleOn: () => {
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
    punch: () => {
      on(FIGHT, "Run");
      on(FIGHT, "Control", true, true, false);
    },
    shot: (times = 1) => fire(times),
    tornado: () => {
      for (const t of findAll.invoke(image.class(TORNADO).type.object)) return t.method("Activate").invoke();
    }
  };
  var npcTypes = ["civil", "police", "rescuer"];
  var kinds = [
    "common",
    "sport",
    "police",
    "taxi",
    "ambulance",
    "firetruck",
    "garbage",
    "motorbike",
    "skateboard",
    "bicycle",
    "gyroboard",
    "tank",
    "tankAI",
    "mech",
    "mechAI",
    "airplane",
    "airplaneAI",
    "special",
    "helicopter"
  ];
  function inFront() {
    const transform = player.method("get_transform").invoke();
    const position = transform.method("get_position").invoke();
    const forward = transform.method("get_forward").invoke();
    for (const axis of ["x", "z"]) position.field(axis).value += forward.field(axis).value * 6;
    return position;
  }
  var spawns = {
    dummy([fn, undos, options, owner]) {
      const actor = dummy.spawn(player, options?.replace !== false, owner);
      undos.push(actor.remove);
      fn(actor);
    },
    npc(type) {
      const spawner = manager("App.Spawn.HumanSpawner");
      const spawn = spawner.class.methods.find((m) => m.name === "Spawn" && m.parameters[0].type.name.endsWith("EnemyType"));
      spawner.method("Spawn").overload(...spawn.parameters.map((p) => p.type.name)).invoke(npcTypes.indexOf(type), inFront(), true, true, none());
    },
    vehicle(what) {
      const prefabs = manager("App.Prefabs.PrefabsManager");
      const kind = kinds.indexOf(what);
      const prefab = kind >= 0 ? prefabs.method("GetRandomVehicle").invoke(kind) : prefabs.method("GetVehicle").overload("System.String").invoke(Il2Cpp.string(what));
      if (prefab.isNull()) return console.log("no vehicle " + what);
      manager("App.Spawn.VehicleSpawner").method("SpawnVehicle").invoke(inFront(), prefab);
    }
  };
  function vehicleList(kind) {
    const items = manager("App.Settings.VehicleSettings").method("get_Item").overload("App.Settings.VehicleCategory").invoke(kinds.indexOf(kind));
    return Array.from(items, (item) => ({
      id: item.method("get_ID").invoke().content,
      name: item.method("get_Name").invoke().content
    }));
  }

  // src/screen.js
  var panel = null;
  function closeScreen() {
    if (panel === null) return;
    for (const button of panel.buttons) removeButton(button);
    destroy.invoke(panel.object);
    panel = null;
  }
  function openScreen(title, options, body) {
    if (layer === null) return console.log("screen: open the main menu first");
    closeScreen();
    const GameObject = unity.class("UnityEngine.GameObject");
    const create = (label, parent, type) => {
      const object2 = GameObject.alloc();
      object2.method(".ctor").overload("System.String").invoke(Il2Cpp.string(label));
      const part = object2.method("AddComponent").overload("System.Type").invoke(ui.class(type).type.object);
      object2.method("get_transform").invoke().method("SetParent").overload("UnityEngine.Transform", "System.Boolean").invoke(parent, false);
      return [object2, part];
    };
    const place = (object2, width2, height2, y, x = 0) => {
      const transform = object2.method("get_transform").invoke();
      for (const [prop, a, b] of [["sizeDelta", width2, height2], ["anchoredPosition", x, y]]) {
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
    const rows = options.length + 1;
    const lines = body ? body.split("\n").reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 45)), 0) : 0;
    const bodyHeight = Math.min(450, lines * 34);
    const width = body ? 700 : 420;
    const height = 90 + rows * 65 + bodyHeight;
    const [object, background] = create("HSTScreen", layer, "UnityEngine.UI.Image");
    const side = selected === null ? 0 : 380;
    place(object, width, height, 0, side);
    paint(background, 0, 0.85);
    const [heading, text] = create("Title", object.method("get_transform").invoke(), "UnityEngine.UI.Text");
    place(heading, 400, 50, height / 2 - 40);
    const sample = template.method("GetComponentInChildren").overload("System.Type", "System.Boolean").invoke(textType, true);
    text.method("set_font").invoke(sample.method("get_font").invoke());
    text.method("set_fontSize").invoke(32);
    text.method("set_alignment").invoke(4);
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
      content.method("set_horizontalOverflow").invoke(0);
      content.method("set_text").invoke(Il2Cpp.string(body));
      paint(content, 1, 1);
    }
    const added = [...options, ["Close", () => {
    }]].map(([label, fn], i) => ({
      label,
      place: "screen",
      x: side,
      y: height / 2 - 105 - bodyHeight - i * 65,
      fn: () => {
        if (fn() !== true) {
          closeScreen();
          clearSelection();
        }
      }
    }));
    panel = { object, buttons: added };
    buttons.push(...added);
    renderButtons();
  }

  // src/files.js
  var ID = /^\w+(\.\w+)+$/;
  var SEMVER = /^\d+\.\d+\.\d+$/;
  function older(a, b) {
    const x = a.split(".").map(Number), y = b.split(".").map(Number);
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i];
    return false;
  }
  function problemWith({ id, minVersion, dependencies }) {
    if (typeof id !== "string" || !ID.test(id)) return "needs update: missing or bad id";
    if (typeof minVersion !== "string" || !SEMVER.test(minVersion)) return "needs update: missing or bad minVersion";
    if (!Array.isArray(dependencies) || !dependencies.every((d) => typeof d === "string" && ID.test(d))) {
      return "needs update: missing or bad dependencies";
    }
    if (older(VERSION, minVersion)) return "needs HSTLoader " + minVersion;
    return null;
  }
  var MODS = "/sdcard/HSTLoader/mods";
  var libc = (fn, ret, args) => new NativeFunction(Module.getGlobalExportByName(fn), ret, args);
  var mkdir = libc("mkdir", "int", ["pointer", "int"]);
  var opendir = libc("opendir", "pointer", ["pointer"]);
  var readdir = libc("readdir", "pointer", ["pointer"]);
  var closedir = libc("closedir", "int", ["pointer"]);
  var system = libc("system", "int", ["pointer"]);
  var sh = (command) => system(Memory.allocUtf8String(command));
  function loadMod(file) {
    if (!/^[\w +.-]+\.hstmod$/.test(file) || file.startsWith(".")) return { name: file + " (bad name)" };
    const folder = MODS + "/" + file.slice(0, -".hstmod".length);
    try {
      const status2 = sh(`unzip -o -q '${MODS}/${file}' -d '${folder}'`);
      if (status2 !== 0) throw new Error("unzip failed, status " + status2);
      const manifest = JSON.parse(File.readAllText(folder + "/manifest.json"));
      return {
        file,
        folder,
        id: manifest.id,
        dependencies: manifest.dependencies,
        problem: problemWith(manifest),
        name: (manifest.name || file) + (manifest.version ? " " + manifest.version : ""),
        maker: manifest.maker,
        description: manifest.description,
        icon: folder + "/" + (manifest.icon || "icon.png")
      };
    } catch (e) {
      console.log(file + ": " + e);
      return { name: file + " (error)" };
    }
  }
  function listMods() {
    for (const path of ["/sdcard/HSTLoader", MODS]) mkdir(Memory.allocUtf8String(path), 509);
    const dir = opendir(Memory.allocUtf8String(MODS));
    if (dir.isNull()) {
      return [{ name: "No folder access" }];
    }
    const files = [];
    let entry;
    while (!(entry = readdir(dir)).isNull()) {
      const file = entry.add(19).readUtf8String();
      if (file.endsWith(".hstmod")) files.push(file);
    }
    closedir(dir);
    return files.length ? files.sort().map(loadMod) : [{ name: "No mods" }];
  }

  // src/quests.js
  function questList() {
    const questManager = manager("App.Quests.QuestManager");
    const current = questManager.method("get_CurrentQuest").invoke();
    const activeID = current.isNull() ? null : current.method("get_QuestID").invoke().content;
    const found = /* @__PURE__ */ new Map();
    for (const quest of findAll.invoke(image.class("App.Quests.Quest").type.object)) {
      try {
        const id = quest.method("get_QuestID").invoke();
        if (id.isNull() || !id.content || found.has(id.content)) continue;
        const settings = quest.method("get_Settings").invoke();
        const reward = settings.isNull() ? null : settings.field("FinishReward").value;
        const active = id.content === activeID;
        let objective = null;
        if (active) {
          const step = quest.method("get_CurrentObjective").invoke();
          const text = step.isNull() ? null : step.method("get_ShortDecription").invoke();
          if (text && !text.isNull()) objective = text.content.trim();
        }
        found.set(id.content, {
          id: id.content,
          active,
          finished: questManager.method("GetIsQuestFinished").invoke(id),
          reward: reward && !reward.isNull() ? reward.field("Amount").value : null,
          objective
          // text of the current step, only for the active quest
        });
      } catch (e) {
        console.log("quests: " + e);
      }
    }
    return [...found.values()];
  }

  // src/mods.js
  function makeGame(undos, mod) {
    const owner = {};
    const game = {
      // shares an API: factory(game) gets the game of the mod using it and returns the functions
      export(factory) {
        if (typeof factory !== "function") throw new Error("export needs a function");
        exported.set(mod.id, factory);
        undos.push(() => exported.delete(mod.id));
      },
      // what a dependency exported, set up for this mod so it is cleaned up with this mod
      dependency(id) {
        if (!mod.dependencies.includes(id)) throw new Error(id + " is not in dependencies");
        const factory = exported.get(id);
        if (!factory) throw new Error(id + " exports nothing");
        return factory(game);
      },
      hook(className, methodName, fn) {
        const klass = image.tryClass(className) ?? image.classes.find((c) => c.name === className);
        if (!klass) throw new Error("no class " + className);
        const key = klass.type.name + "." + methodName;
        if (hooked.has(key)) throw new Error(key + " is already hooked");
        const method = klass.method(methodName);
        method.implementation = function(...args) {
          const original = (...a) => this.method(methodName, a.length).invoke(...a);
          return fn(original, this, ...args);
        };
        hooked.add(key);
        undos.push(() => {
          method.revert();
          hooked.delete(key);
        });
      },
      on(event, fn) {
        if (!events.hasOwnProperty(event)) throw new Error("no event " + event);
        events[event]();
        const set = listeners[event] ??= /* @__PURE__ */ new Set();
        const listener = (data) => fn(data);
        set.add(listener);
        const off = () => {
          set.delete(listener);
        };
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
      // the list of quests arrives in fn, on the next frame
      quests(fn) {
        hookTick();
        queue.push(() => fn(questList()));
      },
      // your own values, passed to fn on the next frame
      player(fn) {
        hookTick();
        queue.push(() => fn(playerValues()));
      },
      // fn gets the camera on the next frame; turning the mod off resets it
      camera(fn) {
        hookTick();
        const cam = makeCamera();
        queue.push(() => fn(cam));
        undos.push(cam.reset);
      },
      // the next tap on an NPC or vehicle selects it and passes it to fn
      select(fn) {
        hookTick();
        queue.push(() => {
          clearSelection();
          startPicking(fn);
          console.log("select: tap an NPC or vehicle");
        });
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
        queue.push(renderButtons);
        const remove = () => removeButton(button);
        undos.push(remove);
        return remove;
      }
    };
    return game;
  }
  var running = /* @__PURE__ */ new Map();
  var offFile = MODS + "/disabled.json";
  var disabled = /* @__PURE__ */ new Set();
  var errors = /* @__PURE__ */ new Map();
  var exported = /* @__PURE__ */ new Map();
  var installed = [];
  function scanMods() {
    installed = listMods();
    const taken = /* @__PURE__ */ new Set();
    for (const mod of installed) {
      if (!mod.folder || mod.problem) continue;
      if (taken.has(mod.id)) mod.problem = "duplicate id " + mod.id;
      taken.add(mod.id);
    }
    return installed;
  }
  var usable = (mod) => mod.folder && !mod.problem && !disabled.has(mod.file);
  function startMod(mod, chain = []) {
    if (running.has(mod.file)) return true;
    if (!usable(mod)) return false;
    const fail = (why) => {
      errors.set(mod.file, why);
      console.log(mod.name + ": " + why);
      return false;
    };
    if (chain.includes(mod.id)) return fail("dependency loop");
    for (const id of mod.dependencies) {
      const needed = installed.find((m) => m.folder && !m.problem && m.id === id);
      if (!needed) return fail("missing " + id);
      if (disabled.has(needed.file)) return fail(id + " is off");
      if (!startMod(needed, [...chain, mod.id])) return fail(id + " did not start");
    }
    const undos = [];
    try {
      new Function("game", File.readAllText(mod.folder + "/main.js"))(makeGame(undos, mod));
    } catch (e) {
      for (const undo2 of undos) undo2();
      return fail(String(e));
    }
    running.set(mod.file, { mod, undos });
    errors.delete(mod.file);
    console.log("ran " + mod.name);
    return true;
  }
  function stopMod(file) {
    const entry = running.get(file);
    if (!entry) return;
    running.delete(file);
    for (const [other, { mod }] of running) {
      if (mod.dependencies.includes(entry.mod.id)) stopMod(other);
    }
    for (const undo2 of entry.undos) undo2();
  }
  function status(mod) {
    if (mod.problem) return { tag: "BLOCKED", why: mod.problem };
    if (disabled.has(mod.file)) return { tag: "OFF" };
    if (running.has(mod.file)) return { tag: "ON" };
    return { tag: "NOT RUNNING", why: errors.get(mod.file) };
  }
  function toggleMod(mod) {
    if (mod.problem) return;
    if (disabled.delete(mod.file)) {
      errors.clear();
      for (const other of installed) startMod(other);
    } else {
      disabled.add(mod.file);
      errors.delete(mod.file);
      stopMod(mod.file);
      for (const other of installed) if (other.dependencies?.length && usable(other)) startMod(other);
    }
    try {
      File.writeAllText(offFile, JSON.stringify([...disabled]));
    } catch (e) {
      console.log("save " + offFile + ": " + e);
    }
  }
  function runMods() {
    for (const mod of scanMods()) startMod(mod);
  }
  function initMods() {
    try {
      disabled = new Set(JSON.parse(File.readAllText(offFile)));
    } catch (e) {
    }
  }

  // src/menu.js
  var click;
  var onRefresh;
  var done = /* @__PURE__ */ new Set();
  var modsButtons = /* @__PURE__ */ new Set();
  var changelogButtons = /* @__PURE__ */ new Set();
  var closeButtons = /* @__PURE__ */ new Map();
  var undo = [];
  var cards = /* @__PURE__ */ new Map();
  var relabel = [];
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
  function loadSprite(path) {
    try {
      const file = Il2Cpp.corlib.class("System.IO.File");
      if (!file.method("Exists").invoke(Il2Cpp.string(path))) return null;
      const bytes = file.method("ReadAllBytes").invoke(Il2Cpp.string(path));
      const texture = unity.class("UnityEngine.Texture2D").alloc();
      texture.method(".ctor").overload("System.Int32", "System.Int32").invoke(2, 2);
      Il2Cpp.domain.assembly("UnityEngine.ImageConversionModule").image.class("UnityEngine.ImageConversion").method("LoadImage").overload("UnityEngine.Texture2D", "System.Byte[]").invoke(texture, bytes);
      const rect = unity.class("UnityEngine.Rect").alloc().unbox();
      rect.field("m_XMin").value = 0;
      rect.field("m_YMin").value = 0;
      rect.field("m_Width").value = texture.method("get_width").invoke();
      rect.field("m_Height").value = texture.method("get_height").invoke();
      const pivot = unity.class("UnityEngine.Vector2").alloc().unbox();
      pivot.field("x").value = pivot.field("y").value = 0.5;
      return unity.class("UnityEngine.Sprite").method("Create").overload("UnityEngine.Texture2D", "UnityEngine.Rect", "UnityEngine.Vector2").invoke(texture, rect, pivot);
    } catch (e) {
      console.log("icon " + path + ": " + e);
      return null;
    }
  }
  function addCard(store, content, mod) {
    const frame = instantiate.invoke(find(store, "Scroll View/Viewport/Content/Frame_4"), content);
    show(frame, true);
    const card = find(frame, "2500 Dolars");
    const title = find(card, "Textfield (2)/popis");
    const info = find(card, "2500 price");
    for (const part of getComponents(title)) {
      if (part.class.name === "ConcatenationText") destroy.invoke(part);
    }
    const label = () => {
      const { tag, why } = mod.folder ? status(mod) : {};
      setText(title, mod.name + (tag ? " [" + tag + "]" : "") + (mod.maker ? "\nby " + mod.maker : ""));
      setText(info, why || mod.description || "");
    };
    relabel.push(label);
    label();
    for (const part of getComponents(card)) {
      if (part.class.name === "IAPButton") destroy.invoke(part);
      if (part.class.name === "Button") cards.set(part.handle.toString(), () => {
        if (!mod.folder) return;
        toggleMod(mod);
        for (const update of relabel) update();
      });
    }
    for (const t of [title, info]) {
      for (const part of getComponents(t)) {
        if (part.class.name !== "Text") continue;
        part.method("set_resizeTextMinSize").invoke(8);
        part.method("set_resizeTextMaxSize").invoke(part.method("get_fontSize").invoke());
        part.method("set_resizeTextForBestFit").invoke(true);
        part.method("set_horizontalOverflow").invoke(0);
        part.method("set_verticalOverflow").invoke(0);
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
      if (name(t) === "CurrencyStore") {
        store = t;
        break;
      }
    }
    if (store === null) return console.log("CurrencyStore not found");
    const parent = store.method("get_parent").invoke();
    const panel2 = instantiate.invoke(store, parent);
    reveal(parent);
    if (layer !== null) {
      show(layer, false);
      undo.push(() => {
        show(layer, true);
        renderButtons();
      });
    }
    if (gameObject(store).method("get_activeSelf").invoke()) {
      show(store, false);
      undo.push(() => show(store, true));
    }
    show(panel2, true);
    show(find(panel2, "Purchase Status"), false);
    const content = find(panel2, "Scroll View/Viewport/Content");
    for (const item of children(content)) {
      show(item, false);
      destroy.invoke(gameObject(item));
    }
    const mods = scanMods();
    relabel = [];
    for (const mod of mods) addCard(store, content, mod);
    let width = 0;
    for (const part of getComponents(content)) {
      if (part.class.name === "HorizontalLayoutGroup") {
        part.method("set_childAlignment").invoke(4);
        part.method("get_padding").invoke().method("set_top").invoke(120);
        part.method("CalculateLayoutInputHorizontal").invoke();
        const widthOf = (t) => t.method("get_rect").invoke().field("m_Width").value;
        const frame = find(store, "Scroll View/Viewport/Content/Frame_4");
        const cardWidth = Math.max(widthOf(frame), widthOf(find(frame, "2500 Dolars")));
        const padding = part.method("get_padding").invoke();
        const counted = mods.length * (cardWidth + part.method("get_spacing").invoke()) + padding.method("get_left").invoke() + padding.method("get_right").invoke();
        width = Math.max(counted, part.method("get_preferredWidth").invoke());
        console.log("mods: " + mods.length + " cards of " + cardWidth);
      }
    }
    const viewport = content.method("get_parent").invoke().method("get_rect").invoke();
    width = Math.max(width, viewport.method("get_width").invoke());
    console.log("mods row " + width + ", screen " + viewport.method("get_width").invoke());
    const layout = {
      anchorMin: [0, 0],
      anchorMax: [0, 1],
      pivot: [0, 0.5],
      sizeDelta: [width, 0],
      anchoredPosition: [0, 0]
    };
    for (const [prop, [x, y]] of Object.entries(layout)) {
      const v = content.method("get_" + prop).invoke();
      v.field("x").value = x;
      v.field("y").value = y;
      content.method("set_" + prop).invoke(v);
    }
    const bar = find(panel2, "Scroll View/RamecekPozadi (7)");
    const header = bar.isNull() ? find(panel2, "RamecekPozadi (7)") : bar;
    for (const child of children(header)) {
      const childName = name(child);
      if (childName === "popis (1)") {
        for (const part of getComponents(child)) {
          if (part.class.name === "LocalizedText") destroy.invoke(part);
        }
        setText(child, "MODS");
      } else if (childName === "ButtonClose") {
        for (const part of getComponents(child)) {
          if (part.class.name === "Button") closeButtons.set(part.handle.toString(), panel2);
        }
      } else if (childName === "Money" && Array.from(getComponents(child)).some((p) => p.class.name === "ContentSizeFitter")) {
        show(child, true);
        for (const part of getComponents(child)) {
          if (part.class.name === "ShopMoneyText") destroy.invoke(part);
          if (part.class.name === "Text") {
            part.method("set_text").invoke(Il2Cpp.string("HSTLoader v" + VERSION + " - Chidee1Eye"));
          }
        }
        for (const icon of children(child)) show(icon, false);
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
  function addChangelogButton(menu) {
    const view = instantiate.invoke(template, menu);
    const transform = view.method("get_transform").invoke();
    show(transform, true);
    styleLabel(view, "Changelog");
    const drag = gameObject(transform).method("AddComponent").overload("System.Type").invoke(ui.class("UnityEngine.UI.ScrollRect").type.object);
    menuDrags.set(drag.handle.toString(), view);
    changelogButtons.add(view.handle.toString());
    for (const [prop, x, y] of [
      ["anchorMin", 1, 1],
      ["anchorMax", 1, 1],
      ["pivot", 1, 1],
      ["sizeDelta", 150, 55],
      ["anchoredPosition", -20, -20]
    ]) {
      const v = transform.method("get_" + prop).invoke();
      v.field("x").value = x;
      v.field("y").value = y;
      transform.method("set_" + prop).invoke(v);
    }
  }
  function initMenu() {
    click = ui.class("UnityEngine.UI.Button").method("OnPointerClick");
    onRefresh = image.class("App.GUI.MVC.Views.MainMenuView").method("OnRefresh");
    click.implementation = function(eventData) {
      const key = this.handle.toString();
      const button = buttons.find((b) => b.view && b.view.handle.toString() === key);
      if (button) {
        if (eventData.method("get_dragging").invoke()) return;
        try {
          button.fn();
        } catch (e) {
          console.log(button.label + ": " + e);
        }
        return;
      }
      if (modsButtons.has(key)) return openMenu();
      if (cards.has(key)) return cards.get(key)();
      if (changelogButtons.has(key)) {
        if (!eventData.method("get_dragging").invoke()) openScreen("Changelog", [], HST.changelog);
        return;
      }
      const panel2 = closeButtons.get(key);
      if (panel2 !== void 0) {
        closeButtons.delete(key);
        destroy.invoke(gameObject(panel2));
        for (const restore of undo) restore();
        undo = [];
        cards.clear();
        return;
      }
      if (!filterClick(this)) return;
      this.method("OnPointerClick").invoke(eventData);
    };
    onRefresh.implementation = function(force) {
      this.method("OnRefresh").invoke(force);
      this.field("textTitle").value.method("set_text").invoke(Il2Cpp.string("Huricane Superhero Typhoon by HGames-ArtWorks, HSTLoader v" + VERSION));
      try {
        if (template === null) makeLayer(this.field("buttonShop").value);
        renderButtons();
      } catch (e) {
        console.log("buttons: " + e);
      }
      const view = this.handle.toString();
      if (done.has(view)) return;
      done.add(view);
      try {
        addChangelogButton(this.method("get_transform").invoke());
      } catch (e) {
        console.log("changelog: " + e);
      }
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
  }

  // src/main.js
  Il2Cpp.perform(() => {
    initUnity();
    initCamera();
    try {
      blockAdChecks();
    } catch (e) {
      console.log("ads: " + e);
    }
    initEvents();
    initButtons();
    initMenu();
    initMods();
    runMods();
  });
})();
