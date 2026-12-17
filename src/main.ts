
import { createBrowser } from "./browser/createBrowser.js";
import { getOrCreatePage } from "./browser/getOrCreatePage.js";

import { createSearchPage } from "./xhs/searchPage/createSearchPage.js";
import { createNoteList } from "./xhs/noteList/createNoteList.js";
import { createNotePage } from "./xhs/notePage/createNotePage.js";

import { waitForManualLogin } from "./xhs/auth/waitForManualLogin.js";
import { checkLoginStatus } from "./xhs/auth/checkLoginStatus.js";

import { logger } from "./logger.js";
import { appConfig } from "./config.js";

const log = logger.child({ module: "main" });

async function main(): Promise<void> {
    // 1. 创建浏览器
    const session = await createBrowser();

    try {
        // 2. 获取页面
        const page = await getOrCreatePage(
            session.context,
            appConfig.xhs.baseUrl,
        );

        // 3. 创建业务模块
        const searchPage = createSearchPage(page);
        const noteList = createNoteList(page);
        const notePage = createNotePage(page);

        // 4. 打开小红书
        await searchPage.open();

        // 5. 检查登录状态
        let isLoggedIn = await checkLoginStatus(page);

        if (!isLoggedIn) {
            await waitForManualLogin();
            isLoggedIn = await checkLoginStatus(page);
        }

        if (!isLoggedIn) {
            throw new Error("XHS login failed");
        }

        log.info("Login verified");

        // 6. 搜索关键词
        const keyword = "AI漫剧";

        await searchPage.search(keyword);

        log.info({ keyword }, "Search completed");

        // 7. 获取当前页面笔记 ID
        const noteIds = await noteList.getIds();

        log.info({
            count: noteIds.length,
            noteIds,
        }, "Current note IDs collected");

        // 8. 检查是否获取到笔记
        const firstNoteId = noteIds[0];

        if (!firstNoteId) {
            throw new Error("No note IDs found");
        }

        // 9. 打开第一篇笔记
        await notePage.open(firstNoteId);

        log.info({
            noteId: firstNoteId,
            url: page.url(),
        }, "Note navigation completed");

        // 10. 暂停，人工观察详情
        await page.pause();

        // 11. 关闭笔记
        await notePage.close();

        // 12. 验证搜索列表恢复
        const restoredIds = await noteList.getIds();

        log.info({
            count: restoredIds.length,
            firstNoteId: restoredIds[0],
        }, "Search list restored");

    } finally {
        // 13. 关闭浏览器
        await session.close();
    }
}

main().catch((error: unknown) => {
    log.error({ err: error }, "Application failed");

    process.exitCode = 1;
});
