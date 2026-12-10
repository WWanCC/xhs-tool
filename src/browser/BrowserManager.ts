import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
} from "playwright";

import type { BrowserConfig } from "../config/appConfig.js";
import { createLogger } from "../logger/index.js";

// BrowserManager 启动后返回的对象。
// Persistent 模式下 BrowserContext.browser() 的类型允许返回 null，
// 因此这里如实声明为 Browser | null。
export interface BrowserSession {
  browser: Browser | null;
  context: BrowserContext;
  page: Page;
}

export class BrowserManager {
  private browser: Browser | null = null;

  private context: BrowserContext | null = null;

  private page: Page | null = null;

  // 当前管理器是否负责关闭 Context。
  // CDP 默认 Context 属于外部 Chrome，不能由本管理器关闭。
  private shouldCloseContext = false;

  // 当前管理器是否负责关闭 Browser 或断开 CDP 连接。
  // Persistent 模式通常由 context.close() 自动关闭浏览器，
  // 但保留 Browser 引用作为 Context 关闭失败时的兜底。
  private shouldCloseBrowser = false;

  // CDP 模式复用外部默认 Context 时，只有本管理器新建的 Page 才由本管理器关闭。
  private shouldClosePage = false;

  private readonly logger = createLogger("BrowserManager");

  constructor(private readonly config: BrowserConfig) {}

  // 供 await using 自动调用。
  async [Symbol.asyncDispose](): Promise<void> {
    await this.close();
  }

  // 统一处理异常日志。
  private logError(error: unknown, message: string): void {
    if (error instanceof Error) {
      this.logger.error({ err: error }, message);
      return;
    }

    this.logger.error({ thrownValue: String(error) }, message);
  }

  // 根据配置查找目标页面；没有合适页面时创建新页面。
  private async getOrCreatePage(
    context: BrowserContext,
    options: { reuseFirstPage: boolean },
  ): Promise<Page> {
    const pages = context.pages();
    const targetUrlIncludes = this.config.targetUrlIncludes;

    const matchedPage = targetUrlIncludes
      ? pages.find((item) => item.url().includes(targetUrlIncludes))
      : undefined;

    if (matchedPage) {
      this.logger.info("已找到匹配标签页，复用现有 Page");
      return matchedPage;
    }

    // Persistent 模式优先复用空白页，避免每次启动都遗留一个空白标签。
    if (options.reuseFirstPage) {
      const blankPage = pages.find((item) => item.url() === "about:blank");
      if (blankPage) {
        this.logger.info("复用持久化浏览器中的空白 Page");
        return blankPage;
      }
    }

    const page = await context.newPage();
    this.logger.info("未找到匹配标签页，已新建 Page");
    return page;
  }

  // 启动或连接浏览器。
  async start(): Promise<BrowserSession> {
    if (this.browser || this.context) {
      this.logger.warn("浏览器已经启动，拒绝重复启动");
      throw new Error("浏览器已经启动");
    }

    this.logger.info({ mode: this.config.mode }, "开始启动浏览器");

    try {
      // =====================================
      // 模式一：CDP，连接已经运行的 Chrome
      // =====================================
      if (this.config.mode === "cdp") {
        const browser = await chromium.connectOverCDP(
          this.config.cdpEndpoint,
        );

        this.browser = browser;
        this.shouldCloseBrowser = true;

        this.logger.info("已连接到外部 Chrome");

        const context = browser.contexts()[0];
        if (!context) {
          throw new Error("没有找到 Chrome 默认 BrowserContext");
        }

        this.context = context;
        this.shouldCloseContext = false;

        const pagesBefore = context.pages();
        const page = await this.getOrCreatePage(context, {
          reuseFirstPage: false,
        });

        this.page = page;
        this.shouldClosePage = !pagesBefore.includes(page);

        this.logger.info(
          {
            pageCount: context.pages().length,
            createdPage: this.shouldClosePage,
          },
          "CDP 浏览器会话准备完成",
        );

        return { browser, context, page };
      }

      // =====================================
      // 模式二：Persistent，持久化用户数据目录
      // =====================================
      if (this.config.mode === "persistent") {
        const userDataDir = this.config.userDataDir.trim();
        if (!userDataDir) {
          throw new Error("Persistent 模式必须配置 userDataDir");
        }

        const context = await chromium.launchPersistentContext(
          userDataDir,
          {
            headless: this.config.headless,
            slowMo: this.config.slowMo,
          },
        );

        this.context = context;
        this.shouldCloseContext = true;

        // launchPersistentContext 返回 BrowserContext，而不是 Browser。
        // browser() 的公开类型为 Browser | null。
        const browser = context.browser();
        this.browser = browser;
        this.shouldCloseBrowser = false;

        this.logger.info(
          { userDataDir },
          "持久化 Chromium 启动成功",
        );

        const page = await this.getOrCreatePage(context, {
          reuseFirstPage: true,
        });

        this.page = page;

        this.logger.info(
          { pageCount: context.pages().length },
          "持久化浏览器会话准备完成",
        );

        return { browser, context, page };
      }

      // =====================================
      // 模式三：Launch，启动临时浏览器
      // =====================================
      const browser = await chromium.launch({
        headless: this.config.headless,
        slowMo: this.config.slowMo,
      });

      this.browser = browser;
      this.shouldCloseBrowser = true;

      this.logger.info("Chromium 启动成功");

      const context = await browser.newContext();
      this.context = context;
      this.shouldCloseContext = true;

      this.logger.info("BrowserContext 创建成功");

      const page = await context.newPage();
      this.page = page;

      this.logger.info("Page 创建成功");

      return { browser, context, page };
    } catch (error: unknown) {
      this.logError(error, "浏览器启动失败");

      try {
        await this.close();
      } catch (cleanupError: unknown) {
        this.logError(cleanupError, "启动失败后的资源清理失败");
        throw new AggregateError(
          [error, cleanupError],
          "浏览器启动失败，并且资源清理也失败",
        );
      }

      throw error;
    }
  }

