import { setTimeout as sleep } from "node:timers/promises";
import type { XhsSearchPage } from "../xhs/pages/XhsSearchPage.js";
import type { CommentEditor } from "../xhs/components/CommentEditor.js";
import type { NoteDetailPanel } from "../xhs/components/NoteDetailPanel.js";
import type { NoteProgressStore } from "./NoteProgressStore.js";
import type { TaskController } from "./TaskController.js";
import type { CommentSubmit } from "../xhs/components/CommentSubmit.js";
import { createLogger } from "../logger/index.js";

const logger = createLogger("NoteBatchProcessor");

export type ProcessingEndReason =
  | "target-reached"
  | "user-stopped"
  | "search-exhausted";

export interface ProcessingSummary {
  targetCount: number;
  processedThisRun: number;
  totalProcessedForKeyword: number;
  endReason: ProcessingEndReason;
}

/** 通过参数传入依赖，业务循环不负责创建浏览器或页面对象。 */
export interface ProcessNoteBatchesOptions {
  searchPage: XhsSearchPage;
  commentEditor: CommentEditor;
  commentSubmit: CommentSubmit;
  noteDetailPanel: NoteDetailPanel;
  progressStore: NoteProgressStore;
  targetCount: number;
  taskController: TaskController;
  commentText: string;
}

/** 固定停留属于任务流程策略，不属于页面操作。 */
async function waitFixedDuration(duration = 3000): Promise<number> {
  if (!Number.isSafeInteger(duration) || duration < 0) {
    throw new Error(`固定停留时间不合法：${duration}`);
  }

  logger.info({ duration }, "开始笔记详情固定停留");

  await sleep(duration);

  logger.info({ duration }, "笔记详情固定停留完成");

  return duration;
}

/**
 * 任务编排：检查任务状态、读取当前 DOM ID、排除历史记录，
 * 按原有流程打开、激活、填入草稿、关闭、持久化和统计。
 * 此处没有页面 CSS 选择器，也不发布评论。
 * 已处理 ID 表示草稿流程完成，不表示网站已保存或发布评论。
 */
export async function processNoteBatches({
  searchPage,
  commentEditor,
  noteDetailPanel,
  progressStore,
  targetCount,
  taskController,
  commentText,
  commentSubmit,
}: ProcessNoteBatchesOptions): Promise<ProcessingSummary> {
  // 1. 获取首批笔记数量
  const initialNoteCount = await searchPage.getNoteCount();

  logger.info(
    {
      initialNoteCount,
      targetCount,
    },
    "首批笔记加载完成，准备开始处理",
  );

  // 2. 获取当前关键词历史处理记录
  const processedNoteIds = progressStore.processedNoteIds;

  logger.info(
    {
      restoredProcessedCount: progressStore.processedCount,
      targetCount,
      progressFile: progressStore.storagePath,
    },
    "已恢复当前关键词的历史处理进度",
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

    const canContinue = await taskController.checkpoint();

    if (!canContinue) {
      endReason = "user-stopped";

      logger.info("收到停止请求，结束笔记遍历");

      break;
    }

    // ==============================
    // 1. 重新读取当前 DOM
    // ==============================

    const currentNoteIds = await searchPage.getNoteIds();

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
        noteId !== null && !processedNoteIds.has(noteId),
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
        "开始处理下一篇笔记",
      );

      // ==============================
      // 3. 根据 ID 打开笔记
      // ==============================

      const openedNoteId = await searchPage.openNoteById(nextNoteId);

      // 再次验证 ID
      if (openedNoteId !== nextNoteId) {
        throw new Error(
          `目标笔记 ID 不匹配：预期 ${nextNoteId}，实际 ${openedNoteId}`,
        );
      }

      // ==============================
      // 4. 点击评论输入框
      // ==============================

      await commentEditor.activate();

      // ==============================
      // 5. 填入固定评论
      // ==============================

      await commentEditor.fill(commentText);

      // ==============================
      // 6. 点击发送评论
      // ==============================
      await commentSubmit.clickSubmitButton();


      logger.info(
        {
          noteId: openedNoteId,
          comment: commentText,
        },
        "评论文本已填入，准备关闭当前笔记并继续遍历",
      );

      // 固定停留后关闭详情，再记录当前笔记 ID。
      await waitFixedDuration(dwellTime);

      // ==============================
      // 6. 关闭笔记详情
      // ==============================

      await noteDetailPanel.close();

      // ==============================
      // 7. 持久化
      // ==============================

      const wasRecorded = await progressStore.markProcessed(openedNoteId);

      if (!wasRecorded) {
        throw new Error(`笔记 ID 已经存在于持久化记录中：${openedNoteId}`);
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
          totalPersistedForKeyword: progressStore.processedCount,

          processedNoteId: openedNoteId,
        },
        "当前笔记评论文本已填入并关闭，进度已保存",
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
          "已达到本次预设处理数量",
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
      "当前 DOM 中没有新的未处理笔记",
    );

    // ==============================
    // 11. 检查搜索结果是否耗尽
    // ==============================

    if (consecutiveEmptyScrolls >= maxConsecutiveEmptyScrolls) {
      endReason = "search-exhausted";

      logger.warn(
        {
          consecutiveEmptyScrolls,
          processedThisRun: totalProcessed,
        },
        "连续多次滚动没有发现新笔记，停止遍历",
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
      "准备滚动加载下一批笔记",
    );

    // ==============================
    // 14. 执行滚动
    // ==============================

    await searchPage.scrollDown(scrollDistance);

    // 滚动期间可能收到停止请求
    if (!(await taskController.checkpoint())) {
      endReason = "user-stopped";

      break;
    }

    // ==============================
    // 15. 等待新笔记出现
    // ==============================

    const hasNewNotes = await searchPage.waitForUnprocessedNotes(
      [...processedNoteIds],
      newNotesWaitTimeout,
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
        "发现新笔记，开始下一批",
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
        "滚动后暂未发现新笔记",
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

    totalProcessedForKeyword: progressStore.processedCount,

    endReason,
  };

  logger.info(summary, "笔记处理任务结束");

  return summary;
}
