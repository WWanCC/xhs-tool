import { randomInt } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import type { createNoteList } from "../xhs/noteList/createNoteList.js";
import type { createNotePage } from "../xhs/notePage/createNotePage.js";
import { appConfig } from "../config.js";
import { logger } from "../logger.js";

const log = logger.child({ module: "[noteTask]" });

function checkDelayRange(name: string, min: number, max: number) {
    // 定时器参数过大时 Node.js 会把等待缩短到 1 毫秒。
    if (!Number.isInteger(min) || !Number.isInteger(max) ||
        min < 1 || max < min || max > 2_147_483_647) {
        throw new RangeError(`${name} 配置无效，请使用 1～2147483647 毫秒的整数，最小值不能超过最大值`);
    }
}

export function createNoteTask(
    noteList: ReturnType<typeof createNoteList>,
    notePage: ReturnType<typeof createNotePage>,
    wait: (ms: number) => Promise<void> = sleep,
) {
    async function run() {
        const cfg = appConfig.task;
        checkDelayRange("minStayMs/maxStayMs", cfg.minStayMs, cfg.maxStayMs);
        checkDelayRange("minGapMs/maxGapMs", cfg.minGapMs, cfg.maxGapMs);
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
                try {
                    // 已去重，且确实还有下一篇才等待。跨轮滚动及 404/410 后同样限速。
                    if (attemptedIds.size > 0) {
                        const gapMs = randomInt(cfg.minGapMs, cfg.maxGapMs + 1);
                        log.info({ gapMs }, "Waiting before next note");
                        await wait(gapMs);
                        // 上一篇可能在等待期间出现验证提示，先检查再导航。
                        await notePage.checkAccess();
                    }
                    await noteList.checkList();
                    attemptedIds.add(noteId);
                    idleRounds = 0;
                    if (!await notePage.open(note)) {
                        skippedCount++;
                        log.warn({ noteId }, "Note unavailable");
                        continue;
                    }
                    const stayTime = randomInt(cfg.minStayMs, cfg.maxStayMs + 1);
                    log.info({ noteId, stayTime }, "Staying on note");
                    await wait(stayTime);
                    await notePage.verify(noteId);
                    processedIds.add(noteId);
                    log.info({ noteId, processedCount: processedIds.size }, "Note processing completed");
                } catch (error) {
                    // 等待期间出现验证时，下一篇还没有打开，不能把它算作失败。
                    const position = attemptedIds.has(noteId) ? { noteId } : { nextNoteId: noteId };
                    log.error({ ...summary("interrupted"), ...position }, "Detail interrupted");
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
