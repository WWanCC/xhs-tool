import { createNoteList } from "../xhs/noteList/createNoteList.js";
import { createNotePage } from "../xhs/notePage/createNotePage.js";

import { logger } from "../logger.js";

import { setTimeout } from "node:timers/promises";
import { randomInt } from "node:crypto";

type NoteList = ReturnType<typeof createNoteList>;
type NotePage = ReturnType<typeof createNotePage>;

const log = logger.child({ module: "[noteTask]" });

export function createNoteTask(
    noteList: NoteList,
    notePage: NotePage,
) {
    // 已经发现过的 ID，防止重复加入队列
    const discoveredIds = new Set<string>();

    // 已经成功处理的 ID
    const processedIds = new Set<string>();

    // 等待处理的 ID
    const pendingIds: string[] = [];

    // 当前处理到数组的哪个位置
    let queueIndex = 0;

    // 发现当前页面中的新笔记
    async function discover(): Promise<number> {
        const noteIds = await noteList.getIds();

        let addedCount = 0;

        for (const noteId of noteIds) {
            if (discoveredIds.has(noteId)) {
                continue;
            }

            discoveredIds.add(noteId);
            pendingIds.push(noteId);

            addedCount++;
        }

        log.info({
            currentCount: noteIds.length,
            addedCount,
            pendingCount: pendingIds.length - queueIndex,
            discoveredCount: discoveredIds.size,
        }, "Note discovery completed");

        return addedCount;
    }

    // 执行任务
    async function run(): Promise<void> {
        // 首次发现
        await discover();

        while (true) {

            // 当前队列已经处理完，重新发现
            if (queueIndex >= pendingIds.length) {
                const addedCount = await discover();

                // 没有发现新笔记，当前任务结束
                if (addedCount === 0) {
                    break;
                }
            }

            // 取出下一篇笔记 ID
            const noteId = pendingIds[queueIndex];

            queueIndex++;

            if (!noteId) {
                continue;
            }

            log.info({
                noteId,
                processedCount: processedIds.size,
                pendingCount: pendingIds.length - queueIndex,
            }, "Processing note");

            // 打开笔记
            const opened = await notePage.open(noteId);

            // 打开失败，跳过当前笔记
            if (!opened) {
                log.warn({ noteId }, "Note skipped");
                continue;
            }

            // 随机生成停留时间（1000～2000毫秒）
            const stayTime = randomInt(1000, 2001);

            log.info({
                noteId,
                stayTime,
            }, "Staying on note");

            // 在笔记详情页停留1～2秒
            await setTimeout(stayTime);

            // 暂时不执行评论操作

            // 关闭笔记
            await notePage.close();

            // 标记处理完成
            processedIds.add(noteId);

            log.info({
                noteId,
                processedCount: processedIds.size,
            }, "Note processing completed");
        }

        log.info({
            discoveredCount: discoveredIds.size,
            processedCount: processedIds.size,
            skippedCount: discoveredIds.size - processedIds.size,
            pendingCount: pendingIds.length - queueIndex,
        }, "Note task completed");
    }

    return {
        run,
    };
}