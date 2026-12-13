import type { Locator, Page } from "playwright";
import { createLogger } from "../../logger/index.js";

/** 评论编辑器组件：激活输入区域、检测焦点、填入与验证草稿。 */
export class CommentEditor {
  private readonly logger = createLogger("CommentEditor");

  constructor(private readonly page: Page) {}

  /** Locator 是延迟定位对象，不缓存旧 DOM 节点。 */
  private getEditor(): Locator {
    return this.page.locator("#content-textarea");
  }

  /** 在浏览器上下文轮询编辑器焦点；普通超时返回 false。 */
  private async waitForCommentInputFocus(
    timeout = 1500
  ): Promise<boolean> {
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
  }

  /** 获取中心点命中的实际元素，仅用于诊断，不执行坐标点击。 */
  private async getPointerDiagnostics(commentInput: Locator) {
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
  }

  /** 读取最终焦点元素及其与编辑器的包含关系。 */
  private async getFocusDiagnostics(commentInput: Locator) {
    return commentInput.evaluate(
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
  }

  /** 处理已聚焦、占位入口和收起入口等页面状态，验证焦点后返回。 */
  async activate(): Promise<void> {
    this.logger.info("开始点击评论输入框");

    const commentInput = this.getEditor();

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

    let isFocused = await this.waitForCommentInputFocus(300);

    if (!isFocused && placeholderCount === 1) {
      await commentPlaceholder.waitFor({
        state: "visible",
        timeout: 5000,
      });

      await commentPlaceholder.click({
        timeout: 5000,
      });

      this.logger.info("已点击“说点什么...”占位文字");

      isFocused = await this.waitForCommentInputFocus();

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

      isFocused = await this.waitForCommentInputFocus(1500);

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

          isFocused = await this.waitForCommentInputFocus();
        }
      }
    }

    let pointerDiagnostics = await this.getPointerDiagnostics(commentInput);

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

      isFocused = await this.waitForCommentInputFocus();

      pointerDiagnostics = await this.getPointerDiagnostics(commentInput);
    }

    const focusDiagnostics = await this.getFocusDiagnostics(commentInput);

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

  /** 填入草稿后使用 innerText 回读验证，不发送。 */
  async fill(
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

    const commentInput = this.getEditor();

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
}
