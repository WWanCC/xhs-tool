
import { createBrowser } from "./browser/createBrowser.js";
import { getOrCreatePage } from "./browser/getOrCreatePage.js";

import { createSearchPage } from "./xhs/searchPage/createSearchPage.js";
import { createNoteList } from "./xhs/noteList/createNoteList.js";
import { createNotePage } from "./xhs/notePage/createNotePage.js";
import { createCommentEditor } from "./xhs/commentEditor/createCommentEditor.js";
import { createNoteTask } from "./tasks/createNoteTask.js";
import { waitForDraftReview } from "./tasks/waitForDraftReview.js";

import { waitForManualLogin } from "./xhs/auth/waitForManualLogin.js";
import { checkLoginStatus } from "./xhs/auth/checkLoginStatus.js";

import { logger } from "./logger.js";
import { appConfig, validateRandomConfig } from "./config.js";

const log = logger.child({ module: "main" });

async function main(): Promise<void> {
    validateRandomConfig();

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
        const keyword = appConfig.task.keyword;

        await searchPage.search(keyword);

        log.info({ keyword }, "Search completed");

        // 搜索页始终保留，整个任务只创建一个独立详情页。
        const detailPage = await session.context.newPage();
        try {
            const notePage = createNotePage(detailPage);
            const task = createNoteTask(noteList, notePage);
            const result = await task.run(appConfig.comment.enabled ? {
                editor: createCommentEditor(detailPage),
                text: appConfig.comment.draftText,
                // review: message => waitForDraftReview(detailPage, message),
                review: async () => {},
            } : undefined);

            log.info(result, "Note task finished");
            if (result.reason !== "target" && result.reason !== "end") {
                process.exitCode = 1;
            }
        } finally {
            if (!detailPage.isClosed()) await detailPage.close();
        }
    } finally {
        await session.close();
    }
}

main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    log.error({ message: message.replace(/https?:\/\/[^\s"]+/g, "[URL]") }, "Application failed");
    process.exitCode = 1;
});
