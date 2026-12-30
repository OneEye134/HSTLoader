import { initUnity } from "./unity.js";
import { initCamera } from "./camera.js";
import { initEvents } from "./events.js";
import { initButtons } from "./buttons.js";
import { initMenu } from "./menu.js";
import { initMods, runMods } from "./mods.js";

Il2Cpp.perform(() => {
    initUnity();
    initCamera();
    initEvents();
    initButtons();
    initMenu();
    initMods();
    runMods();
});
