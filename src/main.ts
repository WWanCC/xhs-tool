
import { appConfig } from "./config/appConfig.js";
import { BrowserManager } from "./browser/BrowserManager.js";
import { XhsPage } from "./pages/XhsPage.js";
import { createLogger } from "./logger/index.js";

import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

const logger = createLogger("main");

// ==============================
// 终端交互
// ==============================

// 获取用户输入
async function askQuestion(message: string): Promise<string> {
  const rl = createInterface({
    input: stdin,
    output: stdout,
  });

  try {
    return await rl.question(message);
  } finally {
    rl.close();
  }
}

// 获取非空搜索关键词
async function askKeyword(): Promise<string> {
  while (true) {
    const keyword = (
      await askQuestion("\n请输入搜索关键词：")
    ).trim();

    if (keyword) {
      return keyword;
    }

    logger.warn("搜索关键词不能为空，请重新输入");
  }
}

// ==============================
// 主程序
// ==============================

async function main(): Promise<void> {
  logger.info("程序开始运行");

  // 1. 创建浏览器管理器
  await using manager = new BrowserManager(appConfig.browser);

  // 2. 启动浏览器
  const { page } = await manager.start();

  // 3. 创建小红书页面对象
  const xhsPage = new XhsPage(page);

  // 4. 打开小红书
  await xhsPage.open(appConfig.baseUrl);

  // 5. 等待人工登录
  logger.info("等待登录，登录后按 Enter 继续");

  await askQuestion(
    "\n等待登录...\n" +
    "请在浏览器中完成小红书登录，登录后按 Enter 继续。\n"
  );

  // 6. 获取登录后的页面信息
  const pageInfo = await xhsPage.getPageInfo();

  logger.info(
    pageInfo,
    "人工登录确认后的页面状态"
  );

  // 7. 获取用户输入的搜索关键词
  const keyword = await askKeyword();

  logger.info(
    { keyword },
    "已获取用户搜索关键词"
  );

  // 8. 随机间隔逐字输入
  logger.info("开始输入搜索关键词");

  await xhsPage.typeSearchKeyword(
    keyword,
    80,
    250
  );

  // 9. 提交搜索
  logger.info("准备提交搜索");

  await xhsPage.submitSearch();

  // 10. 获取搜索结果页面信息
  const searchPageInfo = await xhsPage.getPageInfo();

  logger.info(
    searchPageInfo,
    "搜索结果页面加载完成"
  );

  // 11. 获取当前 DOM 中的笔记数量
  const noteCount = await xhsPage.getNoteCount();

  logger.info(
    { noteCount },
    "当前搜索结果中的笔记数量"
  );

  // 12. 循环打开并关闭笔记
  for (let index = 0; index < noteCount; index++) {
    logger.info(
      {
        current: index + 1,
        total: noteCount,
        index,
      },
      "开始处理笔记"
    );

    // 打开指定索引的笔记
    await xhsPage.openNoteByIndex(index);

    // 关闭当前笔记
    await xhsPage.closeNoteDetail();

    logger.info(
      {
        current: index + 1,
        total: noteCount,
      },
      "当前笔记处理完成"
    );
  }

  // 13. 等待人工确认
  await askQuestion(
    "\n当前搜索结果中的笔记已经全部处理完成。\n" +
    "请检查浏览器，确认后按 Enter 结束程序...\n"
  );

  logger.info("当前业务流程执行完成");

  // main() 结束时，await using 自动释放浏览器
}

// ==============================
// 程序入口
// ==============================

main().catch((error: unknown) => {
  if (error instanceof Error) {
    logger.error(
      { err: error },
      "程序运行失败"
    );
  } else {
    logger.error(
      { thrownValue: String(error) },
      "程序运行失败"
    );
  }

  process.exitCode = 1;
});
