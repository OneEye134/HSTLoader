// standalone Frida script, no loader needed
import "frida-il2cpp-bridge";

Il2Cpp.perform(() => {
    const image = Il2Cpp.domain.assembly("Assembly-CSharp").image;
    const Fight = "App.Player.FightController";
    const Fly = "App.Player.FlyController";

    // [class, method, only log when the first argument is true]
    const tests = [
        [Fight, "Control", true],
        [Fight, "kick", true],
        [Fight, "Run"],
        [Fight, "OnPunch"],
        [Fight, "OnKick"],
        [Fly, "Run"],
        [Fly, "Stop"],
    ];

    for (const [className, method, onlyTrue] of tests) {
        const label = className.split(".").pop() + "." + method;
        let count = 0, last = 0;
        try {
            image.class(className).method(method).implementation = function (...args) {
                const fly = className === Fly;
                const before = fly ? this.field("running").value : null;
                const result = this.method(method, args.length).invoke(...args);
                if (onlyTrue && args[0] !== true) return result;

                count++;
                // every fly call is printed, the rest at most once a second
                if (fly || Date.now() - last >= 1000) {
                    last = Date.now();
                    const state = fly ? " running " + before + " -> " + this.field("running").value : "";
                    console.log(label + " x" + count + " on " + this.method("get_name").invoke().content + state);
                }
                return result;
            };
            console.log("hooked " + label);
        } catch (e) {
            console.log("FAILED " + label + ": " + e);
        }
    }
});
