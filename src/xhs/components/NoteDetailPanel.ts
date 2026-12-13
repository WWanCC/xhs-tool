import type { Page } from "playwright";
import { createLogger } from "../../logger/index.js";

/** 详情弹层组件：判断状态、关闭详情、记录关闭失败诊断。 */
export class NoteDetailPanel {
  private readonly logger = createLogger("NoteDetailPanel");

  constructor(private readonly page: Page) {}

  /** 只比较 URL pathname，不比较查询参数。 */
  private isSearchResultsPage(): boolean {
    try {
      return new URL(this.page.url()).pathname ===
        "/search_result_ai";
    } catch {
      return false;
    }
  }

  /** 等待搜索结果地址；普通超时返回 false。 */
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

  /** 记录关闭方式、当前 URL 和标题。 */
  private async logDetailClosed(
    method: string
  ): Promise<void> {
    this.logger.info(
      {
        method,
        url: this.page.url(),
        title: await this.page.title(),
      },
      "笔记详情关闭成功"
    );
  }

  /** 在浏览器上下文中读取遮罩和叉号的 DOM 状态。 */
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

  /** 优先点击 X；失败后尝试 Escape；不点击遮罩。 */
  async close(): Promise<void> {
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
