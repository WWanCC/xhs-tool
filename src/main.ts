/**
 * main.ts：应用入口与业务流程编排层。
 * 本文件决定“先做什么、后做什么”，不直接操作小红书 DOM。
 * 页面动作交给 XhsPage；浏览器生命周期交给 BrowserManager；
 * JSON 历史记录交给 NoteProgressStore；暂停/恢复/停止交给 TaskController。
 * 这里主要学习 async/await、循环、条件判断、模块协作和异常处理。
 */
import { appConfig } from "./config/appConfig.js";
import { BrowserManager } from "./browser/BrowserManager.js";
import { XhsPage } from "./pages/XhsPage.js";
import { NoteProgressStore } from "./services/NoteProgressStore.js";
import { TaskController } from "./services/TaskController.js";
import { createLogger } from "./logger/index.js";

import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";

const logger = createLogger("main");

// 当前固定填入的文本。只表示写入编辑器，不代表已经发布。
const COMMENT_TEXT = "给你点赞";

// ==============================
// 类型定义
// ==============================

/**
 * 本次任务可能的结束原因。联合类型限制可用字符串，
 * 避免分支判断和日志映射出现拼写不一致。
 */
type ProcessingEndReason =
  | "target-reached"
  | "user-stopped"
  | "search-exhausted";

/**
 * 单次处理结果摘要。processNoteBatches() 返回它，main() 负责展示。
 */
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
/**
 * 封装一次终端提问。每次创建 readline interface，
 * finally 中关闭它，避免异常时遗留终端监听器。
 */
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
/**
 * 循环要求用户输入非空关键词。trim() 去除前后空格，
 * 空字符串不会进入后续搜索流程。
 */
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
/**
 * 获取大于 0 的安全整数。Number.isSafeInteger() 会排除小数、
 * NaN、Infinity 以及超出 JavaScript 安全整数范围的数字。
 */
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

/**
 * 核心业务循环：在已经打开搜索结果页的前提下逐篇处理笔记。
 *
 * 参数：
 * - xhsPage：页面操作对象，封装打开笔记、点击输入框、填入文本、关闭和滚动；
 * - progressStore：当前关键词的历史 ID 集合及 JSON 持久化入口；
 * - targetCount：本次计划新增处理数量，不是历史累计总数；
 * - taskController：提供暂停/恢复/停止检查点。
 *
 * 返回本次目标数、本次新增数、关键词累计数和结束原因。
 * 本函数不负责启动浏览器、人工登录或提交搜索。
 */
