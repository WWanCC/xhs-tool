
import type { Page } from "playwright";
import { appConfig } from "../../config.js";
import { logger } from "../../logger.js";

const log = logger.child({ module: "[notePage]" });

export function createNotePage(page: Page) {

    // 定位搜索结果中的真实笔记封面
    const noteLinks = page.locator(
        'section.note-item a.cover[href^="/search_result/"]'
    );

    async function openFirstNote(): Promise<void> {

        // 1. 等待第一篇笔记出现并可见
        await noteLinks.first().waitFor({
            state: "visible",
            timeout: appConfig.timeout.navigation,
        });

        // 2. 获取当前笔记数量
        const count = await noteLinks.count();

        log.info({ count }, "Note links found");

        // 3. 点击第一篇笔记
        await noteLinks.first().click({
            timeout: appConfig.timeout.action,
        });

        log.info("First note clicked");
    }

    return {
        openFirstNote,
    };
}
