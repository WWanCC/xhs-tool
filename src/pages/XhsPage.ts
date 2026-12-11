
import type { Locator, Page } from "playwright";

import { setTimeout as sleep } from "node:timers/promises";

import { createLogger } from "../logger/index.js";

// ==============================
// 类型定义
// ==============================

// 小红书页面信息
export interface XhsPageInfo {
  url: string;
  title: string;
}

export class XhsPage {
  // 当前页面专属 Logger
  private readonly logger = createLogger("XhsPage");

  // 接收 BrowserManager 创建的 Page
  constructor(private readonly page: Page) {}

  // ==============================
  // 内部定位方法
  // ==============================

  // 获取当前页面所有笔记封面链接
  private getNoteCoverLinks(): Locator {
    return this.page.locator(
      'a.cover[href^="/search_result/"]'
    );
  }

  // 根据笔记 ID 定位封面链接
  private getNoteCoverLinkById(noteId: string): Locator {
    // 转义 CSS 属性选择器中的特殊字符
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

    // 兼容无参数、查询参数、hash 和尾部斜杠
    return this.page.locator([
      `a.cover[href="${href}"]`,
      `a.cover[href^="${href}?"]`,
      `a.cover[href^="${href}#"]`,
      `a.cover[href^="${href}/"]`,
    ].join(", "));
  }

  // 从 href 中提取笔记 ID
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

  // 判断当前是否已经回到搜索结果页
  private isSearchResultsPage(): boolean {
    try {
      return new URL(this.page.url()).pathname ===
        "/search_result_ai";
    } catch {
      return false;
    }
  }

  // 等待返回搜索结果页面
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

  // 记录笔记详情关闭结果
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

