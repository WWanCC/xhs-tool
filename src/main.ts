import { stdout } from "node:process";
import { appConfig } from "./config/appConfig.js";
import { BrowserManager } from "./browser/BrowserManager.js";
import { XhsSearchPage } from "./xhs/pages/XhsSearchPage.js";
import { CommentEditor } from "./xhs/components/CommentEditor.js";
import { NoteDetailPanel } from "./xhs/components/NoteDetailPanel.js";
import { NoteProgressStore } from "./tasks/NoteProgressStore.js";
import { TaskController } from "./tasks/TaskController.js";
import { CommentSubmit } from "./xhs/components/CommentSubmit.js";

import {
  processNoteBatches,
  type ProcessingEndReason,
  type ProcessingSummary,
} from "./tasks/NoteBatchProcessor.js";
import { askQuestion, askKeyword, askPositiveInteger } from "./cli/prompts.js";
import { createLogger } from "./logger/index.js";

const logger = createLogger("main");
const COMMENT_TEXT = "给你点赞";

/** 应用入口：初始化依赖、处理交互、调用任务服务并展示结果。 */
async function main(): Promise<void> {
  logger.info("程序开始运行");

  // 1. 创建浏览器管理器
  await using manager = new BrowserManager(appConfig.browser);

  // 2. 启动浏览器
  const { page } = await manager.start();

  // 3. 创建小红书页面对象
  // 三个对象共享同一个 Page，只是职责不同。
  const searchPage = new XhsSearchPage(page);
  const commentEditor = new CommentEditor(page);
  const noteDetailPanel = new NoteDetailPanel(page);
  const commentSubmit = new CommentSubmit(page);

  // 4. 打开小红书
  await searchPage.open(appConfig.baseUrl);

  // 5. 等待人工登录
  logger.info("等待登录，登录后按 Enter 继续");

  await askQuestion(
    "\n等待登录...\n" + "请在浏览器中完成小红书登录，登录后按 Enter 继续。\n",
  );

  // 6. 获取登录后的页面信息
  const pageInfo = await searchPage.getPageInfo();

  logger.info(pageInfo, "人工登录确认后的页面状态");

  // 7. 获取搜索关键词
  const keyword = await askKeyword();

  logger.info({ keyword }, "已获取搜索关键词");

  // 8. 加载历史处理记录
  const progressStore = await NoteProgressStore.open(keyword);

  logger.info(
    {
      keyword,
      progressFile: progressStore.storagePath,
      restoredProcessedCount: progressStore.processedCount,
    },
    "当前关键词的断点续接信息已准备完成",
  );

  // ==============================
  // 本次任务数量
  // ==============================

  // 输入本次新增处理数量
  const targetCount = await askPositiveInteger("\n请输入本次新增处理数量：");

  logger.info(
    {
      keyword,
      targetCount,
      comment: COMMENT_TEXT,
      historicalCount: progressStore.processedCount,
    },
    "已确定批量草稿填入任务目标",
  );

  stdout.write(
    "\n========== 批量草稿填入任务 ==========\n" +
      `搜索关键词：${keyword}\n` +
      `历史累计：${progressStore.processedCount}\n` +
      `本次目标：${targetCount} 篇\n` +
      `评论内容：${COMMENT_TEXT}\n` +
      `预计累计：${progressStore.processedCount + targetCount}\n` +
      "填入评论并点击发送；关闭后记录已处理 ID。\n" +
      "======================================\n",
  );

  // ==============================
  // 搜索
  // ==============================

  // 10. 直接输入搜索关键词
  logger.info("开始输入搜索关键词");

  await searchPage.typeSearchKeyword(keyword);

  // 11. 提交搜索
  logger.info("准备提交搜索");

  await searchPage.submitSearch();

  // 12. 获取搜索结果页面信息
  const searchPageInfo = await searchPage.getPageInfo();

  logger.info(searchPageInfo, "搜索结果页面加载完成");

  // ==============================
  // 任务控制
  // ==============================

  // 13. 启动终端命令监听
  const taskController = new TaskController();

  taskController.start();

  let summary: ProcessingSummary;

  try {
    // 14. 开始处理笔记
    summary = await processNoteBatches({
      searchPage,
      commentEditor,
      noteDetailPanel,
      commentSubmit,
      progressStore,
      targetCount,
      taskController,
      commentText: COMMENT_TEXT,
    });
  } finally {
    // 15. 无论正常结束还是发生异常，都关闭终端监听
    taskController.close();
  }

  // ==============================
  // 任务结果
  // ==============================

  const endReasonMessages: Record<ProcessingEndReason, string> = {
    "target-reached": "已达到本次预设处理数量",
    "user-stopped": "用户主动停止任务",
    "search-exhausted": "搜索结果没有更多未处理笔记",
  };

  logger.info(summary, endReasonMessages[summary.endReason]);

  stdout.write(
    "\n========== 本次任务结束 ==========\n" +
      `搜索关键词：${keyword}\n` +
      `计划处理：${summary.targetCount} 篇\n` +
      `本次新增：${summary.processedThisRun} 篇\n` +
      `关键词累计：${summary.totalProcessedForKeyword} 篇\n` +
      `评论内容：${COMMENT_TEXT}\n` +
      "发送状态：未发送\n" +
      `结束原因：${endReasonMessages[summary.endReason]}\n` +
      "==================================\n",
  );

  // 16. 等待人工确认
  await askQuestion("\n请检查浏览器及任务结果，确认后按 Enter 结束程序...\n");

  logger.info("当前业务流程执行完成");

  // main() 结束时，await using 自动释放浏览器
}

// ==============================
// 程序入口
// ==============================

main().catch((error: unknown) => {
  if (error instanceof Error) {
    logger.error({ err: error }, "程序运行失败");
  } else {
    logger.error({ thrownValue: String(error) }, "程序运行失败");
  }

  process.exitCode = 1;
});
