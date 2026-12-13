
import type { Locator, Page } from "playwright";
import { createLogger } from "../../logger/index.js";

export class CommentSubmit {
  private readonly logger = createLogger("CommentSubmit");

  constructor(private readonly page: Page) {}

  // 定位发送按钮
  private getSubmit(): Locator {
    return this.page.getByRole("button", {
      name: "发送",
      exact: true,
    });
  }

  // 点击发送按钮
  async clickSubmitButton(): Promise<void> {
    const submit = this.getSubmit();

    await submit.click({
      timeout: 5000,
    });

    this.logger.info("已点击评论发送按钮");
  }
}