  // 收集关闭失败时的 DOM 诊断信息
  private async getCloseDiagnostics() {
    return this.page.evaluate(() => {
      const masks = Array.from(
        document.querySelectorAll<HTMLElement>(
          ".note-detail-mask"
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

        bodyText: document.body.innerText.slice(0, 500),
      };
    });
  }

  // ==============================
  // 页面基础操作
  // ==============================

  // 打开小红书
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

  // 获取当前页面信息
  async getPageInfo(): Promise<XhsPageInfo> {
    return {
      url: this.page.url(),
      title: await this.page.title(),
    };
  }

  // ==============================
  // 搜索功能
  // ==============================

  // 点击搜索框
  async clickSearchInput(): Promise<void> {
    this.logger.info("开始点击搜索框");

    // 1. 定位搜索框
    const searchInput = this.page.locator(
      "#search-input-in-feeds"
    );

    // 2. 检查匹配数量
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

    // 3. 等待搜索框可见
    await searchInput.waitFor({
      state: "visible",
      timeout: 10000,
    });

    // 4. 点击搜索框
    await searchInput.click();

    // 5. 检查是否成功获得焦点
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

  // 随机间隔逐字输入搜索关键词
  async typeSearchKeyword(
    keyword: string,
    minDelay = 80,
    maxDelay = 250
  ): Promise<void> {
    this.logger.info(
      { keyword, minDelay, maxDelay },
      "开始逐字输入搜索关键词"
    );

    // 1. 参数检查
    if (!keyword.trim()) {
      throw new Error(
        "搜索关键词不能为空"
      );
    }

    if (
      !Number.isInteger(minDelay) ||
      !Number.isInteger(maxDelay) ||
      minDelay < 0 ||
      maxDelay < minDelay
    ) {
      throw new Error(
        "随机延迟范围不合法"
      );
    }

    // 2. 点击搜索框
    await this.clickSearchInput();

    // 3. 获取搜索框 Locator
    const searchInput = this.page.locator(
      "#search-input-in-feeds"
    );

    // 4. 清空原有内容
    await searchInput.fill("");

    // 5. 将字符串拆分成字符数组
    const chars = Array.from(keyword);

    // 保存每次生成的随机延迟
    const delays: number[] = [];

    // 6. 逐字输入
    for (const [index, char] of chars.entries()) {

      // 输入当前字符
      await searchInput.pressSequentially(char);

      // 最后一个字符不需要等待
      if (index < chars.length - 1) {

        // 生成独立的随机等待时间
        const delay =
          Math.floor(
            Math.random() * (maxDelay - minDelay + 1)
          ) + minDelay;

        delays.push(delay);

        // 等待随机时间
        await sleep(delay);
      }
    }

    // 7. 获取实际输入内容
    const actualValue = await searchInput.inputValue();

    // 8. 验证输入结果
    if (actualValue !== keyword) {
      throw new Error(
        `输入内容不一致，预期：${keyword}，实际：${actualValue}`
      );
    }

    // 9. 记录输入结果和随机延迟
    this.logger.info(
      {
        keyword: actualValue,
        delays,
        delayCount: delays.length,
      },
      "逐字输入搜索关键词成功"
    );
  }

  // 提交搜索并等待 URL 变化
  async submitSearch(): Promise<void> {
    this.logger.info("开始提交搜索");

    // 1. 定位搜索框
    const searchInput = this.page.locator(
      "#search-input-in-feeds"
    );

    // 2. 等待搜索框可见
    await searchInput.waitFor({
      state: "visible",
      timeout: 10000,
    });

    // 3. 获取当前搜索关键词
    const keyword = await searchInput.inputValue();

    if (!keyword.trim()) {
      throw new Error(
        "搜索关键词不能为空"
      );
    }

    // 4. 创建 URL 等待任务
    const navigationPromise = this.page.waitForURL(
      (url) => url.pathname === "/search_result_ai",
      {
        timeout: 15000,
      }
    );

    // 5. 按下 Enter
    await searchInput.press("Enter");

    // 6. 等待 URL 满足条件
    await navigationPromise;

    // 7. 获取搜索后的页面信息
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

  // 获取当前 DOM 中的笔记数量
  async getNoteCount(): Promise<number> {
    this.logger.info(
      "开始获取当前笔记数量"
    );

    // 1. 定位所有笔记封面
    const coverLinks = this.getNoteCoverLinks();

    // 2. 等待第一篇笔记真正出现
    try {
      await coverLinks.first().waitFor({
        state: "visible",
        timeout: 15000,
      });

    } catch (error: unknown) {

      // 3. 等待失败时，收集 DOM 诊断信息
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

    // 4. 笔记出现后，再获取数量
    const count = await coverLinks.count();

    if (count === 0) {
      throw new Error(
        "等待结束后仍然没有找到笔记"
      );
    }

    // 5. 记录结果
    this.logger.info(
      { count },
      "当前 DOM 中找到的笔记数量"
    );

    return count;
  }

  // 获取当前 DOM 中所有笔记的 ID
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
  // 不再依赖 DOM 索引
  async openNoteById(
    noteId: string
  ): Promise<string> {
    const targetNoteId = noteId.trim();

    this.logger.info(
      { noteId: targetNoteId },
      "开始根据笔记 ID 定位目标笔记"
    );

    // 1. 检查笔记 ID
    if (!targetNoteId) {
      throw new Error(
        "笔记 ID 不能为空"
      );
    }

    // 2. 根据 ID 创建 Locator
    const noteCoverLinks =
      this.getNoteCoverLinkById(targetNoteId);

    // 3. 检查目标笔记是否存在
    const count = await noteCoverLinks.count();

    if (count === 0) {
      throw new Error(
        `当前 DOM 中没有找到笔记 ID：${targetNoteId}`
      );
    }

    // 同一 ID 如果存在多个链接，它们仍然指向同一篇笔记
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

    // 4. 等待目标封面可见
    await noteCover.waitFor({
      state: "visible",
      timeout: 15000,
    });

    // 5. 获取实际 href
    const noteHref = await noteCover.getAttribute("href");

    if (!noteHref) {
      throw new Error(
        `笔记 ${targetNoteId} 没有详情链接`
      );
    }

    // 6. 再次验证实际链接对应的 ID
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

    // 7. 允许两种详情页路径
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

    // 8. 确认上一条笔记详情已经关闭
    const detailMask = this.page.locator(
      ".note-detail-mask"
    );

    await detailMask.waitFor({
      state: "hidden",
      timeout: 10000,
    });

    // 9. 创建 URL 等待任务
    const navigationPromise = this.page.waitForURL(
      (url) => expectedPaths.has(url.pathname),
      {
        timeout: 15000,
        waitUntil: "commit",
      }
    );

    // 10. 点击 ID 对应的 Locator
    await Promise.all([
      navigationPromise,
      noteCover.click(),
    ]);

    // 11. 等待详情弹层出现
    await detailMask.waitFor({
      state: "visible",
      timeout: 15000,
    });

    // 12. 验证最终打开的笔记 ID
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
  // 随机停留
  // ==============================

  // 笔记详情随机停留
  async waitRandomDuration(
    minDelay = 2000,
    maxDelay = 5000
  ): Promise<number> {

    // 1. 参数检查
    if (
      !Number.isInteger(minDelay) ||
      !Number.isInteger(maxDelay) ||
      minDelay < 0 ||
      maxDelay < minDelay
    ) {
      throw new Error(
        "随机停留时间范围不合法"
      );
    }

    // 2. 生成随机停留时间
    const duration =
      Math.floor(
        Math.random() * (maxDelay - minDelay + 1)
      ) + minDelay;

    this.logger.info(
      {
        minDelay,
        maxDelay,
        duration,
      },
      "开始笔记详情随机停留"
    );

    // 3. 等待
    await sleep(duration);

    this.logger.info(
      { duration },
      "笔记详情随机停留完成"
    );

    return duration;
  }

  // ==============================
  // 滚动加载
  // ==============================

  // 向下滚动指定距离
  async scrollDown(
    distance: number
  ): Promise<void> {

    // 1. 参数检查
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

    // 2. 执行鼠标滚轮操作
    await this.page.mouse.wheel(
      0,
      distance
    );

    // 3. 等待页面响应滚动和加载
    await sleep(800);

    this.logger.info(
      { distance },
      "页面滚动完成"
    );
  }

  // 等待尚未处理的新笔记出现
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

  // 随机点击遮罩空白区域，关闭笔记详情
  async closeNoteDetail(): Promise<void> {
    this.logger.info(
      "开始关闭笔记详情"
    );

    const detailMask = this.page.locator(
      ".note-detail-mask"
    );

    // ==============================
    // 第一阶段：检查当前状态
    // ==============================

    const isVisible = await detailMask.isVisible();

    // 遮罩已经不可见
    if (!isVisible) {

      // 情况 1：已经返回搜索结果页
      if (this.isSearchResultsPage()) {
        this.logger.warn(
          "详情弹层已经关闭，无需重复操作"
        );

        await this.logDetailClosed(
          "已经关闭，无需操作"
        );

        return;
      }

      // 情况 2：仍然处于详情页，尝试 Escape
      this.logger.warn(
        {
          url: this.page.url(),
          maskCount: await detailMask.count(),
        },
        "详情页遮罩不可见，尝试 Escape"
      );

      await this.page.keyboard.press("Escape");

      const returnedToSearch =
        await this.waitForSearchResults(3000);

      if (returnedToSearch) {
        await this.logDetailClosed(
          "Escape（遮罩原本不可见）"
        );

        return;
      }

      // Escape 失败，输出诊断信息
      const diagnostics =
        await this.getCloseDiagnostics();

      this.logger.error(
        { diagnostics },
        "详情页遮罩不可见，Escape 也未能关闭详情"
      );

      throw new Error(
        "笔记详情无法关闭，请检查 DOM 诊断日志"
      );
    }

    // ==============================
    // 第二阶段：获取遮罩位置
    // ==============================

    const box = await detailMask.boundingBox();

    if (!box) {
      this.logger.warn(
        "无法获取遮罩位置，准备使用 Escape"
      );

    } else {

      // 获取浏览器可视区域尺寸
      const viewport = await this.page.evaluate(() => {
        return {
          width: window.innerWidth,
          height: window.innerHeight,
        };
      });

      // 留出 2px 边缘，避免点击元素边界
      const minX = Math.max(
        0,
        Math.ceil(box.x + 2)
      );

      const maxX = Math.min(
        viewport.width - 1,
        Math.floor(box.x + box.width - 2)
      );

      const minY = Math.max(
        0,
        Math.ceil(box.y + 2)
      );

      const maxY = Math.min(
        viewport.height - 1,
        Math.floor(box.y + box.height - 2)
      );

      this.logger.info(
        {
          box,
          viewport,
          minX,
          maxX,
          minY,
          maxY,
        },
        "遮罩层可点击范围"
      );

      // ==============================
      // 第三阶段：随机寻找有效坐标
      // ==============================

      const maxAttempts = 5;

      let validClickCount = 0;

      if (minX <= maxX && minY <= maxY) {

        for (
          let attempt = 1;
          attempt <= maxAttempts;
          attempt++
        ) {

          // 生成随机整数坐标
          const x =
            Math.floor(
              Math.random() * (maxX - minX + 1)
            ) + minX;

          const y =
            Math.floor(
              Math.random() * (maxY - minY + 1)
            ) + minY;

          // 判断坐标是否直接命中遮罩层
          const isMask = await detailMask.evaluate(
            (element, position) => {
              const target = document.elementFromPoint(
                position.x,
                position.y
              );

              return target === element;
            },
            { x, y }
          );

          // 没有直接命中遮罩层，重新生成坐标
          if (!isMask) {
            continue;
          }

          validClickCount++;

          this.logger.info(
            {
              x,
              y,
              attempt,
            },
            "找到有效的遮罩点击坐标"
          );

          // 点击有效坐标
          await this.page.mouse.click(x, y);

          // 等待返回搜索结果页
          const returnedToSearch =
            await this.waitForSearchResults(3000);

          if (returnedToSearch) {
            await this.logDetailClosed(
              "随机点击遮罩"
            );

            return;
          }

          // 如果遮罩已经消失，但 URL 没有变化，
          // 不继续随机点击，转入备用关闭逻辑
          if (!(await detailMask.isVisible())) {
            break;
          }

          this.logger.warn(
            {
              x,
              y,
              attempt,
            },
            "遮罩点击后详情仍然存在"
          );
        }
      }

      this.logger.warn(
        {
          validClickCount,
          maxAttempts,
        },
        "随机点击未能关闭弹层，尝试 Escape"
      );
    }

    // ==============================
    // 第四阶段：Escape 备用关闭
    // ==============================

    await this.page.keyboard.press("Escape");

    const returnedToSearch =
      await this.waitForSearchResults(3000);

    if (returnedToSearch) {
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
      { diagnostics },
      "随机点击和 Escape 均未能关闭笔记详情"
    );

    throw new Error(
      "笔记详情关闭失败，已尝试随机点击遮罩和 Escape"
    );
  }
}
