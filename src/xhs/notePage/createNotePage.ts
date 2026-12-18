
import type { Page } from "playwright";
import { appConfig } from "../../config.js";
import { logger } from "../../logger.js";

const log = logger.child({ module: "[notePage]" });

export function createNotePage(page: Page) {

    async function open(noteId: string): Promise<boolean> {
        // 1. 验证笔记 ID
        if (!/^[a-f0-9]{24}$/i.test(noteId)) {
            throw new Error(`Invalid note ID: ${noteId}`);
        }

        // 2. 根据 ID 定位笔记链接
        const noteLink = page.locator(
            `section.note-item a.cover[href*="${noteId}"]`
        );


        // 4. 确认匹配数量
        const count = await noteLink.count();

        if (count !== 1) {
            log.warn(
                { noteId, count },
                "Note skipped: link not found or duplicated"
            );

            return false;
        }

        // 5. 点击指定笔记
        await noteLink.click({
            timeout: appConfig.timeout.action,
        });

        log.info({ noteId }, "Note opened");
        return  true
    }

    async function close(): Promise<void> {
        // 1. 定位详情面板关闭按钮
        const closeButton = page.locator(
            ".close-circle .close"
        );


        // 3. 点击关闭按钮
        await closeButton.click({
            timeout: appConfig.timeout.action,
        });

        // 4. 等待关闭按钮消失
        await closeButton.waitFor({
            state: "hidden",
            timeout: appConfig.timeout.action,
        });

        log.info("Note closed");
    }

    return {
        open,
        close,
    };
}
