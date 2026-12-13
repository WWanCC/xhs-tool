import { appConfig } from "./config/appConfig.js";
import { BrowserManager } from "./browser/BrowserManager.js";
import { XhsPage } from "./pages/XhsPage.js";
import { NoteProgressStore } from "./services/NoteProgressStore.js";
import { TaskController } from "./services/TaskController.js";
import { createLogger } from "./logger/index.js";

import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

const logger = createLogger("main");

const COMMENT_TEXT = "给你点赞";

// ==============================
// 类型定义
// ==============================

type ProcessingEndReason =
  | "target-reached"
  | "user-stopped"
  | "search-exhausted";

interface ProcessingSummary {
  targetCount: number;
  processedThisRun: number;
  totalProcessedForKeyword: number;
  endReason: ProcessingEndReason;
}

// ==============================
// 终端交互
// ==============================

// 获取用户输入
async function askQuestion(
  message: string
): Promise<string> {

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

    logger.warn(
      "搜索关键词不能为空，请重新输入"
    );
  }
}

// 获取本次计划处理数量
async function askPositiveInteger(
  message: string
): Promise<number> {

  while (true) {

    const rawValue = (
      await askQuestion(message)
    ).trim();

    const value = Number(rawValue);

    if (
      Number.isSafeInteger(value) &&
      value > 0
    ) {
      return value;
    }

    logger.warn(
      "请输入大于 0 的安全整数"
    );
  }
}

// ==============================
// 动态批次处理
// ==============================

