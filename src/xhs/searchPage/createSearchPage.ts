import type { Page } from "playwright";
import { appConfig } from "../../config.js";
import { logger } from "../../logger.js";

const log = logger.child({ module: "[searchPage]" });

export function createSearchPage(page: Page) {

    async function open(): Promise<void> {
        await page.goto(appConfig.xhs.baseUrl, {
            waitUntil: "domcontentloaded",
            timeout: appConfig.timeout.navigation,
        });

        log.info("XHS page opened");
    }

    return {
        open,
    };
}