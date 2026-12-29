// standalone Frida script, no loader needed
import "frida-il2cpp-bridge";

Il2Cpp.perform(() => {
    const image = Il2Cpp.domain.assembly("Assembly-CSharp").image;
    const PLAYER = "HurricaneHero";
    const nameOf = o => o.isNull() ? "nobody" : o.method("get_name").invoke().content;

    // print a message once, then not again for a second
    const seen = new Map();
    function log(message) {
        if (Date.now() - (seen.get(message) ?? 0) < 1000) return;
        seen.set(message, Date.now());
        console.log(message);
    }

    function hook(className, method, body) {
        const label = className.split(".").pop() + "." + method;
        try {
            image.class(className).method(method).implementation = function (...args) {
                const original = () => this.method(method, args.length).invoke(...args);
                return body(this, args, original, label);
            };
            console.log("hooked " + label);
        } catch (e) {
            console.log("FAILED " + label + ": " + e);
        }
    }

    // hurt and die: only lines where the player is hit or attacks, plus the player's kills
    function health(attackerIndex) {
        return (self, args, original, label) => {
            const before = self.method("Dead").invoke();
            // TEST ONLY: 100x damage on the player so dying is quick
            if (label === "Health.ApplyDamage" && nameOf(self) === PLAYER) args[0] *= 100;
            const result = original();
            const victim = nameOf(self);
            const attacker = nameOf(args[attackerIndex]);
            if (victim === PLAYER || attacker === PLAYER) {
                log(label + " " + attacker + " -> " + victim + " dead " + before + " -> " + self.method("Dead").invoke());
            }
            return result;
        };
    }
    hook("App.Util.Health", "ApplyDamage", health(2));
    hook("App.Util.Health", "Kill", health(1));

    // swim: the game calls OnEndSwim all the time on land, so only log real changes
    const swimming = new Set();
    hook("App.Player.SwimController", "OnStartSwim", (self, args, original, label) => {
        const result = original();
        const key = self.handle.toString();
        if (!swimming.has(key)) log(label + " on " + nameOf(self));
        swimming.add(key);
        return result;
    });
    hook("App.Player.SwimController", "OnEndSwim", (self, args, original, label) => {
        const result = original();
        if (swimming.delete(self.handle.toString())) log(label + " on " + nameOf(self));
        return result;
    });

    // climb and vehicle
    for (const className of ["App.Player.ClimbController", "App.Player.AbstractVehicleDriver"]) {
        for (const method of ["Run", "Stop"]) {
            hook(className, method, (self, args, original, label) => {
                const before = self.method("Running").invoke();
                const result = original();
                log(label + " on " + nameOf(self) + " running " + before + " -> " + self.method("Running").invoke());
                return result;
            });
        }
    }

    // jump: Move(move, runFast, crouch, jump, ...), only log when jump turns on
    const jumping = new Map();
    let jumps = 0;
    hook("App.Player.CharacterControl", "Move", (self, args, original) => {
        const result = original();
        const key = self.handle.toString();
        const jump = args[3];
        if (jump && !jumping.get(key) && nameOf(self) === PLAYER) console.log("jump x" + (++jumps));
        jumping.set(key, jump);
        return result;
    });
});