async function processNoteBatches(
  xhsPage: XhsPage,
  progressStore: NoteProgressStore,
  targetCount: number,
  taskController: TaskController
): Promise<ProcessingSummary> {

  // 1. 获取首批笔记数量
  const initialNoteCount = await xhsPage.getNoteCount();

  logger.info(
    {
      initialNoteCount,
      targetCount,
    },
    "首批笔记加载完成，准备开始处理"
  );

  // 2. 获取当前关键词历史处理记录
  const processedNoteIds = progressStore.processedNoteIds;

  logger.info(
    {
      restoredProcessedCount: progressStore.processedCount,
      targetCount,
      progressFile: progressStore.storagePath,
    },
    "已恢复当前关键词的历史处理进度"
  );

  // ==============================
  // 处理参数
  // ==============================

  // 固定滚动距离
  const scrollDistance = 800;

  // 新笔记等待时间
  const newNotesWaitTimeout = 8000;

  // 连续没有发现新笔记的最大次数
  const maxConsecutiveEmptyScrolls = 3;

  // 笔记详情固定停留时间
  const dwellTime = 3000;

  // ==============================
  // 统计信息
  // ==============================

  // 本次运行新增处理数量
  let totalProcessed = 0;

  // 当前批次
  let batchNumber = 1;

  // 连续未发现新笔记次数
  let consecutiveEmptyScrolls = 0;

  // 当前批次处理数量
  let processedInCurrentBatch = 0;

  // 默认结束原因
  let endReason: ProcessingEndReason = "search-exhausted";

  // ==============================
  // 开始动态批次循环
  // ==============================

  while (totalProcessed < targetCount) {

    // ==============================
    // 0. 检查暂停 / 停止状态
    // ==============================

    const canContinue =
      await taskController.checkpoint();

    if (!canContinue) {

      endReason = "user-stopped";

      logger.info(
        "收到停止请求，结束笔记遍历"
      );

      break;
    }

    // ==============================
    // 1. 重新读取当前 DOM
    // ==============================

    const currentNoteIds = await xhsPage.getNoteIds();

    // DOM 读取过程中也可能收到暂停或停止请求
    if (!(await taskController.checkpoint())) {

      endReason = "user-stopped";

      break;
    }

    // ==============================
    // 2. 查找下一篇未处理笔记
    // ==============================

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
          targetCount,
          progress: `${totalProcessed}/${targetCount}`,
          domCount: currentNoteIds.length,
          historicalCount: progressStore.processedCount,
        },
        "开始处理下一篇笔记"
      );

      // ==============================
      // 3. 根据 ID 打开笔记
      // ==============================

      const openedNoteId =
        await xhsPage.openNoteById(nextNoteId);

      // 再次验证 ID
      if (openedNoteId !== nextNoteId) {

        throw new Error(
          `目标笔记 ID 不匹配：预期 ${nextNoteId}，实际 ${openedNoteId}`
        );
      }

      // ==============================
      // 4. 点击评论输入框
      // ==============================

      await xhsPage.clickCommentInput();

      // ==============================
      // 5. 填入固定评论
      // ==============================

      await xhsPage.fillCommentInput(COMMENT_TEXT);

      logger.info(
        {
          noteId: openedNoteId,
          comment: COMMENT_TEXT,
        },
        "评论文本已填入，准备关闭当前笔记并继续遍历"
      );

      // 固定停留后关闭详情，再记录当前笔记 ID。
      await xhsPage.waitFixedDuration(dwellTime);

      // ==============================
      // 6. 关闭笔记详情
      // ==============================

      await xhsPage.closeNoteDetail();

      // ==============================
      // 7. 持久化
      // ==============================

      const wasRecorded =
        await progressStore.markProcessed(openedNoteId);

      if (!wasRecorded) {

        throw new Error(
          `笔记 ID 已经存在于持久化记录中：${openedNoteId}`
        );
      }

      // ==============================
      // 8. 更新本次统计
      // ==============================

      totalProcessed++;

      processedInCurrentBatch++;

      logger.info(
        {
          batchNumber,
          processedInCurrentBatch,

          // 本次新增数量
          processedThisRun: totalProcessed,

          // 本次目标
          targetCount,

          // 当前关键词累计数量
          totalPersistedForKeyword:
            progressStore.processedCount,

          processedNoteId: openedNoteId,
        },
        "当前笔记评论文本已填入并关闭，进度已保存"
      );

      // ==============================
      // 9. 检查是否达到目标
      // ==============================

      if (totalProcessed >= targetCount) {

        endReason = "target-reached";

        logger.info(
          {
            targetCount,
            processedThisRun: totalProcessed,
          },
          "已达到本次预设处理数量"
        );

        break;
      }

      // ==============================
      // 10. 检查暂停 / 停止
      // ==============================

      if (!(await taskController.checkpoint())) {

        endReason = "user-stopped";

        break;
      }

      // 继续处理下一篇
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
        targetCount,
      },
      "当前 DOM 中没有新的未处理笔记"
    );

    // ==============================
    // 11. 检查搜索结果是否耗尽
    // ==============================

    if (
      consecutiveEmptyScrolls >=
      maxConsecutiveEmptyScrolls
    ) {

      endReason = "search-exhausted";

      logger.warn(
        {
          consecutiveEmptyScrolls,
          processedThisRun: totalProcessed,
        },
        "连续多次滚动没有发现新笔记，停止遍历"
      );

      break;
    }

    // ==============================
    // 12. 检查暂停 / 停止
    // ==============================

    if (!(await taskController.checkpoint())) {

      endReason = "user-stopped";

      break;
    }

    // ==============================
    // 13. 使用固定滚动距离
    // ==============================

    logger.info(
      {
        scrollDistance,
        batchNumber,
      },
      "准备滚动加载下一批笔记"
    );

    // ==============================
    // 14. 执行滚动
    // ==============================

    await xhsPage.scrollDown(scrollDistance);

    // 滚动期间可能收到停止请求
    if (!(await taskController.checkpoint())) {

      endReason = "user-stopped";

      break;
    }

    // ==============================
    // 15. 等待新笔记出现
    // ==============================

    const hasNewNotes =
      await xhsPage.waitForUnprocessedNotes(
        [...processedNoteIds],
        newNotesWaitTimeout
      );

    // 等待期间也可能收到暂停 / 停止请求
    if (!(await taskController.checkpoint())) {

      endReason = "user-stopped";

      break;
    }

    // ==============================
    // 16. 判断是否发现新笔记
    // ==============================

    if (hasNewNotes) {

      batchNumber++;

      processedInCurrentBatch = 0;

      consecutiveEmptyScrolls = 0;

      logger.info(
        {
          batchNumber,
          processedThisRun: totalProcessed,
          targetCount,
        },
        "发现新笔记，开始下一批"
      );

    } else {

      consecutiveEmptyScrolls++;

      logger.warn(
        {
          consecutiveEmptyScrolls,
          maxConsecutiveEmptyScrolls,
          processedThisRun: totalProcessed,
          targetCount,
        },
        "滚动后暂未发现新笔记"
      );
    }
  }

  // ==============================
  // 最终结束原因
  // ==============================

  if (totalProcessed >= targetCount) {
    endReason = "target-reached";
  }

  // ==============================
  // 返回统计信息
  // ==============================

  const summary: ProcessingSummary = {
    targetCount,

    processedThisRun: totalProcessed,

    totalProcessedForKeyword:
      progressStore.processedCount,

    endReason,
  };

  logger.info(
    summary,
    "笔记处理任务结束"
  );

  return summary;
}

