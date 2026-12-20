import type { BrowserContext, Page } from "playwright";
import { logger } from "../logger.js";

const log = logger.child({ module: "[page]" });

export async function getOrCreatePage(
    context: BrowserContext,
    targetUrl: string,
): Promise<Page> {
    const pages = context.pages();

    const targetOrigin = new URL(targetUrl).origin;

    // 优先复用目标网站的标签页
    const existingPage = pages.find(
        page => new URL(page.url()).origin === targetOrigin,
    );

    if (existingPage) {
        log.info("Reusing existing target page");
        return existingPage;
    }

    // 其次复用空白标签页
    const blankPage = pages.find(
        page => page.url() === "about:blank",
    );

    if (blankPage) {
        log.info("Reusing blank page");
        return blankPage;
    }

    // 最后才创建新标签页
    const page = await context.newPage();

    log.info("Created new page");

    return page;
}