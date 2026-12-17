
import { createBrowser } from "./browser/createBrowser.js";
import { getOrCreatePage } from "./browser/getOrCreatePage.js";
import { createSearchPage } from "./xhs/searchPage/createSearchPage.js";
import { waitForManualLogin } from "./xhs/auth/waitForManualLogin.js";
import { checkLoginStatus } from "./xhs/auth/checkLoginStatus.js";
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

        // 检测登录状态
        let isLoggedIn = await checkLoginStatus(page);

        if (!isLoggedIn) {
            await waitForManualLogin();

            isLoggedIn = await checkLoginStatus(page);
        }

        if (!isLoggedIn) {
            throw new Error("XHS login failed");
        }

        log.info("Login verified");

        // 记录搜索前的 URL
        const previousUrl = page.url();

// 等待 URL 变化，同时执行搜索
        await Promise.all([
            page.waitForURL(
                url => url.href !== previousUrl,
                {
                    timeout: appConfig.timeout.navigation,
                },
            ),

            searchPage.search("AI漫剧"),

        ]);

// 搜索完成后读取 URL
        log.info({ url: page.url() }, "Search navigation completed");
        await page.pause();
    } finally {
        await session.close();
    }
}

main().catch((error: unknown) => {
    log.error({ err: error }, "Application failed");
    process.exitCode = 1;
});
