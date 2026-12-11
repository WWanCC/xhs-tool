
import { appConfig } from "./config/appConfig.js";
import { BrowserManager } from "./browser/BrowserManager.js";
import { XhsPage } from "./pages/XhsPage.js";
import { createLogger } from "./logger/index.js";

import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

const logger = createLogger("main");

// 等待用户按下 Enter
async function waitForEnter(message: string): Promise<void> {
  const rl = createInterface({
    input: stdin,
    output: stdout,
  });

  try {
    await rl.question(message);
  } finally {
    rl.close();
  }
}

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
  logger.info("等待用户完成登录");

  await waitForEnter(
    "\n浏览器已经打开，请完成小红书登录。\n" +
    "确认已经登录后，回到终端按 Enter 继续执行程序...\n"
  );

  // 6. 获取登录后的页面信息
  const pageInfo = await xhsPage.getPageInfo();

  logger.info(
    pageInfo,
    "人工登录确认后的页面状态"
  );

  // 7. 随机间隔逐字输入搜索关键词
  logger.info("开始输入搜索关键词");

  await xhsPage.typeSearchKeyword(
    "猫咪玩具",
    80,
    250
  );

  // 8. 等待人工检查
  await waitForEnter(
    "\n关键词输入完成，请检查浏览器。\n" +
    "确认后回到终端按 Enter 结束程序...\n"
  );

  logger.info("当前业务流程执行完成");

  // main() 结束时，await using 自动释放浏览器
}

// 程序入口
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
