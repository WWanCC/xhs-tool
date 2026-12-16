
import type { Page } from "playwright";
import { appConfig } from "../../config.js";
import { logger } from "../../logger.js";

const log = logger.child({ module: "[searchPage]" });

export function createSearchPage(page: Page) {

    const searchInput = page.locator("#search-input-in-feeds");

    async function open(): Promise<void> {
        await page.goto(appConfig.xhs.baseUrl, {
            waitUntil: "domcontentloaded",
            timeout: appConfig.timeout.navigation,
        });

        log.info("XHS page opened");
    }

    async function search(keyword: string): Promise<void> {

        await searchInput.fill(keyword, {
            timeout: appConfig.timeout.action,
        });

        log.info({ keyword }, "Search keyword filled");

        await searchInput.press("Enter", {
            timeout: appConfig.timeout.action,
        });

        log.info({ keyword }, "Search submitted");
    }

    return {
        open,
        search,
    };
}
