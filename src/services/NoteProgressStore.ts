
import { randomUUID } from "node:crypto";

import {
  mkdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";

import { dirname, resolve } from "node:path";

import { createLogger } from "../logger/index.js";

// ==============================
// 类型定义
// ==============================

// 单个关键词的进度
interface KeywordProgress {
  processedCount: number;

  noteIds: string[];
}

// V2 持久化结构
interface ProgressFile {
  version: 2;

  keywords: Record<string, KeywordProgress>;
}

// ==============================
// 全局配置
// ==============================

const logger = createLogger("NoteProgressStore");

const defaultFilePath = resolve(
  process.cwd(),
  "data",
  "note-progress.json"
);

// ==============================
// 类型检查工具
// ==============================

function isRecord(
  value: unknown
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function isNodeError(
  error: unknown
): error is NodeJS.ErrnoException {
  return (
    error instanceof Error &&
    "code" in error
  );
}

// 验证并归一化 ID 数组
function normalizeNoteIds(
  value: unknown,
  keyword: string
): string[] {
  if (
    !Array.isArray(value) ||
    !value.every(
      (id: unknown) =>
        typeof id === "string" &&
        id.trim().length > 0
    )
  ) {
    throw new Error(
      `关键词「${keyword}」对应的笔记 ID 列表格式不正确`
    );
  }

  const ids = value as string[];

  // 去重并清除首尾空格
  return [
    ...new Set(
      ids.map((id) => id.trim())
    ),
  ];
}

// ==============================
// NoteProgressStore
// ==============================

export class NoteProgressStore {
  // 当前关键词已经处理的 ID
  private readonly ids = new Set<string>();

  // 全部关键词的数据
  private data: ProgressFile = {
    version: 2,
    keywords: Object.create(null) as Record<
      string,
      KeywordProgress
    >,
  };

  private constructor(
    private readonly keyword: string,
    private readonly filePath: string
  ) {}

  // ==============================
  // 初始化
  // ==============================

  static async open(
    keyword: string,
    filePath = defaultFilePath
  ): Promise<NoteProgressStore> {

    const normalizedKeyword = keyword.trim();

    if (!normalizedKeyword) {
      throw new Error(
        "持久化记录的搜索关键词不能为空"
      );
    }

    const store = new NoteProgressStore(
      normalizedKeyword,
      filePath
    );

    await store.load();

    return store;
  }

  // ==============================
  // 对外提供的属性
  // ==============================

  // 已处理笔记 ID
  get processedNoteIds(): ReadonlySet<string> {
    return this.ids;
  }

  // 当前关键词累计处理数量
  get processedCount(): number {
    return this.ids.size;
  }

  // JSON 文件路径
  get storagePath(): string {
    return this.filePath;
  }

  // ==============================
  // 标记笔记已处理
  // ==============================

  async markProcessed(
    noteId: string
  ): Promise<boolean> {

    const normalizedNoteId = noteId.trim();

    if (!normalizedNoteId) {
      throw new Error(
        "笔记 ID 不能为空"
      );
    }

    // 已存在则不重复记录
    if (this.ids.has(normalizedNoteId)) {
      return false;
    }

    // 先更新内存
    this.ids.add(normalizedNoteId);

    try {
      // 保存到磁盘
      await this.save();

    } catch (error: unknown) {

      // 保存失败，回滚内存状态
      this.ids.delete(normalizedNoteId);

      throw error;
    }

    return true;
  }

  // ==============================
  // 加载 JSON
  // ==============================

  private async load(): Promise<void> {

    let content: string;

    // 1. 读取文件
    try {
      content = await readFile(
        this.filePath,
        "utf8"
      );

    } catch (error: unknown) {

      // 文件不存在，使用空记录
      if (
        isNodeError(error) &&
        error.code === "ENOENT"
      ) {

        logger.info(
          {
            keyword: this.keyword,
            filePath: this.filePath,
          },
          "尚无历史进度文件，将从空记录开始"
        );

        return;
      }

      throw error;
    }

    // 2. 解析 JSON
    let parsed: unknown;

    try {
      parsed = JSON.parse(content);

    } catch (error: unknown) {

      throw new Error(
        `进度文件不是有效 JSON：${this.filePath}，为避免覆盖历史数据，程序已停止。`,
        { cause: error }
      );
    }

    if (
      !isRecord(parsed) ||
      !isRecord(parsed.keywords)
    ) {
      throw new Error(
        `进度文件结构不正确：${this.filePath}`
      );
    }

    // ==============================
    // V1 -> V2 自动迁移
    // ==============================

    if (parsed.version === 1) {

      const migratedKeywords: Record<
        string,
        KeywordProgress
      > = Object.create(null);

      for (
        const [storedKeyword, storedIds]
        of Object.entries(parsed.keywords)
      ) {

        const noteIds = normalizeNoteIds(
          storedIds,
          storedKeyword
        );

        migratedKeywords[storedKeyword] = {
          processedCount: noteIds.length,
          noteIds,
        };
      }

      this.data = {
        version: 2,
        keywords: migratedKeywords,
      };

      // 恢复当前关键词的 ID
      this.restoreCurrentIds();

      // 自动保存 V2 格式
      await this.save();

      logger.info(
        {
          keyword: this.keyword,
          processedCount: this.processedCount,
          filePath: this.filePath,
        },
        "V1 进度文件已自动迁移为 V2"
      );

      return;
    }

    // ==============================
    // 加载 V2
    // ==============================

    if (parsed.version !== 2) {
      throw new Error(
        `不支持的进度文件版本：${String(parsed.version)}`
      );
    }

    const keywords: Record<
      string,
      KeywordProgress
    > = Object.create(null);

    let needsRepair = false;

    for (
      const [storedKeyword, storedProgress]
      of Object.entries(parsed.keywords)
    ) {

      if (!isRecord(storedProgress)) {
        throw new Error(
          `关键词「${storedKeyword}」的进度对象格式不正确`
        );
      }

      const noteIds = normalizeNoteIds(
        storedProgress.noteIds,
        storedKeyword
      );

      // 以去重后的 ID 数量作为权威统计值
      const processedCount = noteIds.length;

      // 检查 JSON 字段顺序是否符合新格式
      const storedFieldOrder = Object.keys(storedProgress);

      const hasExpectedFieldOrder =
        storedFieldOrder[0] === "processedCount" &&
        storedFieldOrder[1] === "noteIds";

      if (!hasExpectedFieldOrder) {
        needsRepair = true;

        logger.info(
          {
            keyword: storedKeyword,
            storedFieldOrder,
            expectedFieldOrder: ["processedCount", "noteIds"],
          },
          "持久化字段顺序不符合预期，将自动调整"
        );
      }

      if (
        storedProgress.processedCount !== processedCount
      ) {

        needsRepair = true;

        logger.warn(
          {
            keyword: storedKeyword,
            storedCount: storedProgress.processedCount,
            actualCount: processedCount,
          },
          "累计数量与 ID 数量不一致，将自动修复"
        );
      }

      keywords[storedKeyword] = {
        processedCount,
        noteIds,
      };
    }

    this.data = {
      version: 2,
      keywords,
    };

    // 恢复当前关键词的 ID
    this.restoreCurrentIds();

    // 如果发现统计值或字段顺序不符合预期，自动修复 JSON
    if (needsRepair) {
      await this.save();
    }

    logger.info(
      {
        keyword: this.keyword,
        loadedCount: this.processedCount,
        filePath: this.filePath,
      },
      "历史笔记处理记录加载完成"
    );
  }

  // ==============================
  // 恢复当前关键词 ID
  // ==============================

  private restoreCurrentIds(): void {

    const currentProgress =
      this.data.keywords[this.keyword];

    if (!currentProgress) {
      return;
    }

    for (const noteId of currentProgress.noteIds) {
      this.ids.add(noteId);
    }
  }

  // ==============================
  // 保存 JSON
  // ==============================

  private async save(): Promise<void> {

    // 1. 创建新的关键词对象
    const nextKeywords: Record<
      string,
      KeywordProgress
    > = Object.create(null);

    // 2. 保留其他关键词的历史数据
    for (
      const [storedKeyword, progress]
      of Object.entries(this.data.keywords)
    ) {

      const noteIds =
        storedKeyword === this.keyword
          ? [...this.ids]
          : [...progress.noteIds];

      nextKeywords[storedKeyword] = {
        processedCount: noteIds.length,
        noteIds,
      };
    }

    // 3. 确保当前关键词存在
    if (
      !Object.prototype.hasOwnProperty.call(
        nextKeywords,
        this.keyword
      )
    ) {

      const noteIds = [...this.ids];

      nextKeywords[this.keyword] = {
        processedCount: noteIds.length,
        noteIds,
      };
    }

    // 4. 创建完整 V2 数据
    const nextData: ProgressFile = {
      version: 2,
      keywords: nextKeywords,
    };

    // 5. 创建临时文件路径
    const temporaryFilePath =
      `${this.filePath}.${process.pid}.${randomUUID()}.tmp`;

    // 6. 确保目录存在
    await mkdir(
      dirname(this.filePath),
      {
        recursive: true,
      }
    );

    try {

      // 7. 先写入临时文件
      await writeFile(
        temporaryFilePath,
        `${JSON.stringify(nextData, null, 2)}\n`,
        "utf8"
      );

      // 8. 替换正式文件
      await rename(
        temporaryFilePath,
        this.filePath
      );

    } catch (error: unknown) {

      // 9. 失败时删除临时文件
      await rm(
        temporaryFilePath,
        { force: true }
      ).catch(() => undefined);

      throw error;
    }

    // 10. 磁盘写入成功后更新内存数据
    this.data = nextData;

    logger.debug(
      {
        keyword: this.keyword,
        processedCount: this.processedCount,
      },
      "笔记处理进度已持久化"
    );
  }
}
