
import type { Locator, Page } from "playwright";

import { setTimeout as sleep } from "node:timers/promises";

import { createLogger } from "../logger/index.js";

// ==============================
// 类型定义
// ==============================

export interface XhsPageInfo {
  url: string;
  title: string;
}

export class XhsPage {
  private readonly logger = createLogger("XhsPage");

  constructor(private readonly page: Page) {}

  // ==============================
  // 内部定位方法
  // ==============================

  private getNoteCoverLinks(): Locator {
    return this.page.locator(
      'a.cover[href^="/search_result/"]'
    );
  }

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

  private isSearchResultsPage(): boolean {
    try {
      return new URL(this.page.url()).pathname ===
        "/search_result_ai";
    } catch {
      return false;
    }
  }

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

  async getPageInfo(): Promise<XhsPageInfo> {
    return {
      url: this.page.url(),
      title: await this.page.title(),
    };
  }

  // ==============================
  // 搜索功能
  // ==============================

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

  // ==============================
  // 固定停留
  // ==============================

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