// ==============================
// 主程序
// ==============================

async function main(): Promise<void> {

  logger.info("程序开始运行");

  // 1. 创建浏览器管理器
  await using manager = new BrowserManager(
    appConfig.browser
  );

  // 2. 启动浏览器
  const { page } = await manager.start();

  // 3. 创建小红书页面对象
  const xhsPage = new XhsPage(page);

  // 4. 打开小红书
  await xhsPage.open(appConfig.baseUrl);

  // 5. 等待人工登录
  logger.info(
    "等待登录，登录后按 Enter 继续"
  );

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

  // 7. 获取搜索关键词
  const keyword = await askKeyword();

  logger.info(
    { keyword },
    "已获取搜索关键词"
  );

  // 8. 加载历史处理记录
  const progressStore =
    await NoteProgressStore.open(keyword);

  logger.info(
    {
      keyword,
      progressFile: progressStore.storagePath,
      restoredProcessedCount:
        progressStore.processedCount,
    },
    "当前关键词的断点续接信息已准备完成"
  );

  // ==============================
  // 本次任务数量
  // ==============================

  // 输入本次新增处理数量
  const targetCount = await askPositiveInteger(
    "\n请输入本次新增处理数量："
  );

  logger.info(
    {
      keyword,
      targetCount,
      comment: COMMENT_TEXT,
      historicalCount: progressStore.processedCount,
    },
    "已确定批量草稿填入任务目标"
  );

  stdout.write(
    "\n========== 批量草稿填入任务 ==========\n" +
    `搜索关键词：${keyword}\n` +
    `历史累计：${progressStore.processedCount}\n` +
    `本次目标：${targetCount} 篇\n` +
    `评论内容：${COMMENT_TEXT}\n` +
    `预计累计：${progressStore.processedCount + targetCount}\n` +
    "只填入文本，不发送评论；关闭后记录已处理 ID。\n" +
    "======================================\n"
  );

  // ==============================
  // 搜索
  // ==============================

  // 10. 直接输入搜索关键词
  logger.info("开始输入搜索关键词");

  await xhsPage.typeSearchKeyword(keyword);

  // 11. 提交搜索
  logger.info("准备提交搜索");

  await xhsPage.submitSearch();

  // 12. 获取搜索结果页面信息
  const searchPageInfo = await xhsPage.getPageInfo();

  logger.info(
    searchPageInfo,
    "搜索结果页面加载完成"
  );

  // ==============================
  // 任务控制
  // ==============================

  // 13. 启动终端命令监听
  const taskController = new TaskController();

  taskController.start();

  let summary: ProcessingSummary;

  try {

    // 14. 开始处理笔记
    summary = await processNoteBatches(
      xhsPage,
      progressStore,
      targetCount,
      taskController
    );

  } finally {

    // 15. 无论正常结束还是发生异常，都关闭终端监听
    taskController.close();
  }

  // ==============================
  // 任务结果
  // ==============================

  const endReasonMessages: Record<
    ProcessingEndReason,
    string
  > = {
    "target-reached": "已达到本次预设处理数量",
    "user-stopped": "用户主动停止任务",
    "search-exhausted": "搜索结果没有更多未处理笔记",
  };

  logger.info(
    summary,
    endReasonMessages[summary.endReason]
  );

  stdout.write(
    "\n========== 本次任务结束 ==========\n" +
    `搜索关键词：${keyword}\n` +
    `计划处理：${summary.targetCount} 篇\n` +
    `本次新增：${summary.processedThisRun} 篇\n` +
    `关键词累计：${summary.totalProcessedForKeyword} 篇\n` +
    `评论内容：${COMMENT_TEXT}\n` +
    "发送状态：未发送\n" +
    `结束原因：${endReasonMessages[summary.endReason]}\n` +
    "==================================\n"
  );

  // 16. 等待人工确认
  await askQuestion(
    "\n请检查浏览器及任务结果，确认后按 Enter 结束程序...\n"
  );

  logger.info(
    "当前业务流程执行完成"
  );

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