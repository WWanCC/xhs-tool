import { createBrowser } from "./browser/createBrowser.js";
import { getOrCreatePage } from "./browser/getOrCreatePage.js";
import { createSearchPage } from "./xhs/searchPage/createSearchPage.js";
import { appConfig } from "./config.js";
import { logger } from "./logger.js";

const log = logger.child({ module: "[main]" });

async function main(): Promise<void> {
    const session = await createBrowser();

    try {
        const page = await getOrCreatePage(
            session.context,
            appConfig.xhs.baseUrl,
        );

        const searchPage = createSearchPage(page);

        await searchPage.open();

        log.info(
            { title: await page.title() },
            "XHS page ready",
        );
    } finally {
        await session.close();
    }
}

main().catch((error: unknown) => {
    log.error({ err: error }, "Application failed");
    process.exitCode = 1;
});