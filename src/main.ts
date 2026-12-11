
import { appConfig } from "./config/appConfig.js";
import { BrowserManager } from "./browser/BrowserManager.js";
import { XhsPage } from "./pages/XhsPage.js";
import { createLogger } from "./logger/index.js";

import type { Page } from "playwright";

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
// 点击第一篇笔记
// ==============================

async function openFirstNote(page: Page): Promise<void> {
  logger.info("开始定位第一篇笔记");

  // 1. 定位所有笔记封面链接
  const coverLinks = page.locator(
    'a.cover[href^="/search_result/"]'
  );

  // 2. 等待第一篇笔记出现
  await coverLinks.first().waitFor({
    state: "visible",
    timeout: 15000,
  });

  // 3. 统计当前 DOM 中的笔记数量
  const count = await coverLinks.count();

  logger.info(
    { count },
    "当前 DOM 中找到的笔记数量"
  );

  if (count === 0) {
    throw new Error("没有找到笔记");
  }

  // 4. 获取第一篇笔记的封面链接
  const firstCover = coverLinks.first();

  // 5. 获取笔记详情链接
  const noteHref = await firstCover.getAttribute("href");

  if (!noteHref) {
    throw new Error("第一篇笔记没有详情链接");
  }

  // 6. 解析笔记链接
  const noteUrl = new URL(noteHref, page.url());

  // 提取笔记 ID
  const pathSegments = noteUrl.pathname
    .split("/")
    .filter(Boolean);

  const noteId = pathSegments[pathSegments.length - 1];

  if (!noteId) {
    throw new Error("无法从笔记链接中提取笔记 ID");
  }

  // 7. 允许两种详情页路径
  const expectedPaths = new Set([
    `/search_result/${noteId}`,
    `/explore/${noteId}`,
  ]);

  logger.info(
    {
      noteHref,
      noteId,
      expectedPaths: [...expectedPaths],
    },
    "已获取第一篇笔记信息"
  );

  // 8. 定位笔记详情弹层
  const detailMask = page.locator(
    ".note-detail-mask"
  );

  // 9. 创建 URL 等待任务
  // 注意：先创建 Promise，不要立即 await
  const navigationPromise = page.waitForURL(
    (url) => expectedPaths.has(url.pathname),
    {
      timeout: 15000,
      waitUntil: "commit",
    }
  );

  // 10. 点击封面，同时等待 URL 变化
  await Promise.all([
    navigationPromise,
    firstCover.click(),
  ]);

  // 11. 等待笔记详情弹层真正出现
  await detailMask.waitFor({
    state: "visible",
    timeout: 15000,
  });

  // 12. 获取笔记详情页面信息
  const pageInfo = {
    url: page.url(),
    title: await page.title(),
  };

  logger.info(
    {
      ...pageInfo,
      noteId,
    },
    "第一篇笔记详情打开成功"
  );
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
  logger.info("等待用户完成登录");

  await askQuestion(
    "\n浏览器已经打开，请完成小红书登录。\n" +
    "确认已经登录后，回到终端按 Enter 继续执行程序...\n"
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

  // 9. 提交搜索并等待 URL 变化
  logger.info("准备提交搜索");

  await xhsPage.submitSearch();

  // 10. 获取搜索结果页面信息
  const searchPageInfo = await xhsPage.getPageInfo();

  logger.info(
    searchPageInfo,
    "搜索结果页面加载完成"
  );

  // 11. 点击第一篇笔记
  await openFirstNote(page);

  // 12. 等待人工检查笔记详情
  await askQuestion(
    "\n第一篇笔记已经打开，请检查浏览器中的悬浮详情。\n" +
    "检查完成后回到终端按 Enter，程序将随机点击遮罩区域关闭笔记...\n"
  );

  // 13. 随机点击遮罩空白区域，关闭笔记
  await xhsPage.closeNoteDetail();

  // 14. 等待人工检查关闭结果
  await askQuestion(
    "\n笔记详情已经关闭，请检查搜索结果页面。\n" +
    "确认后回到终端按 Enter 结束程序...\n"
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
