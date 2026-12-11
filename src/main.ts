
import { appConfig } from "./config/appConfig.js";
import { BrowserManager } from "./browser/BrowserManager.js";
import { XhsPage } from "./pages/XhsPage.js";
import { NoteProgressStore } from "./services/NoteProgressStore.js";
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
// 动态批次处理
// ==============================

async function processNoteBatches(
  xhsPage: XhsPage,
  progressStore: NoteProgressStore
): Promise<void> {

  // 1. 获取首批笔记数量
  const initialNoteCount = await xhsPage.getNoteCount();

  logger.info(
    { initialNoteCount },
    "首批 DOM 中找到的笔记数量"
  );

  // 2. 使用持久化的笔记 ID 作为唯一标识
  // 同一关键词重启程序后，会自动恢复之前的处理记录。
  const processedNoteIds = progressStore.processedNoteIds;

  logger.info(
    {
      restoredProcessedCount: processedNoteIds.size,
      progressFile: progressStore.storagePath,
    },
    "已恢复当前关键词的历史处理进度"
  );

  // ==============================
  // 处理参数
  // ==============================

  // 随机滚动距离
  const minScrollDistance = 600;
  const maxScrollDistance = 1000;

  // 新笔记等待时间
  const newNotesWaitTimeout = 8000;

  // 连续没有发现新笔记的最大次数
  const maxConsecutiveEmptyScrolls = 3;

  // 笔记详情随机停留时间
  const minDwellTime = 2000;
  const maxDwellTime = 5000;

  // ==============================
  // 统计信息
  // ==============================

  // totalProcessed 只统计本次运行新增处理的笔记。
  let totalProcessed = 0;
  let batchNumber = 1;
  let consecutiveEmptyScrolls = 0;
  let processedInCurrentBatch = 0;

  // ==============================
  // 开始动态批次循环
  // ==============================

  while (
    consecutiveEmptyScrolls < maxConsecutiveEmptyScrolls
  ) {

    // 每次循环重新读取当前 DOM 中的笔记 ID
    const currentNoteIds = await xhsPage.getNoteIds();

    // 找到第一篇尚未处理的笔记 ID
    const nextNoteId = currentNoteIds.find(
      (noteId): noteId is string =>
        noteId !== null &&
        !processedNoteIds.has(noteId)
    );

    // ==============================
    // 当前 DOM 存在未处理笔记
    // ==============================

    if (nextNoteId !== undefined) {

      logger.info(
        {
          batchNumber,
          noteId: nextNoteId,
          noteNumber: totalProcessed + 1,
          domCount: currentNoteIds.length,
          totalProcessed,
          restoredProcessedCount: processedNoteIds.size,
        },
        "开始根据笔记 ID 处理下一篇笔记"
      );

      // 1. 根据 ID 打开笔记
      const openedNoteId = await xhsPage.openNoteById(
        nextNoteId
      );

      // 2. 再次确认打开的 ID 正确
      if (openedNoteId !== nextNoteId) {
        throw new Error(
          `目标笔记 ID 不匹配：预期 ${nextNoteId}，实际 ${openedNoteId}`
        );
      }

      // 3. 笔记详情随机停留
      await xhsPage.waitRandomDuration(
        minDwellTime,
        maxDwellTime
      );

      // 4. 关闭当前笔记
      await xhsPage.closeNoteDetail();

      // 5. 只有详情成功关闭后，才写入持久化记录
      const wasRecorded = await progressStore.markProcessed(
        openedNoteId
      );

      if (!wasRecorded) {
        throw new Error(
          `实际打开的笔记 ID 已存在于持久化记录中：${openedNoteId}`
        );
      }

      totalProcessed++;
      processedInCurrentBatch++;

      logger.info(
        {
          batchNumber,
          processedInCurrentBatch,
          processedThisRun: totalProcessed,
          processedNoteId: openedNoteId,
          totalPersistedForKeyword: processedNoteIds.size,
        },
        "当前笔记处理完成，进度已保存"
      );

      // 继续读取当前 DOM
      continue;
    }

    // ==============================
    // 当前 DOM 没有未处理笔记
    // ==============================

    logger.info(
      {
        batchNumber,
        processedInCurrentBatch,
        processedThisRun: totalProcessed,
        totalPersistedForKeyword: processedNoteIds.size,
      },
      "当前 DOM 批次处理完成"
    );

    // 5. 随机生成滚动距离
    const scrollDistance =
      Math.floor(
        Math.random() *
        (maxScrollDistance - minScrollDistance + 1)
      ) + minScrollDistance;

    logger.info(
      {
        scrollDistance,
        batchNumber,
      },
      "准备滚动加载下一批笔记"
    );

    // 6. 执行向下滚动
    await xhsPage.scrollDown(scrollDistance);

    // 7. 等待新笔记出现
    const hasNewNotes =
      await xhsPage.waitForUnprocessedNotes(
        [...processedNoteIds],
        newNotesWaitTimeout
      );

    // ==============================
    // 检测到新笔记
    // ==============================

    if (hasNewNotes) {

      batchNumber++;
      processedInCurrentBatch = 0;
      consecutiveEmptyScrolls = 0;

      logger.info(
        {
          batchNumber,
          processedThisRun: totalProcessed,
        },
        "检测到新笔记，开始下一批"
      );

    } else {

      // ==============================
      // 没有检测到新笔记
      // ==============================

      consecutiveEmptyScrolls++;

      logger.warn(
        {
          consecutiveEmptyScrolls,
          maxConsecutiveEmptyScrolls,
          processedThisRun: totalProcessed,
        },
        "滚动后暂未发现新笔记"
      );
    }
  }

  // ==============================
  // 处理结束
  // ==============================

  logger.info(
    {
      processedThisRun: totalProcessed,
      batchNumber,
      consecutiveEmptyScrolls,
      totalPersistedForKeyword: processedNoteIds.size,
    },
    "连续多次滚动未发现新笔记，停止处理"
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

  // 8. 加载当前关键词的历史处理记录
  const progressStore = await NoteProgressStore.open(keyword);

  logger.info(
    {
      keyword,
      progressFile: progressStore.storagePath,
      restoredProcessedCount: progressStore.processedNoteIds.size,
    },
    "当前关键词的断点续接信息已准备完成"
  );

  // 9. 随机间隔逐字输入
  logger.info("开始输入搜索关键词");

  await xhsPage.typeSearchKeyword(
    keyword,
    80,
    250
  );

  // 10. 提交搜索
  logger.info("准备提交搜索");

  await xhsPage.submitSearch();

  // 11. 获取搜索结果页面信息
  const searchPageInfo = await xhsPage.getPageInfo();

  logger.info(
    searchPageInfo,
    "搜索结果页面加载完成"
  );

  // 12. 动态批次处理笔记
  await processNoteBatches(xhsPage, progressStore);

  // 13. 等待人工确认
  await askQuestion(
    "\n当前搜索结果中的笔记已经处理完成。\n" +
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
