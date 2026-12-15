
import { chromium } from "playwright";
import pino from "pino";

const logger = pino({
    level: "info",
});

async function main(): Promise<void> {
    logger.info("Playwright V2 启动");

    const context = await chromium.launchPersistentContext(
        "./data/v2-profile",
        {
            headless: false,
        },
    );

    try {
        const page = await context.newPage();

        await page.setContent(`
            <!DOCTYPE html>
            <html lang="zh-CN">
                <head>
                    <title>Playwright V2</title>
                </head>
                <body>
                    <h1>V2 环境运行成功</h1>
                </body>
            </html>
        `);

        logger.info(
            { title: await page.title() },
            "Chromium 页面创建成功",
        );
    } finally {
        await context.close();
        logger.info("浏览器上下文已关闭");
    }
}

main().catch((error: unknown) => {
    logger.error({ err: error }, "程序运行失败");
    process.exitCode = 1;
});
