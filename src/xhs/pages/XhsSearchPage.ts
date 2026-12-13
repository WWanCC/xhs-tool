import type { Locator, Page } from "playwright";
import { setTimeout as sleep } from "node:timers/promises";
import { createLogger } from "../../logger/index.js";

export interface XhsPageInfo {
  url: string;
  title: string;
}

/** 搜索页面对象：搜索、读取列表、打开目标笔记、滚动加载。 */
export class XhsSearchPage {
  private readonly logger = createLogger("XhsSearchPage");

  // 与其他页面组件共享同一个 Page，不新建标签页。
  constructor(private readonly page: Page) {}

  /** 集中封装封面链接选择器；Locator 在具体操作时重新查找 DOM。 */
  private getNoteCoverLinks(): Locator {
    return this.page.locator(
      'a.cover[href^="/search_result/"]'
    );
  }

  /** 根据稳定 ID 定位，不依赖可能变化的 DOM 索引；对 CSS 属性值进行转义。 */
  private getNoteCoverLinkById(noteId: string): Locator {
    const escapedNoteId = Array.from(
      noteId,
      (character) => {
        if (character === "\0") {
          return "\uFFFD";
        }

        if (/^[a-zA-Z0-9_-]$/.test(character)) {
          return character;
        }

        return `\\${character.codePointAt(0)!.toString(16)} `;
      }
    ).join("");

    const href = `/search_result/${escapedNoteId}`;

    return this.page.locator([
      `a.cover[href="${href}"]`,
      `a.cover[href^="${href}?"]`,
      `a.cover[href^="${href}#"]`,
      `a.cover[href^="${href}/"]`,
    ].join(", "));
  }

  /** 解析 href 的 pathname，提取末段 ID；异常链接返回 null。 */
  private extractNoteId(
    href: string | null
  ): string | null {
    if (!href) {
      return null;
    }

    try {
      const noteUrl = new URL(
        href,
        this.page.url()
      );

      const pathSegments = noteUrl.pathname
        .split("/")
        .filter(Boolean);

      return pathSegments[
        pathSegments.length - 1
      ] ?? null;

    } catch {
      return null;
    }
  }

  /** DOMContentLoaded 只表示 DOM 初步就绪，不保证异步数据已加载。 */
  async open(url: string): Promise<void> {
    this.logger.info(
      { url },
      "开始打开小红书"
    );

    await this.page.goto(url, {
      waitUntil: "domcontentloaded",
    });

    this.logger.info(
      await this.getPageInfo(),
      "小红书页面加载完成"
    );
  }

  /** 读取当前标签页 URL 与标题。 */
  async getPageInfo(): Promise<XhsPageInfo> {
    return {
      url: this.page.url(),
      title: await this.page.title(),
    };
  }

  // ==============================
  // 搜索功能
  // ==============================

  /** 检查搜索框数量、可见性，并验证点击后焦点。 */
  async clickSearchInput(): Promise<void> {
    this.logger.info("开始点击搜索框");

    const searchInput = this.page.locator(
      "#search-input-in-feeds"
    );

    const count = await searchInput.count();

    this.logger.info(
      { count },
      "搜索框定位结果"
    );

    if (count !== 1) {
      throw new Error(
        `搜索框数量异常，预期 1 个，实际 ${count} 个`
      );
    }

    await searchInput.waitFor({
      state: "visible",
      timeout: 10000,
    });

    await searchInput.click();

    const isFocused = await searchInput.evaluate(
      (element) => {
        return document.activeElement === element;
      }
    );

    this.logger.info(
      { isFocused },
      "搜索框点击结果"
    );

    if (!isFocused) {
      throw new Error(
        "搜索框没有成功获得焦点"
      );
    }
  }

  // 顺序输入搜索关键词，不添加随机等待
  /** 清空旧值后逐字输入，无随机延迟；回读 inputValue 验证。 */
  async typeSearchKeyword(
    keyword: string
  ): Promise<void> {
    this.logger.info(
      { keyword },
      "开始输入搜索关键词"
    );

    if (!keyword.trim()) {
      throw new Error(
        "搜索关键词不能为空"
      );
    }

    await this.clickSearchInput();

    const searchInput = this.page.locator(
      "#search-input-in-feeds"
    );

    await searchInput.fill("");

    await searchInput.pressSequentially(keyword);

    const actualValue = await searchInput.inputValue();

    if (actualValue !== keyword) {
      throw new Error(
        `输入内容不一致，预期：${keyword}，实际：${actualValue}`
      );
    }

    this.logger.info(
      { keyword: actualValue },
      "搜索关键词输入成功"
    );
  }

