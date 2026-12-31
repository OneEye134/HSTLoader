// The game keeps asking the ad SDK "is an ad ready?". In the launcher ads do not work, and the
// game has crashed inside that check, so we answer "no" without calling into the SDK.
const CHECKS = /^(isInterstitialReady|isRewardedVideoAvailable)$/i;

export function blockAdChecks() {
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
                    console.log("ads: " + method.name + ": " + e); // for example, has no code
                }
            }
        }
    }
    if (blocked === 0) console.log("ads: no ready checks found");
}
