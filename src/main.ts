import { createBrowser } from "./browser/createBrowser.js";
import { getOrCreatePage } from "./browser/getOrCreatePage.js";
import { createSearchPage } from "./xhs/searchPage/createSearchPage.js";
import { waitForManualLogin } from "./xhs/auth/waitForManualLogin.js";
import { logger } from "./logger.js";
import { appConfig } from "./config.js";

const log = logger.child({ module: "main" });

async function main(): Promise<void> {
    const session = await createBrowser();

    try {
        const page = await getOrCreatePage(
            session.context,
            appConfig.xhs.baseUrl,
        );

        const searchPage = createSearchPage(page);

        // 打开小红书
        await searchPage.open();

        // 等待人工登录
        await waitForManualLogin();

        log.info("Login step completed, ready for next task");

    } finally {
        await session.close();
    }
}

main().catch((error: unknown) => {
    log.error({ err: error }, "Application failed");
    process.exitCode = 1;
});