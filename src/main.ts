
import { appConfig } from "./config/appConfig.js";
import { BrowserManager } from "./browser/BrowserManager.js";
import { createLogger } from "./logger/index.js";

import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

const logger = createLogger("main");

// 等待人工确认
async function waitForManualConfirmation(): Promise<void> {
  const rl = createInterface({
    input: stdin,
    output: stdout,
  });

  try {
    await rl.question(
      "\n请检查浏览器中的小红书登录状态。\n如果尚未登录，请先在浏览器中手动登录。\n确认完成后，回到这里按 Enter 关闭浏览器...",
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
    "页面加载完成",
  );

  // 4. 等待人工检查登录状态
  logger.info("浏览器保持打开，等待人工检查登录状态");

  await waitForManualConfirmation();

  // 5. 人工确认完成
  logger.info("人工检查结束，程序准备关闭浏览器");

  logger.info("程序正常运行结束");

  // main() 作用域结束时，await using 自动释放浏览器
}

// 程序入口
main().catch((error: unknown) => {
  if (error instanceof Error) {
    logger.error({ err: error }, "程序运行失败");
  } else {
    logger.error(
      { thrownValue: String(error) },
      "程序运行失败",
    );
  }

  process.exitCode = 1;
});
