import "frida-il2cpp-bridge";

Il2Cpp.perform(() => {
    Il2Cpp.trace()
        .assemblies(Il2Cpp.domain.assembly("Assembly-CSharp"))
        .filterMethods(m => (m.name.includes("Banner") || m.class.name.includes("Banner")) && !m.name.includes("Update"))
        .and()
        .attach();
});