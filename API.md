# HSTLoader mod API

## A mod
A `.hstmod` file is a zip with these files:

```
manifest.json
main.js
icon.png      (optional)
```

```json
{
  "id": "you.puncher",
  "minVersion": "2.0.0",
  "dependencies": [],
  "name": "Puncher",
  "version": "1.0",
  "maker": "you",
  "description": "A dummy that fights you"
}
```

`icon` in the manifest picks another icon file. The file name may use letters, numbers, spaces and `_ + . -`, and must not start with a dot.

`main.js` runs once when the loader starts (or when the mod is turned on) and gets one object, `game`. Use entities, dummies and selections inside callbacks, which run on the game's thread.

On Windows:
```bat
tar -a -c -f puncher.zip manifest.json main.js
ren puncher.zip puncher.hstmod
adb push puncher.hstmod /sdcard/HSTLoader/mods/
```

Turning a mod off removes its listeners, hooks, buttons, screen and dummies. Spawned NPCs and vehicles stay.

`id`, `minVersion` and `dependencies` are required since 2.0.0. `id` is unique, like `you.puncher` (letters, numbers, `_` and dots). `minVersion` is the oldest HSTLoader the mod works with. `dependencies` lists the ids it needs.

## APIs
A mod can share functions with other mods. `game.export(factory)` shares them; `game.dependency(id)` returns them to a mod that lists `id` in `dependencies`. Dependencies start first, and turning one off stops the mods that use it.

`factory` gets the `game` of the mod that is using the API. Add listeners and buttons through that one, so they are removed when that mod is turned off. Use the API's own `game` for `game.hook`, since a method can only be hooked once.

```js
// in you.greetapi
game.export(user => ({
    greetButton: name => user.button("Hi " + name, () => console.log("hi " + name)),
}));

// in a mod with "dependencies": ["you.greetapi"]
game.dependency("you.greetapi").greetButton("Chidee");
```

## Example
```js
let dummy = null;
let nextPunch = 0;

game.button("Dummy", () => game.spawn("dummy", d => { dummy = d; }));

game.on("tick", ({ player }) => {
    if (!dummy || !dummy.alive() || dummy.busy() || player.dead) return;
    const at = dummy.position();
    const far = Math.hypot(player.position.x - at.x, player.position.z - at.z) > 1.5;
    dummy.move(far ? player.position : null);
    if (far) return;
    dummy.face(player.position);
    if (Date.now() >= nextPunch) {
        nextPunch = Date.now() + 2000;
        dummy.punch();
    }
});
```

## Events
`game.on(event, fn)` returns a function that stops listening. Events are about you unless they start with `npc`. `e.block()` stops the game from doing the action.

| Event | When | Data | Can block |
|---|---|---|---|
| `start` | you enter a world | `scene` | no |
| `end` | you leave it | | no |
| `tick` | every frame | `player.position`, `player.dead` | no |
| `hurt` | you are hit | `amount` (changeable), `attacker` | yes |
| `die` | a hit would kill you | `attacker`, `amount` | yes |
| `npcHurt` | an NPC is hit | `entity`, `amount` (changeable), `attacker`, `byPlayer` | yes |
| `npcDie` | an NPC dies | `entity`, `amount`, `attacker`, `byPlayer` | no |
| `jump` | jump is pressed, even in midair | | yes |
| `swimStart`, `swimEnd` | you enter or leave water | | yes |
| `flyStart`, `flyStop` | flight starts or ends | | yes |
| `climbStart`, `climbStop` | climbing starts or ends | | yes |
| `vehicleOn`, `vehicleOff` | you get on or off | | yes |
| `punch` | your strike lands | | yes |
| `shot` | each shot | | yes |
| `tornado` | a tornado activates | | yes |

`die` is checked before armor, so blocking it may also block a hit you would have survived. Blocking an action partway (`punch`, `shot`, swimming) may leave it half done.

## Functions

### Actions
`game.call(name, ...args)` makes you do something: `hurt` (amount, default 10), `die`, `jump`, `flyStart`, `flyStop`, `climbStart`, `climbStop`, `vehicleOn` (needs one in reach), `vehicleOff`, `punch`, `shot` (times, default 1), `tornado`.

### Spawning
- `game.spawn("npc", type)`: `"civil"` (default), `"police"` or `"rescuer"`.
- `game.spawn("vehicle", what)`: a category (random vehicle, default `"sport"`) or a vehicle id.
- `game.spawn("dummy", fn, options)`: see Dummies.
- `game.vehicles(category, fn)`: `fn` gets a list of `{ id, name }`.

