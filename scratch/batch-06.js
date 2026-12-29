// standalone trace: what the game calls when YOU punch, shoot and use a vehicle
import "frida-il2cpp-bridge";

Il2Cpp.perform(() => {
    const image = Il2Cpp.domain.assembly("Assembly-CSharp").image;
    const classes = [
        "App.Player.PlayerController",
        "App.Player.FightSystem.AdvancedFightController",
        "App.Player.ShotController",
        "App.Player.AbstractVehicleDriver",
    ].map(n => image.class(n));

    const LEARN = 15000; // ms of standing still; whatever runs then is muted
    const idle = new Set(), seen = new Map(), taken = new Set();
    let start = 0, depth = 0;

    const show = v => {
        if (v instanceof Il2Cpp.Object) return v.isNull() ? "null" : v.class.name;
        return typeof v === "boolean" || typeof v === "number" ? String(v) : "_";
    };

    for (const klass of classes) {
        for (const m of klass.methods) {
            const address = m.virtualAddress.toString();
            // skip getters, generics, and empty methods that share one address
            if (/^(get_|set_|add_|remove_|\.)/.test(m.name) || m.isGeneric || m.virtualAddress.isNull() || taken.has(address)) continue;
            taken.add(address);
            const types = m.parameters.map(p => p.type.name);
            try {
                m.implementation = function (...args) {
                    const original = () => this.method(m.name).overload(...types).invoke(...args);
                    if (this.method("get_name").invoke().content !== "HurricaneHero") return original();
                    if (!start) {
                        start = Date.now();
                        console.log("STAND STILL for 15 seconds");
                        setTimeout(() => console.log("GO: punch, shoot, get on, get off"), LEARN);
                    }
                    const line = klass.name + "." + m.name + "(" + args.map(show).join(", ") + ")";
                    if (Date.now() - start < LEARN) idle.add(line);
                    else if (!idle.has(line) && Date.now() - (seen.get(line) ?? 0) > 2000) {
                        seen.set(line, Date.now());
                        console.log("  ".repeat(depth) + line);
                    }
                    depth++;
                    try { return original(); } finally { depth--; }
                };
            } catch (e) {
                console.log("skip " + klass.name + "." + m.name + ": " + e);
            }
        }
        console.log("tracing " + klass.name);
    }
});
