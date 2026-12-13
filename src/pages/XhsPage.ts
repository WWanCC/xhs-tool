
/**
 * XhsPage：小红书页面对象（Page Object）。
 * 负责集中管理小红书页面的 DOM 选择器、页面状态读取和 Playwright 动作。
 * 不负责决定任务处理多少篇、什么时候暂停/停止或 JSON 持久化。
 * main.ts 只调用这里提供的页面方法，不应直接散落小红书页面选择器。
 * 本注释版只增加说明，不改变原有执行逻辑。
 */
import type { Locator, Page } from "playwright";

import { setTimeout as sleep } from "node:timers/promises";

import { createLogger } from "../logger/index.js";

// ==============================
// 类型定义
// ==============================

/**
 * 页面基础信息的数据结构。
 * getPageInfo() 返回它，调用方可以统一读取 URL 和标题。
 */
export interface XhsPageInfo {
  url: string;
  title: string;
}

/**
 * 小红书页面操作类。
 * page 是 Playwright 的 Page 实例，代表一个浏览器标签页。
 * 通过构造函数注入 Page：浏览器生命周期交给 BrowserManager，
 * 页面行为交给 XhsPage，避免一个类同时负责启动浏览器和操作网站。
 */
export class XhsPage {
  private readonly logger = createLogger("XhsPage");

  /**
   * 保存外部传入的 Page 引用。
   * private：只允许类内部访问；readonly：构造后不重新赋值。
   */
  constructor(private readonly page: Page) {}

  // ==============================
  // 内部定位方法
  // ==============================

  /**
   * 返回当前搜索结果中笔记封面链接的 Locator 集合。
   * Locator 是延迟定位对象：创建时通常不立即查询 DOM，
   * 在 count()/waitFor()/click() 等操作执行时才重新定位当前页面元素。
   * 把选择器集中在此处，网站 DOM 改版时更容易维护。
   */
  private getNoteCoverLinks(): Locator {
    return this.page.locator(
      'a.cover[href^="/search_result/"]'
    );
  }

