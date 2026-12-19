import { randomInt } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import type { createNoteList } from "../xhs/noteList/createNoteList.js";
import type { createNotePage } from "../xhs/notePage/createNotePage.js";
import { appConfig } from "../config.js";
import { logger } from "../logger.js";

const log = logger.child({ module: "[noteTask]" });

export function createNoteTask(
    noteList: ReturnType<typeof createNoteList>,
    notePage: ReturnType<typeof createNotePage>,
) {
    async function run() {
        const cfg = appConfig.task;
        const attemptedIds = new Set<string>();
        const processedIds = new Set<string>();
        let skippedCount = 0;
        let scrolls = 0;
        let idleRounds = 0;
        const summary = (reason: string) => ({
            reason, attemptedCount: attemptedIds.size,
            processedCount: processedIds.size, skippedCount, scrolls,
        });

        await noteList.ready();
        while (true) {
            // 每轮只保存当前快照，详情页串行访问，不持有列表元素。
            const notes = await noteList.getNotes();
            log.info({ count: notes.length, scrolls }, "List scanned");
            for (const note of notes) {
                const { noteId } = note;
                if (attemptedIds.has(noteId)) continue;
                await noteList.checkList();
                attemptedIds.add(noteId);
                idleRounds = 0;
                try {
                    if (!await notePage.open(note)) {
                        skippedCount++;
                        log.warn({ noteId }, "Note unavailable");
                        continue;
                    }
                    const stayTime = randomInt(cfg.minStayMs, cfg.maxStayMs + 1);
                    log.info({ noteId, stayTime }, "Staying on note");
                    await sleep(stayTime);
                    await notePage.verify(noteId);
                    processedIds.add(noteId);
                    log.info({ noteId, processedCount: processedIds.size }, "Note processing completed");
                } catch (error) {
                    log.error({ ...summary("interrupted"), noteId }, "Detail interrupted");
                    throw error;
                }
                if (cfg.targetCount > 0 && processedIds.size >= cfg.targetCount) {
                    return summary("target");
                }
            }

            if (scrolls >= cfg.maxScrolls) return summary("scroll-limit");
            const state = await noteList.advance(attemptedIds);
            if (state === "end") return summary("end");
            scrolls++;
            idleRounds = state === "idle" ? idleRounds + 1 : 0;
            log.info({ state, idleRounds, scrolls }, "List progress");
            if (idleRounds >= cfg.maxIdleRounds) return summary("stalled");
        }
    }

    return { run };
}
