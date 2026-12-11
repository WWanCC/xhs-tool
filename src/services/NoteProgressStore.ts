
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

interface ProgressFile {
  version: 1;
  keywords: Record<string, string[]>;
}

const logger = createLogger("NoteProgressStore");

const defaultFilePath = resolve(
  process.cwd(),
  "data",
  "note-progress.json"
);

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}

export class NoteProgressStore {
  private readonly ids = new Set<string>();

  private data: ProgressFile = {
    version: 1,
    keywords: {},
  };

  private constructor(
    private readonly keyword: string,
    private readonly filePath: string
  ) {}

  static async open(
    keyword: string,
    filePath = defaultFilePath
  ): Promise<NoteProgressStore> {
    const normalizedKeyword = keyword.trim();

    if (!normalizedKeyword) {
      throw new Error("持久化记录的搜索关键词不能为空");
    }

    const store = new NoteProgressStore(
      normalizedKeyword,
      filePath
    );

    await store.load();

    return store;
  }

  get processedNoteIds(): ReadonlySet<string> {
    return this.ids;
  }

  get storagePath(): string {
    return this.filePath;
  }

  // 将一篇新处理完成的笔记写入持久化记录。
  // 返回 false 表示该 ID 已经存在，不会重复写入。
  async markProcessed(noteId: string): Promise<boolean> {
    const normalizedNoteId = noteId.trim();

    if (!normalizedNoteId) {
      throw new Error("笔记 ID 不能为空");
    }

    if (this.ids.has(normalizedNoteId)) {
      return false;
    }

    this.ids.add(normalizedNoteId);

    try {
      await this.save();
    } catch (error: unknown) {
      // 保存失败时回滚内存状态，避免内存与磁盘记录不一致。
      this.ids.delete(normalizedNoteId);
      throw error;
    }

    return true;
  }

  private async load(): Promise<void> {
    let content: string;

    try {
      content = await readFile(this.filePath, "utf8");
    } catch (error: unknown) {
      if (isNodeError(error) && error.code === "ENOENT") {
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

    let parsed: unknown;

    try {
      parsed = JSON.parse(content);
    } catch (error: unknown) {
      throw new Error(
        `进度文件不是有效 JSON：${this.filePath}。为避免覆盖已有记录，程序已停止。`,
        { cause: error }
      );
    }

    if (
      !isRecord(parsed) ||
      parsed.version !== 1 ||
      !isRecord(parsed.keywords)
    ) {
      throw new Error(
        `进度文件结构不正确或版本不受支持：${this.filePath}`
      );
    }

    const keywords: Record<string, string[]> = Object.create(null) as Record<
      string,
      string[]
    >;

    for (const [storedKeyword, storedIds] of Object.entries(
      parsed.keywords
    )) {
      if (
        !Array.isArray(storedIds) ||
        !storedIds.every(
          (id: unknown) => typeof id === "string" && id.trim().length > 0
        )
      ) {
        throw new Error(
          `关键词「${storedKeyword}」对应的笔记 ID 列表格式不正确`
        );
      }

      keywords[storedKeyword] = [
        ...new Set(
          storedIds.map((id: string) => id.trim())
        ),
      ];
    }

    this.data = {
      version: 1,
      keywords,
    };

    for (const noteId of keywords[this.keyword] ?? []) {
      this.ids.add(noteId);
    }

    logger.info(
      {
        keyword: this.keyword,
        loadedCount: this.ids.size,
        filePath: this.filePath,
      },
      "历史笔记处理记录加载完成"
    );
  }

  private async save(): Promise<void> {
    const nextData: ProgressFile = {
      version: 1,
      keywords: {
        ...this.data.keywords,
        [this.keyword]: [...this.ids],
      },
    };

    const temporaryFilePath =
      `${this.filePath}.${process.pid}.${randomUUID()}.tmp`;

    await mkdir(dirname(this.filePath), {
      recursive: true,
    });

    try {
      // 先写临时文件，再通过 rename 替换目标文件，避免直接打开目标文件写入时将其截断。
      await writeFile(
        temporaryFilePath,
        `${JSON.stringify(nextData, null, 2)}\n`,
        "utf8"
      );

      await rename(temporaryFilePath, this.filePath);
    } catch (error: unknown) {
      await rm(temporaryFilePath, {
        force: true,
      }).catch(() => undefined);

      throw error;
    }

    this.data = nextData;

    logger.debug(
      {
        keyword: this.keyword,
        processedCount: this.ids.size,
      },
      "笔记处理进度已持久化"
    );
  }
}