async function processNoteBatches(
  xhsPage: XhsPage,
  progressStore: NoteProgressStore,
  targetCount: number,
  taskController: TaskController
): Promise<ProcessingSummary> {

  // 1. 获取首批笔记数量
  // 获取当前 DOM 已渲染的首批笔记数量，用于日志和初始状态检查。
  // 虚拟列表可能只渲染部分卡片，因此它不是搜索结果总数。
  const initialNoteCount = await xhsPage.getNoteCount();

  logger.info(
    {
      initialNoteCount,
      targetCount,
    },
    "首批笔记加载完成，准备开始处理"
  );

  // 2. 获取当前关键词历史处理记录
  // 这是当前关键词已处理 ID 的只读 Set 引用。
  // NoteProgressStore 返回内部 Set；markProcessed() 会更新同一个 Set，
  // 所以本循环后续查重时能看到刚写入的 ID，无需每轮重新取值。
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
  // 当前批次策略参数先固定在函数内，方便教学时集中观察。
  // 等流程稳定后，再考虑统一抽到 appConfig，暂时不提前增加配置复杂度。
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
  // 以下变量统计本次运行过程；历史累计数量由 progressStore.processedCount 提供。
  // 两种统计口径不同，不要混用。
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

  // 本次新增数量未达到目标时持续循环。
  // 搜索结果耗尽或用户停止时，会通过 break 退出。
  while (totalProcessed < targetCount) {

    // ==============================
    // 0. 检查暂停 / 停止状态
    // ==============================

    // checkpoint 是协作式检查点，不会强行中断正在运行的 Playwright 操作。
    // 如果暂停，Promise 会等待恢复；如果停止，则返回 false。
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

    // 每轮重新读取当前 DOM，而不是复用旧数组。
    // 滚动加载会增加节点，虚拟列表也可能重建或替换节点。
    const currentNoteIds = await xhsPage.getNoteIds();

    // DOM 读取过程中也可能收到暂停或停止请求
    if (!(await taskController.checkpoint())) {

      endReason = "user-stopped";

      break;
    }

    // ==============================
    // 2. 查找下一篇未处理笔记
    // ==============================

    // 按当前 DOM 顺序寻找第一篇未处理笔记。
    // 类型谓词 noteId is string 将过滤结果收窄为 string，排除 null。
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

      // 页面对象返回它实际打开并校验过的 ID。
      // main 再与目标 ID 比较，构成业务层的第二道校验。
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

      // 页面定位和焦点处理全部封装在 XhsPage；
      // main 不需要知道评论框的 CSS 选择器和具体 DOM 结构。
      await xhsPage.clickCommentInput();

      // ==============================
      // 5. 填入固定评论
      // ==============================

      // 当前只填入文本并验证，不点击发布按钮。
      // TODO（练习：人工确认后发布，先限制为单篇）：
      // 1. 在 XhsPage 新增独立 submitComment()，不要把输入和发布混成一个方法。
      // 2. 通过页面 DOM/可访问性信息确认发布按钮，再检查唯一、可见、可用。
      // 3. main 在这里加入人工确认：只有用户明确输入 y 才调用发布方法。
      // 4. 点击后等待明确成功反馈，并确认评论列表出现目标内容；
      //    不能把输入框清空、按钮消失或 click() 未报错当成成功。
      // 5. 只有发布成功后才记录“已发布”；取消或失败不能写成成功。
      // 6. 先完成单篇、人工确认、可验证流程，不直接实现无人值守批量发布。
      await xhsPage.fillCommentInput(COMMENT_TEXT);

      logger.info(
        {
          noteId: openedNoteId,
          comment: COMMENT_TEXT,
        },
        "评论文本已填入，准备关闭当前笔记并继续遍历"
      );

      // 固定停留后关闭详情，再记录当前笔记 ID。
      // 固定停留只是时间延迟，不是发布成功验证，也不保证网站保存了草稿。
      // 关闭详情后，未发送的输入文本通常不会保留在编辑器中。
      await xhsPage.waitFixedDuration(dwellTime);

      // ==============================
      // 6. 关闭笔记详情
      // ==============================

      // 先关闭详情，再保存本地处理记录。
      // 当前记录代表“填入文本并关闭的流程已执行”，不代表评论已经发布。
      await xhsPage.closeNoteDetail();

      // ==============================
      // 7. 持久化
      // ==============================

      // markProcessed() 同时更新内存 Set 和 JSON 文件。
      // 如果磁盘写入失败，NoteProgressStore 会回滚内存 ID 并抛出异常。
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

      // 只有关闭详情且持久化成功后，才增加本次运行计数。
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
    // 当前 DOM 没有未处理 ID，并不等于全部搜索结果耗尽；
    // 先检查连续空滚动次数，再尝试滚动加载更多内容。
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

    // 这里只等待新 ID 出现在 DOM，不会在此处处理笔记。
    // 下一轮 while 会重新读取 DOM 并选择下一篇。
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

  // 将循环内部状态整理成统一摘要，交还 main() 输出。
  // 这样 processNoteBatches 负责处理，main 负责展示结果。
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

/**
 * 程序主入口：把各个模块组装起来并按顺序执行。
 * 浏览器初始化 → 打开网站 → 人工登录 → 输入关键词 → 恢复进度
 * → 搜索 → 启动任务控制 → 遍历笔记 → 输出统计 → 释放资源。
 */
async function main(): Promise<void> {

  logger.info("程序开始运行");

  // 1. 创建浏览器管理器
  // await using 会在 main() 作用域退出时调用 manager[Symbol.asyncDispose]()。
  // 即使中途抛出异常，也会尝试释放 BrowserManager 管理的资源。
  await using manager = new BrowserManager(
    appConfig.browser
  );

  // 2. 启动浏览器
  // start() 返回 BrowserSession；解构只取本流程需要的 Page。
  // BrowserManager 内部处理 launch / persistent / CDP 三种浏览器模式。
  const { page } = await manager.start();

  // 3. 创建小红书页面对象
  // 把 Playwright Page 注入 XhsPage。
  // 从这里开始，main 通过 xhsPage 的业务方法操作小红书页面。
  const xhsPage = new XhsPage(page);

  // 4. 打开小红书
  await xhsPage.open(appConfig.baseUrl);

  // 5. 等待人工登录
  logger.info(
    "等待登录，登录后按 Enter 继续"
  );

  // 登录由用户手动完成。readline 只等待终端 Enter，
  // 不会自动检测、模拟或绕过登录流程。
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
  // 按关键词打开对应的进度记录。
  // 不同关键词的 ID 存在 JSON 的不同对象中，避免互相跳过笔记。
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
  // targetCount 是本次计划新增处理数量，不是历史总数。
  // 例如历史累计 100、本次输入 20，本次目标仍是新增 20 篇。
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

  // 搜索页面细节委托给 XhsPage；
  // main 只负责按业务顺序调用“输入关键词”和“提交搜索”。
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
  // TaskController 监听终端 p/r/q 命令。
  // 它采用检查点协作式控制，不会强行中断正在执行的页面动作。
  const taskController = new TaskController();

  taskController.start();

  let summary: ProcessingSummary;

  // try/finally 保证处理正常返回或抛出异常时，都会关闭 readline 监听。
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

  // 将内部结束原因代码转换成用户能理解的中文描述。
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
  // 等待用户检查浏览器和任务结果。
  // 用户按 Enter 后 main() 返回，await using 随之释放浏览器资源。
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

// 程序入口统一捕获 main() 中未处理的 Promise rejection。
 // 设置非零退出码，方便终端脚本判断程序是否异常结束。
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