  /** 提前注册 URL 等待，然后按 Enter；等待搜索结果地址。 */
  async submitSearch(): Promise<void> {
    this.logger.info("开始提交搜索");

    const searchInput = this.page.locator(
      "#search-input-in-feeds"
    );

    await searchInput.waitFor({
      state: "visible",
      timeout: 10000,
    });

    const keyword = await searchInput.inputValue();

    if (!keyword.trim()) {
      throw new Error(
        "搜索关键词不能为空"
      );
    }

    const navigationPromise = this.page.waitForURL(
      (url) => url.pathname === "/search_result_ai",
      {
        timeout: 15000,
      }
    );

    await searchInput.press("Enter");

    await navigationPromise;

    const pageInfo = await this.getPageInfo();

    this.logger.info(
      {
        keyword,
        ...pageInfo,
      },
      "已进入小红书搜索结果页面"
    );
  }

  // ==============================
  // 笔记列表操作
  // ==============================

  /** 等待首个封面可见；返回当前 DOM 数量，而不是所有搜索结果数量。 */
  async getNoteCount(): Promise<number> {
    this.logger.info(
      "开始获取当前笔记数量"
    );

    const coverLinks = this.getNoteCoverLinks();

    try {
      await coverLinks.first().waitFor({
        state: "visible",
        timeout: 15000,
      });

    } catch (error: unknown) {
      const diagnostics = await this.page.evaluate(() => {
        const covers = Array.from(
          document.querySelectorAll<HTMLAnchorElement>(
            "a.cover"
          )
        );

        const resultLinks = Array.from(
          document.querySelectorAll<HTMLAnchorElement>(
            'a[href*="/search_result/"]'
          )
        );

        return {
          url: window.location.href,
          title: document.title,
          coverCount: covers.length,
          searchResultLinkCount: resultLinks.length,

          exactSelectorCount: document.querySelectorAll(
            'a.cover[href^="/search_result/"]'
          ).length,

          sampleResultLinks: resultLinks
            .slice(0, 5)
            .map((link) => ({
              href: link.getAttribute("href"),
              className: link.className,
              width: link.getBoundingClientRect().width,
              height: link.getBoundingClientRect().height,
            })),

          bodyText: document.body.innerText.slice(0, 500),
        };
      });

      this.logger.error(
        {
          err: error,
          diagnostics,
        },
        "等待搜索结果笔记封面失败"
      );

      throw error;
    }

    const count = await coverLinks.count();

    if (count === 0) {
      throw new Error(
        "等待结束后仍然没有找到笔记"
      );
    }

    this.logger.info(
      { count },
      "当前 DOM 中找到的笔记数量"
    );

    return count;
  }

  /** 在浏览器上下文批量读取 href，再在 Node.js 中解析 ID。 */
  async getNoteIds(): Promise<Array<string | null>> {
    const hrefs = await this.getNoteCoverLinks().evaluateAll(
      (links) => {
        return links.map(
          (link) => link.getAttribute("href")
        );
      }
    );

    return hrefs.map(
      (href) => this.extractNoteId(href)
    );
  }