  /**
   * 根据笔记 ID 构造精确的封面链接 Locator。
   * 这里选择 href 中的 ID，而不是第几个 DOM 元素，
   * 避免列表排序变化、卡片插入或虚拟列表重排导致索引错位。
   */
  private getNoteCoverLinkById(noteId: string): Locator {
    // 将 ID 转义为 CSS 属性选择器可安全使用的字符串。
    // CSS 选择器中的特殊字符有语法含义，不能无条件直接拼接页面数据。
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

  /**
   * 从 href 中提取笔记 ID。
   * 先使用 URL() 解析相对路径/完整 URL，再从 pathname 最后一段取 ID；
   * 查询参数和 hash 不会混入 ID。空链接或解析失败时返回 null。
   */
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

  /**
   * 判断当前 URL 的 pathname 是否为搜索结果页。
   * 这里只比较路径，不比较 query string，避免参数变化影响页面状态判断。
   */
  private isSearchResultsPage(): boolean {
    try {
      return new URL(this.page.url()).pathname ===
        "/search_result_ai";
    } catch {
      return false;
    }
  }

  /**
   * 等待 URL 进入搜索结果页。
   * 成功返回 true；单纯等待超时返回 false，方便关闭流程继续检查其他状态；
   * 不是 TimeoutError 的异常继续抛出，避免把真正故障误判为普通超时。
   */
  private async waitForSearchResults(
    timeout: number
  ): Promise<boolean> {
    try {
      await this.page.waitForURL(
        (url) => url.pathname === "/search_result_ai",
        {
          timeout,
          waitUntil: "commit",
        }
      );

      return true;

    } catch (error: unknown) {
      if (
        error instanceof Error &&
        error.name === "TimeoutError"
      ) {
        return false;
      }

      throw error;
    }
  }

  /**
   * 统一记录详情关闭后的日志，同时附带关闭后的 URL 和页面标题。
   */
  private async logDetailClosed(
    method: string
  ): Promise<void> {
    this.logger.info(
      {
        method,
        ...(await this.getPageInfo()),
      },
      "笔记详情关闭成功"
    );
  }

  /**
   * 关闭失败时收集 DOM 诊断数据。
   * evaluate() 回调在浏览器页面上下文执行，因此可以访问 document/window；
   * 这里仅读取遮罩和关闭按钮状态，不修改 DOM。
   */
  private async getCloseDiagnostics() {
    return this.page.evaluate(() => {
      const masks = Array.from(
        document.querySelectorAll<HTMLElement>(
          ".note-detail-mask"
        )
      );

      const closeButtons = Array.from(
        document.querySelectorAll<HTMLElement>(
          ".note-detail-mask .close-circle"
        )
      );

      return {
        url: window.location.href,
        title: document.title,

        maskCount: masks.length,

        masks: masks.map((mask) => {
          const style = window.getComputedStyle(mask);
          const rect = mask.getBoundingClientRect();

          return {
            display: style.display,
            visibility: style.visibility,
            opacity: style.opacity,
            pointerEvents: style.pointerEvents,
            width: rect.width,
            height: rect.height,
          };
        }),

        closeButtonCount: closeButtons.length,

        closeButtons: closeButtons.map((button) => {
          const style = window.getComputedStyle(button);
          const rect = button.getBoundingClientRect();

          return {
            display: style.display,
            visibility: style.visibility,
            pointerEvents: style.pointerEvents,
            width: rect.width,
            height: rect.height,
            outerHTML: button.outerHTML.slice(0, 500),
          };
        }),

        bodyText: document.body.innerText.slice(0, 500),
      };
    });
  }

  // ==============================
  // 页面基础操作
  // ==============================

  /**
   * 导航到指定 URL。
   * waitUntil: "domcontentloaded" 只表示 DOMContentLoaded 已触发，
   * 不代表页面异步数据、图片或所有前端组件都已加载完成。
   */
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

  /**
   * 读取当前标签页的 URL 和标题。
   * page.url() 是同步方法；page.title() 返回 Promise，所以需要 await。
   */
  async getPageInfo(): Promise<XhsPageInfo> {
    return {
      url: this.page.url(),
      title: await this.page.title(),
    };
  }

  // ==============================
  // 搜索功能
  // ==============================

  /**
   * 定位并点击搜索框，然后验证焦点确实落在该输入框上。
   * count() 检查定位结果数量；waitFor(visible) 等待可见；
   * click() 执行点击；evaluate() 读取 document.activeElement 做结果验证。
   */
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
  /**
   * 将关键词输入搜索框。
   * 先激活输入框，再清空旧值，随后 pressSequentially() 按顺序输入字符；
   * 最后 inputValue() 回读实际值，避免仅凭输入未报错就判断成功。
   */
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

  /**
   * 提交搜索框中的关键词。
   * 先确认输入框可见且内容非空；再提前创建 waitForURL Promise；
   * 最后按 Enter 并等待 URL 进入搜索结果页。
   * 提前开始等待可以降低导航太快、错过 URL 变化的风险。
   */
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

  /**
   * 返回当前 DOM 中已经渲染的笔记封面数量。
   * 注意：这是当前 DOM 数量，不是搜索结果总数；虚拟列表可能只保留部分节点。
   * 等待首张封面超时后会收集 URL、标题、选择器数量和页面文本，再抛出原异常。
   */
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

  /**
   * 读取当前 DOM 中所有封面链接的 href，并转换成 ID 数组。
   * evaluateAll() 在浏览器上下文中一次性读取匹配元素；
   * 回到 Node.js 后再调用 extractNoteId() 解析。
   * 返回类型允许 null，表示某个 href 无法解析，不伪造 ID。
   */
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
  /**
   * 根据 ID 打开指定笔记详情，并验证最终打开的 ID。
   * 流程：校验输入 → 按 href 精确定位 → 检查匹配数量 → 读取并验证 href
   * → 等待 URL 变化并点击 → 等待详情遮罩出现 → 从最终 URL 再次验证 ID。
   * 返回实际打开的 ID，供 main.ts 做业务层的第二次校验。
   */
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

  // ==============================
  // 评论输入框操作
  // ==============================

  /**
   * 激活评论编辑区域。
   * 小红书页面可能先显示“说点什么...”占位入口，或显示收起状态的“评论”入口；
   * 点击入口后，contenteditable 编辑器才真正获得焦点。
   * 因此本方法会检查编辑器可见/可编辑、入口数量、焦点和鼠标命中情况；
   * 如果无法确认焦点进入编辑器，就抛错，不让后续输入盲目继续。
   */
  async clickCommentInput(): Promise<void> {
    this.logger.info("开始点击评论输入框");

    const commentInput = this.page.locator(
      "#content-textarea"
    );

    await commentInput.waitFor({
      state: "visible",
      timeout: 10000,
    });

    const inputCount = await commentInput.count();

    this.logger.info(
      { inputCount },
      "评论编辑区域定位结果"
    );

    if (inputCount !== 1) {
      throw new Error(
        `评论编辑区域数量异常，预期 1 个，实际 ${inputCount}`
      );
    }

    const isEditable = await commentInput.isEditable();

    if (!isEditable) {
      throw new Error("评论编辑区域当前不可编辑");
    }

    const inactiveCommentArea = this.page.locator(
      ".not-active.inner-when-not-active"
    );

    const commentPlaceholder = inactiveCommentArea
      .locator("span")
      .filter({ hasText: "说点什么..." });

    const collapsedCommentTrigger = inactiveCommentArea
      .locator("span")
      .filter({ hasText: /^评论$/ });

    let placeholderCount = await commentPlaceholder.count();

    const collapsedTriggerCount =
      await collapsedCommentTrigger.count();

    this.logger.info(
      {
        placeholderCount,
        collapsedTriggerCount,
      },
      "评论区入口定位结果"
    );

    if (placeholderCount > 1 || collapsedTriggerCount > 1) {
      throw new Error(
        `评论区入口不唯一：占位文字 ${placeholderCount} 个，收起入口 ${collapsedTriggerCount} 个`
      );
    }

    // 局部辅助函数：等待焦点真正进入编辑器。
    // waitForFunction 在浏览器页面上下文重复执行判断；
    // polling: 100 表示大约每 100ms 检查一次，直到成功或超时。
    const waitForCommentInputFocus = async (
      timeout = 1500
    ): Promise<boolean> => {
      try {
        await this.page.waitForFunction(
          (selector: string) => {
            const editor = document.querySelector<HTMLElement>(
              selector
            );

            if (!editor || !editor.isConnected) {
              return false;
            }

            const activeElement = document.activeElement;

            if (!activeElement) {
              return false;
            }

            const focusInsideEditor =
              activeElement === editor ||
              editor.contains(activeElement);

            const focusOnEditingHost =
              activeElement instanceof HTMLElement &&
              activeElement.isContentEditable &&
              activeElement.contains(editor);

            return focusInsideEditor || focusOnEditingHost;
          },
          "#content-textarea",
          {
            timeout,
            polling: 100,
          }
        );

        return true;

      } catch (error: unknown) {
        if (
          error instanceof Error &&
          error.name === "TimeoutError"
        ) {
          return false;
        }

        throw error;
      }
    };

    // 局部辅助函数：读取编辑器中心点当前会命中哪个 DOM 元素。
    // elementFromPoint() 仅用于诊断，不会执行点击。
    // 用它区分“编辑器存在”与“鼠标点击位置实际落在编辑器上”。
    const getPointerDiagnostics = async () => {
      return commentInput.evaluate((element) => {
        const editor = element as HTMLElement;
        const rect = editor.getBoundingClientRect();

        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height / 2;

        const hitElement = document.elementFromPoint(
          x,
          y
        ) as HTMLElement | null;

        const inactiveArea = hitElement?.closest(
          ".not-active.inner-when-not-active"
        ) as HTMLElement | null;

        return {
          editorRect: {
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
          },

          hitElement: hitElement
            ? {
                tagName: hitElement.tagName,
                id: hitElement.id,
                className:
                  typeof hitElement.className === "string"
                    ? hitElement.className
                    : "",
                text: hitElement.innerText?.slice(0, 80) ?? "",
              }
            : null,

          hitBelongsToEditor: Boolean(
            hitElement &&
            (hitElement === editor || editor.contains(hitElement))
          ),

          hitWithinInactiveCommentArea: Boolean(inactiveArea),

          inactiveAreaText:
            inactiveArea?.innerText?.slice(0, 100) ?? "",
        };
      });
    };

    // 先检查是否已经获得焦点；如果页面自动聚焦成功，就不重复点击。
    // 只有未聚焦时才继续尝试占位文字或收起状态入口。
    let isFocused = await waitForCommentInputFocus(300);

    if (!isFocused && placeholderCount === 1) {
      await commentPlaceholder.waitFor({
        state: "visible",
        timeout: 5000,
      });

      await commentPlaceholder.click({
        timeout: 5000,
      });

      this.logger.info("已点击“说点什么...”占位文字");

      isFocused = await waitForCommentInputFocus();

    } else if (!isFocused && collapsedTriggerCount === 1) {
      await collapsedCommentTrigger.waitFor({
        state: "visible",
        timeout: 5000,
      });

      await collapsedCommentTrigger.click({
        timeout: 5000,
      });

      this.logger.info(
        "已点击收起状态的“评论”入口，等待评论编辑区激活"
      );

      try {
        await commentPlaceholder.waitFor({
          state: "visible",
          timeout: 2000,
        });
      } catch {
        // 没有出现占位文字时，继续检查焦点。
      }

      isFocused = await waitForCommentInputFocus(1500);

      if (!isFocused) {
        placeholderCount = await commentPlaceholder.count();

        if (
          placeholderCount === 1 &&
          await commentPlaceholder.isVisible()
        ) {
          await commentPlaceholder.click({
            timeout: 5000,
          });

          this.logger.info(
            "评论区激活后，继续点击新出现的占位文字"
          );

          isFocused = await waitForCommentInputFocus();
        }
      }
    }

    let pointerDiagnostics = await getPointerDiagnostics();

    this.logger.info(
      { pointerDiagnostics },
      "评论编辑器鼠标命中检测"
    );

    if (
      !isFocused &&
      pointerDiagnostics.hitBelongsToEditor
    ) {
      await commentInput.click({
        timeout: 5000,
      });

      isFocused = await waitForCommentInputFocus();

      pointerDiagnostics = await getPointerDiagnostics();
    }

    // 最终焦点诊断。activeElement 是浏览器当前焦点元素；
    // contenteditable 内可能有子节点，所以还检查编辑器与焦点元素的包含关系。
    const focusDiagnostics = await commentInput.evaluate(
      (element) => {
        const editor = element as HTMLElement;

        const activeElement =
          document.activeElement as HTMLElement | null;

        return {
          editor: {
            tagName: editor.tagName,
            id: editor.id,
            contentEditable: editor.getAttribute("contenteditable"),
            isConnected: editor.isConnected,
          },

          activeElement: activeElement
            ? {
                tagName: activeElement.tagName,
                id: activeElement.id,
                className:
                  typeof activeElement.className === "string"
                    ? activeElement.className
                    : "",
                contentEditable:
                  activeElement.getAttribute("contenteditable"),
                isContentEditable: activeElement.isContentEditable,
              }
            : null,

          editorContainsActiveElement: Boolean(
            activeElement && editor.contains(activeElement)
          ),

          activeElementContainsEditor: Boolean(
            activeElement && activeElement.contains(editor)
          ),
        };
      }
    );

    this.logger.info(
      {
        isEditable,
        placeholderCount,
        collapsedTriggerCount,
        isFocused,
        focusDiagnostics,
        pointerDiagnostics,
      },
      "评论输入框最终验证结果"
    );

    if (!isFocused) {
      this.logger.error(
        {
          focusDiagnostics,
          pointerDiagnostics,
        },
        "评论输入框未能获得焦点"
      );

      throw new Error(
        "评论输入框未能获得焦点。请检查评论区入口及鼠标命中诊断日志。"
      );
    }

    this.logger.info("评论输入框点击成功");
  }

  // ==============================
  // 填入评论内容
  // ==============================

  /**
   * 把文本填入评论编辑器，并回读验证。
   * fill() 支持 contenteditable；innerText() 用来确认页面实际显示的文本。
   * 本方法只负责填入，不负责提交/发布评论。
   */
  async fillCommentInput(
    comment: string
  ): Promise<void> {
    const normalizedComment = comment.trim();

    if (!normalizedComment) {
      throw new Error("评论内容不能为空");
    }

    this.logger.info(
      { comment: normalizedComment },
      "开始填入评论内容"
    );

    const commentInput = this.page.locator(
      "#content-textarea"
    );

    const inputCount = await commentInput.count();

    if (inputCount !== 1) {
      throw new Error(
        `评论编辑区域数量异常，预期 1 个，实际 ${inputCount}`
      );
    }

    await commentInput.waitFor({
      state: "visible",
      timeout: 10000,
    });

    if (!(await commentInput.isEditable())) {
      throw new Error("评论编辑区域当前不可编辑");
    }

    // contenteditable 元素可以直接使用 locator.fill()
    await commentInput.fill(normalizedComment);

    // contenteditable 不是 input，使用 innerText 验证
    const actualText = (
      await commentInput.innerText()
    ).trim();

    this.logger.info(
      {
        expected: normalizedComment,
        actual: actualText,
      },
      "评论内容填入结果"
    );

    if (actualText !== normalizedComment) {
      throw new Error(
        `评论填入结果不一致，预期：${normalizedComment}，实际：${actualText}`
      );
    }

    this.logger.info(
      { comment: actualText },
      "评论内容填入成功"
    );
  }


  // TODO（练习：评论发布功能，先实现人工确认版）
  // 1. 用开发者工具检查当前页面“发布/发送”按钮的真实 DOM 和可访问名称。
  // 2. 在 XhsPage 中新增独立的 submitComment()，不要把发布动作放进 fillCommentInput()。
  // 3. submitComment() 先检查按钮唯一、可见、可用，再执行一次点击。
  // 4. 点击后等待明确的成功反馈，并检查评论列表是否出现目标评论；
  //    不能仅凭输入框清空、按钮消失或 click() 未报错就认定发布成功。
  // 5. main.ts 先要求人工输入 y 确认，先做单篇测试，不接入无人值守批量发布。
  // 6. 只有确认发布成功后，才记录“已发布”；当前 markProcessed() 记录的是草稿流程已处理，
  //    不代表评论已发布。

  // ==============================
  // 固定停留
  // ==============================

  /**
   * 固定等待指定毫秒数。
   * 与 waitFor() 不同，它不等待页面条件，只是无条件 sleep duration 毫秒。
   * 返回 duration 便于调用方记录本次使用的等待时长。
   */
  async waitFixedDuration(
    duration = 3000
  ): Promise<number> {
    if (
      !Number.isSafeInteger(duration) ||
      duration < 0
    ) {
      throw new Error(
        `固定停留时间不合法：${duration}`
      );
    }

    this.logger.info(
      { duration },
      "开始笔记详情固定停留"
    );

    await sleep(duration);

    this.logger.info(
      { duration },
      "笔记详情固定停留完成"
    );

    return duration;
  }

  // ==============================
  // 滚动加载
  // ==============================

  /**
   * 使用鼠标滚轮向下滚动 distance 像素。
   * 滚动后额外 sleep 800ms 给页面滚动和懒加载留出反应时间；
   * 这段固定等待不保证新笔记一定已经加载完成。
   */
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

  /**
   * 等待当前 DOM 中出现至少一个不在 processedNoteIds 中的笔记 ID。
   * waitForFunction 在页面上下文中扫描封面链接并解析 ID；
   * polling: 250 表示定期检查。超时返回 false，其他异常继续抛出。
   */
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

  // ==============================
  // 笔记详情关闭
  // ==============================

  /**
   * 关闭笔记详情：优先点击 X 按钮；按钮不存在、点击失败或详情仍打开时尝试 Escape；
   * 两种方式都失败则采集 DOM 诊断并抛错。
   * 当前策略不点击遮罩，也不使用随机坐标。
   */
  // 只点击右上角 X 按钮关闭详情。
  // X 按钮失败后，才使用 Escape 作为备用方案。
  // 不点击遮罩，不使用随机坐标或中央坐标。
  async closeNoteDetail(): Promise<void> {
    this.logger.info("开始通过 X 按钮关闭笔记详情");

    const detailMask = this.page.locator(
      ".note-detail-mask"
    );

    // ==============================
    // 第一阶段：检查当前状态
    // ==============================

    const isVisible = await detailMask.isVisible();

    if (!isVisible && this.isSearchResultsPage()) {
      this.logger.warn(
        "详情弹层已经关闭，无需重复操作"
      );

      await this.logDetailClosed(
        "已经关闭，无需操作"
      );

      return;
    }

    // ==============================
    // 第二阶段：定位 X 关闭按钮
    // ==============================

    const closeButton = detailMask
      .locator(".close-circle")
      .first();

    const closeButtonCount = await closeButton.count();

    this.logger.info(
      {
        maskVisible: isVisible,
        closeButtonCount,
      },
      "关闭叉号按钮定位结果"
    );

    // ==============================
    // 第三阶段：点击 X 按钮
    // ==============================

    if (closeButtonCount > 0) {
      try {
        // 等待关闭按钮可见
        await closeButton.waitFor({
          state: "visible",
          timeout: 5000,
        });

        // 使用 Locator 点击真实关闭按钮
        await closeButton.click({
          timeout: 5000,
        });

        this.logger.info(
          "已执行 X 关闭按钮点击，等待详情弹层关闭"
        );

        // 优先等待详情遮罩隐藏
        try {
          await detailMask.waitFor({
            state: "hidden",
            timeout: 5000,
          });
        } catch {
          this.logger.warn(
            "点击 X 后，详情遮罩在 5 秒内仍未隐藏"
          );
        }

        // 再检查当前状态
        const maskStillVisible =
          await detailMask.isVisible();

        const returnedToSearch =
          this.isSearchResultsPage() ||
          await this.waitForSearchResults(2000);

        // 遮罩已经隐藏，或者已经返回搜索结果页
        if (!maskStillVisible || returnedToSearch) {
          await this.logDetailClosed(
            "点击 X 关闭按钮"
          );

          return;
        }

        this.logger.warn(
          {
            currentUrl: this.page.url(),
            maskStillVisible,
            returnedToSearch,
          },
          "点击 X 按钮后详情仍然存在，准备尝试 Escape"
        );

      } catch (error: unknown) {
        this.logger.warn(
          {
            err: error,
            closeButtonCount,
          },
          "点击 X 关闭按钮失败，准备尝试 Escape"
        );
      }

    } else {
      this.logger.warn(
        "没有找到 .close-circle 按钮，准备尝试 Escape"
      );
    }

    // ==============================
    // 第四阶段：Escape 备用关闭
    // ==============================

    try {
      await this.page.keyboard.press("Escape");

      this.logger.info(
        "已发送 Escape 按键，等待详情关闭"
      );

    } catch (error: unknown) {
      this.logger.warn(
        { err: error },
        "发送 Escape 按键时发生异常"
      );
    }

    // 等待详情遮罩隐藏
    try {
      await detailMask.waitFor({
        state: "hidden",
        timeout: 5000,
      });
    } catch {
      this.logger.warn(
        "Escape 后详情遮罩仍然可见"
      );
    }

    const maskStillVisible =
      await detailMask.isVisible();

    const returnedToSearch =
      this.isSearchResultsPage() ||
      await this.waitForSearchResults(2000);

    if (!maskStillVisible || returnedToSearch) {
      await this.logDetailClosed(
        "Escape"
      );

      return;
    }

    // ==============================
    // 第五阶段：最终诊断
    // ==============================

    const diagnostics =
      await this.getCloseDiagnostics();

    this.logger.error(
      {
        diagnostics,
        closeButtonCount,
        currentUrl: this.page.url(),
      },
      "X 按钮和 Escape 均未能关闭笔记详情"
    );

    throw new Error(
      "笔记详情关闭失败，已尝试 X 按钮和 Escape"
    );
  }
}
