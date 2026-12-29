// standalone Frida script, no loader needed
import "frida-il2cpp-bridge";

Il2Cpp.perform(() => {
    const image = Il2Cpp.domain.assembly("Assembly-CSharp").image;
    const klass = image.class("App.Player.FightSystem.AdvancedFightController");

    // [method, print every call (otherwise at most once a second)]
    const tests = [
        ["Control", false], // only counted when attackPressedDown is true
        ["Run", false],
        ["Stop", false],
        ["RunRandomMovement", true],
        ["OnSwing", true],
        ["OnStrike", true],
    ];

    for (const [method, every] of tests) {
        let count = 0, last = 0;
        try {
            klass.method(method).implementation = function (...args) {
                const result = this.method(method, args.length).invoke(...args);
                if (method === "Control" && args[1] !== true) return result;

                count++;
                if (every || Date.now() - last >= 1000) {
                    last = Date.now();
                    console.log(method + " x" + count + " on " + this.method("get_name").invoke().content +
                        " isPlayer " + this.field("isPlayer").value);
                }
                return result;
            };
            console.log("hooked " + method);
        } catch (e) {
            console.log("FAILED " + method + ": " + e);
        }
    }
});
