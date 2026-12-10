
import { appConfig } from "./config/appConfig.js";
import { BrowserManager } from "./browser/BrowserManager.js";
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
      "登录成功后，回到终端按 Enter 继续执行程序...\n"
    );
  } finally {
    rl.close();
  }
}

async function main(): Promise<void> {
  logger.info("程序开始运行");

  // 自动释放浏览器资源
  await using manager = new BrowserManager(appConfig.browser);

  // 1. 启动浏览器
  const { page } = await manager.start();

  // 2. 打开小红书
  logger.info("开始打开小红书");

  await page.goto(appConfig.baseUrl, {
    waitUntil: "domcontentloaded",
  });

  // 3. 输出页面信息
  logger.info(
    {
      url: page.url(),
      title: await page.title(),
    },
    "小红书页面加载完成"
  );

  // 4. 等待人工登录
  logger.info("等待用户完成登录");

  await waitForManualLogin();

  // 5. 用户按下 Enter，继续执行
  logger.info("收到用户确认，继续执行后续业务");

  // 6. 获取人工登录后的页面状态
  logger.info(
    {
      url: page.url(),
      title: await page.title(),
    },
    "人工登录确认后的页面状态"
  );

  // ==================================
  // 后续业务代码从这里开始
  // ==================================

  logger.info("人工登录阶段完成，准备进入业务流程");

  // TODO: 后续接入 XhsPage、登录状态检测、搜索等业务

  logger.info("当前业务流程执行完成");

  // main() 作用域结束时，await using 自动释放浏览器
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
