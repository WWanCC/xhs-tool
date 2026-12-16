import { createBrowser } from "./browser/createBrowser.js";
import { getOrCreatePage } from "./browser/getOrCreatePage.js";
import { createSearchPage } from "./xhs/searchPage/createSearchPage.js";
import { waitForManualLogin } from "./xhs/auth/waitForManualLogin.js";
import { logger } from "./logger.js";
import { appConfig } from "./config.js";
import {checkLoginStatus} from "./xhs/auth/checkLoginStatus.js";

const log = logger.child({ module: "main" });

async function main(): Promise<void> {
    const session = await createBrowser();

    try {
        const page = await getOrCreatePage(
            session.context,
            appConfig.xhs.baseUrl,
        );

        const searchPage = createSearchPage(page);
        await searchPage.open();
        const roleLocator = page.getByRole("textbox");

        const idLocator = page.locator("#search-input-in-feeds");

        log.info({
            roleCount: await roleLocator.count(),
            idCount: await idLocator.count(),
            idVisible: await idLocator.isVisible(),
        }, "Search input inspection");

    } finally {
        await session.close();
    }
}

main().catch((error: unknown) => {
    log.error({ err: error }, "Application failed");
    process.exitCode = 1;
});