  // 根据笔记 ID 打开指定笔记
  /** 根据 ID 打开目标笔记，等待 URL 与详情弹层，再核对实际 ID。 */
  async openNoteById(
    noteId: string
  ): Promise<string> {
    const targetNoteId = noteId.trim();

    this.logger.info(
      { noteId: targetNoteId },
      "开始根据笔记 ID 定位目标笔记"
    );

    if (!targetNoteId) {
      throw new Error(
        "笔记 ID 不能为空"
      );
    }

    const noteCoverLinks =
      this.getNoteCoverLinkById(targetNoteId);

    const count = await noteCoverLinks.count();

    if (count === 0) {
      throw new Error(
        `当前 DOM 中没有找到笔记 ID：${targetNoteId}`
      );
    }

    if (count > 1) {
      this.logger.warn(
        {
          noteId: targetNoteId,
          matchingCount: count,
        },
        "发现多个相同 ID 的笔记链接，将使用第一个"
      );
    }

    const noteCover = noteCoverLinks.first();

    await noteCover.waitFor({
      state: "visible",
      timeout: 15000,
    });

    const noteHref = await noteCover.getAttribute("href");

    if (!noteHref) {
      throw new Error(
        `笔记 ${targetNoteId} 没有详情链接`
      );
    }

    const actualNoteId = this.extractNoteId(noteHref);

    if (actualNoteId !== targetNoteId) {
      throw new Error(
        `笔记 ID 不匹配，预期：${targetNoteId}，实际：${actualNoteId}`
      );
    }

    const noteUrl = new URL(
      noteHref,
      this.page.url()
    );

    const expectedPaths = new Set([
      `/search_result/${targetNoteId}`,
      `/explore/${targetNoteId}`,
    ]);

    this.logger.info(
      {
        noteId: targetNoteId,
        noteHref,
        noteUrl: noteUrl.href,
        matchingCount: count,
        expectedPaths: [...expectedPaths],
      },
      "已确认目标笔记链接"
    );

    const detailMask = this.page.locator(
      ".note-detail-mask"
    );

    await detailMask.waitFor({
      state: "hidden",
      timeout: 10000,
    });

    const navigationPromise = this.page.waitForURL(
      (url) => expectedPaths.has(url.pathname),
      {
        timeout: 15000,
        waitUntil: "commit",
      }
    );

    await Promise.all([
      navigationPromise,
      noteCover.click(),
    ]);

    await detailMask.waitFor({
      state: "visible",
      timeout: 15000,
    });

    const pageInfo = await this.getPageInfo();

    const openedNoteId = this.extractNoteId(
      pageInfo.url
    );

    if (openedNoteId !== targetNoteId) {
      throw new Error(
        `打开的笔记 ID 不匹配，预期：${targetNoteId}，实际：${openedNoteId}`
      );
    }

    this.logger.info(
      {
        noteId: openedNoteId,
        ...pageInfo,
      },
      "指定 ID 的笔记打开成功"
    );

    return openedNoteId;
  }

  /** 滚轮滚动后固定等待；此等待不代表新内容已加载。 */
  async scrollDown(
    distance: number
  ): Promise<void> {
    if (
      !Number.isFinite(distance) ||
      distance <= 0
    ) {
      throw new Error(
        `滚动距离不合法：${distance}`
      );
    }

    this.logger.info(
      { distance },
      "开始向下滚动页面"
    );

    await this.page.mouse.wheel(
      0,
      distance
    );

    await sleep(800);

    this.logger.info(
      { distance },
      "页面滚动完成"
    );
  }

  /** 轮询当前 DOM 中是否有新 ID；超时返回 false，其他异常抛出。 */
  async waitForUnprocessedNotes(
    processedNoteIds: string[],
    timeout = 8000
  ): Promise<boolean> {
    this.logger.info(
      {
        processedCount: processedNoteIds.length,
        timeout,
      },
      "开始等待新笔记加载"
    );

    try {
      await this.page.waitForFunction(
        (args: {
          selector: string;
          processedNoteIds: string[];
        }) => {
          const processed = new Set(
            args.processedNoteIds
          );

          const links = Array.from(
            document.querySelectorAll<HTMLAnchorElement>(
              args.selector
            )
          );

          return links.some((link) => {
            const href = link.getAttribute("href");

            if (!href) {
              return false;
            }

            try {
              const url = new URL(
                href,
                window.location.href
              );

              const segments = url.pathname
                .split("/")
                .filter(Boolean);

              const noteId = segments[
                segments.length - 1
              ];

              return (
                noteId !== undefined &&
                !processed.has(noteId)
              );

            } catch {
              return false;
            }
          });
        },
        {
          selector: 'a.cover[href^="/search_result/"]',
          processedNoteIds,
        },
        {
          timeout,
          polling: 250,
        }
      );

      this.logger.info(
        "检测到新的未处理笔记"
      );

      return true;

    } catch (error: unknown) {
      if (
        error instanceof Error &&
        error.name === "TimeoutError"
      ) {
        this.logger.warn(
          { timeout },
          "等待新笔记超时"
        );

        return false;
      }

      throw error;
    }
  }
}
