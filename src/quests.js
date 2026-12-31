// game.quests: the list of the game's quests
import { image, findAll, manager } from "./unity.js";

export function questList() {
    const questManager = manager("App.Quests.QuestManager");
    const current = questManager.method("get_CurrentQuest").invoke();
    const activeID = current.isNull() ? null : current.method("get_QuestID").invoke().content;
    const found = new Map(); // id -> quest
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
                const text = step.isNull() ? null : step.method("get_ShortDecription").invoke(); // the game's spelling
                if (text && !text.isNull()) objective = text.content.trim(); // the game leaves tabs on some
            }
            found.set(id.content, {
                id: id.content,
                active,
                finished: questManager.method("GetIsQuestFinished").invoke(id),
                reward: reward && !reward.isNull() ? reward.field("Amount").value : null,
                objective, // text of the current step, only for the active quest
            });
        } catch (e) {
            console.log("quests: " + e); // skip the one that cannot be read
        }
    }
    return [...found.values()];
}
