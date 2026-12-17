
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
        if (noteIds.length === 0) {
            throw new Error("No note IDs found");
        }

        // 9. 顺序遍历当前获取到的所有笔记
        for (const [index, noteId] of noteIds.entries()) {

            log.info({
                index: index + 1,
                total: noteIds.length,
                noteId,
            }, "Processing note");

            // 10. 打开当前笔记
            await notePage.open(noteId);

            // 11. 暂时不执行评论操作

            // 12. 关闭当前笔记
            await notePage.close();

            log.info({
                index: index + 1,
                total: noteIds.length,
                noteId,
            }, "Note processing completed");
        }

        // 13. 当前批次完成
        log.info({
            total: noteIds.length,
        }, "Current note list traversal completed");

    } finally {
        // 14. 关闭浏览器
        await session.close();
    }
}

main().catch((error: unknown) => {
    log.error({ err: error }, "Application failed");

    process.exitCode = 1;
});