Categories: `common`, `sport`, `police`, `taxi`, `ambulance`, `firetruck`, `garbage`, `motorbike`, `skateboard`, `bicycle`, `gyroboard`, `tank`, `tankAI`, `mech`, `mechAI`, `airplane`, `airplaneAI`, `special`, `helicopter`.

### Finding entities
- `game.player(fn)`: `fn` gets you.
- `game.select(fn)`: the next tap on an NPC or vehicle passes it to `fn`.
- `game.selectNearest(type, count, fn)`: `type` is `"npc"` or `"vehicle"`. `fn` gets up to `count` living ones, nearest first.
- `game.selectNearestFromPos(pos, type, count, fn)`: measured from `{ x, y, z }`.
- `game.selectNearestFromEntity(entity, type, count, fn)`: measured from an entity, which is left out.

### Interface
- `game.button(label, fn, place)`: `place` is `"top"` (default), `"float"` (draggable) or `"settings"` (Options and Pause). Returns a function that removes it.
- `game.screen(title, options)`: a panel of `[label, fn]` pairs plus Close. A tap closes it unless `fn` returns `true`. Returns a function that closes it. The main menu must have opened first.

```js
game.screen("Cheats", [
    ["Rich", () => game.player(p => { p.money = 100000; })],
]);
```

### Raw hooks
`game.hook(className, methodName, (original, self, ...args) => ...)` replaces a game method. Return `original(...args)` to keep its behaviour. Use the full class name. Only one hook per method, and a method used by an event cannot be hooked as well. This depends on the game's internals, so prefer events.

## Entities
Read and write attributes directly (`e.speed = 2`) or with `e.get("speed")` and `e.set("speed", 2)`. `e.name` is the object's name. Using an attribute the entity does not have (such as `speed` on a car) throws an error.

| Attribute | Notes |
|---|---|
| `health`, `maxHealth` | `health` of 0 or less kills |
| `position`, `rotation` | `{ x, y, z }`, rotation in degrees |
| `size` | 0.2 to 5 |
| `speed`, `jumpPower`, `gravity`, `animSpeed`, `turnSpeed` | movement |
| `grounded` | read only |
| `oxygen`, `maxOxygen` | swimming |
| `flySpeed`, `flyLift` | flying |

You (from `game.player`) also have `stars`, `energy`, `maxEnergy` (read only) and `money`.

## Dummies
A dummy is a copy of you that can fight. It decides nothing itself: your mod drives it, usually from `tick`.

`game.spawn("dummy", fn)` passes the dummy to `fn`. It replaces your mod's earlier dummies. Pass `{ replace: false }` as a third argument to keep them.

| Method | What it does |
|---|---|
| `alive()` | `false` once it died or was removed |
| `busy()` | `true` while being hit, down, getting up or casting. Actions are ignored then |
| `position()` | `{ x, y, z }`, or `null` when gone |
| `health()` | its health, 0 when gone |
| `path(to)` | list of points to walk to `to` around obstacles |
| `move(to, { jump, sprint })` | moves towards `to`, call it every frame. `move(null)` stands still |
| `face(to)` | turns towards a point |
| `punch()` | attacks. It can hurt you |
| `beam()` | fires your beam at you. Use your own beam once first |
| `remove()` | removes it |

## Missions

`game.missions(fn)` passes `fn` a list of the game's missions on the next frame. It only reads them. Use it in a world, not on the main menu.

| Field | Meaning |
|---|---|
| `id` | the mission's id |
| `active` | `true` for the one you are doing |
| `finished` | `true` once completed |
| `reward` | money for finishing, or `null` |
| `objective` | text of the current step (active mission only), or `null` |

## Camera

`game.camera(cam => ...)` gives you the main camera on the next frame.

- `cam.fov`: number between 0 and 180
- `cam.position`, `cam.rotation`: `{ x, y, z }` (rotation in degrees)
- `cam.reset()`: gives the camera back to the game

A value you set stays until `reset()` or until the mod is turned off.

## GUI events

- `game.on("joystick", e => ...)`: a finger dragging on the left half; `e.x`, `e.y` from -1 to 1
- `game.on("look", e => ...)`: a finger dragging on the right half; `e.dx`, `e.dy` as parts of the screen height
- `game.on("move", e => ...)`: the character's movement; `e.block()` keeps it still
- `game.on("click", e => ...)`: a game button was tapped; `e.name`, and `e.block()` to stop it
