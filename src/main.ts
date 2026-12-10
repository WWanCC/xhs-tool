
import { appConfig } from "./config/appConfig.js";
import { BrowserManager } from "./browser/BrowserManager.js";
import { XhsPage } from "./pages/XhsPage.js";
import { createLogger } from "./logger/index.js";

import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

const logger = createLogger("main");

// 等待用户完成人工登录
async function waitForManualLogin(): Promise<void> {
  const rl = createInterface({
    input: stdin,
    output: stdout,
  });

  try {
    await rl.question(
      "\n浏览器已经打开，请完成小红书登录。\n" +
      "确认已经登录后，回到终端按 Enter 继续执行程序...\n"
    );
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

  await waitForManualLogin();

  // 6. 点击搜索框
  logger.info("开始点击搜索框");

  // await xhsPage.clickSearchInput();
  await xhsPage.clickSearchInput()

  // 7. 获取人工确认后的页面信息
  const pageInfo = await xhsPage.getPageInfo();

  logger.info(
    pageInfo,
    "人工登录确认后的页面状态"
  );

  // 8. 后续业务入口
  logger.info("人工登录阶段完成，准备进入业务流程");

  // TODO: 后续接入登录状态检测、搜索等业务

  logger.info("当前业务流程执行完成");

  // main() 结束时，await using 自动释放浏览器
}

// 程序入口
main().catch((error: unknown) => {
  if (error instanceof Error) {
    logger.error({ err: error }, "程序运行失败");
  } else {
    logger.error(
      { thrownValue: String(error) },
      "程序运行失败"
    );
  }

  process.exitCode = 1;
});
