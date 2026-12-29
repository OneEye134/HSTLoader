// standalone Frida script, no loader needed
import "frida-il2cpp-bridge";

Il2Cpp.perform(() => {
    const image = Il2Cpp.domain.assembly("Assembly-CSharp").image;

    // [class, method, what to do in game]
    const tests = [
        ["App.Player.AbstractVehicleDriver", "Run", "get on a vehicle"],
        ["App.Player.FlyController", "Run", "start flying"],
        ["App.Player.FightController", "OnPunch", "punch"],
        ["App.Player.ShotController", "OnShot", "fire a gun"],
        ["App.Abilities.Tornado.Tornado", "Activate", "use the tornado"],
    ];

    for (const [className, method, action] of tests) {
        const label = className.split(".").pop() + "." + method;
        let count = 0, last = 0;
        try {
            image.class(className).method(method).implementation = function (...args) {
                count++;
                // at most one line a second, in case it fires every frame
                if (Date.now() - last >= 1000) {
                    last = Date.now();
                    console.log(label + " x" + count + " on " + this.method("get_name").invoke().content);
                }
                return this.method(method, args.length).invoke(...args);
            };
            console.log("hooked " + label + " -> " + action);
        } catch (e) {
            console.log("FAILED " + label + ": " + e);
        }
    }
});