  // 关闭由当前管理器拥有的资源；CDP 外部默认 Context 不会被关闭。
  async close(): Promise<void> {
    if (!this.browser && !this.context && !this.page) {
      this.logger.debug("没有需要关闭的浏览器资源");
      return;
    }

    this.logger.info("开始关闭浏览器资源");

    const errors: unknown[] = [];

    // 1. CDP 模式下只关闭本管理器创建的 Page。
    if (this.shouldClosePage && this.page) {
      try {
        if (!this.page.isClosed()) {
          await this.page.close();
        }

        this.page = null;
        this.shouldClosePage = false;
        this.logger.info("本管理器创建的 CDP Page 已关闭");
      } catch (error: unknown) {
        errors.push(error);
        this.logError(error, "关闭 CDP Page 失败");
      }
    }

    // 2. Launch / Persistent 模式关闭自己创建的 Context。
    if (this.shouldCloseContext && this.context) {
      try {
        await this.context.close();

        this.context = null;
        this.page = null;
        this.shouldCloseContext = false;

        // Persistent Context 关闭时会自动关闭其 Browser。
        if (this.config.mode === "persistent") {
          this.browser = null;
        }

        this.logger.info("BrowserContext 已关闭");
      } catch (error: unknown) {
        errors.push(error);
        this.logError(error, "关闭 BrowserContext 失败");

        // Persistent 模式下，context.close() 失败时尝试通过 Browser 兜底关闭。
        if (
          this.config.mode === "persistent" &&
          this.browser?.isConnected()
        ) {
          try {
            await this.browser.close();

            this.browser = null;
            this.context = null;
            this.page = null;
            this.shouldCloseContext = false;
            this.shouldCloseBrowser = false;

            this.logger.warn("已通过 Browser.close() 完成持久化浏览器兜底关闭");
          } catch (fallbackError: unknown) {
            errors.push(fallbackError);
            this.logError(fallbackError, "持久化浏览器兜底关闭失败");
          }
        }
      }
    }

    // 3. Launch 模式关闭 Browser；CDP 模式断开 Playwright 连接。
    // Persistent 模式通常已由 context.close() 自动关闭 Browser。
    if (this.shouldCloseBrowser && this.browser) {
      try {
        if (this.browser.isConnected()) {
          await this.browser.close();
        }

        this.browser = null;
        this.context = null;
        this.page = null;
        this.shouldCloseBrowser = false;
        this.shouldCloseContext = false;
        this.shouldClosePage = false;

        if (this.config.mode === "cdp") {
          this.logger.info("CDP 连接已断开，外部 Chrome 保持运行");
        } else {
          this.logger.info("本地 Chromium 已关闭");
        }
      } catch (error: unknown) {
        errors.push(error);
        this.logError(error, "关闭 Browser 或断开 CDP 连接失败");
      }
    }

    // 如果 Browser 已经自行断开，清除失效引用。
    if (this.browser && !this.browser.isConnected()) {
      this.browser = null;
      this.context = null;
      this.page = null;
      this.shouldCloseBrowser = false;
      this.shouldCloseContext = false;
      this.shouldClosePage = false;
    }

    if (errors.length === 1) {
      throw errors[0];
    }

    if (errors.length > 1) {
      throw new AggregateError(errors, "关闭浏览器资源时发生多个错误");
    }

    this.logger.debug("BrowserManager 资源引用已重置");
  }
}
