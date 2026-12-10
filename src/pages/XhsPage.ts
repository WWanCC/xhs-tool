import type { Page } from "playwright";

import { createLogger } from "../logger/index.js";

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

  // 打开小红书
  async open(url: string): Promise<void> {
    this.logger.info({ url }, "开始打开小红书");

    await this.page.goto(url, {
      waitUntil: "domcontentloaded",
    });

    this.logger.info(await this.getPageInfo(), "小红书页面加载完成");
  }

  // 获取当前页面信息
  async getPageInfo(): Promise<XhsPageInfo> {
    return {
      url: this.page.url(),
      title: await this.page.title(),
    };
  }

  // 点击搜索框
  async clickSearchInput(): Promise<void> {
    this.logger.info("开始点击搜索框");

    // 1. 定位搜索框
    const searchInput = this.page.locator("#search-input-in-feeds");

    // 2. 检查匹配数量
    const count = await searchInput.count();

    this.logger.info({ count }, "搜索框定位结果");

    if (count !== 1) {
      throw new Error(`搜索框数量异常，预期 1 个，实际 ${count} 个`);
    }

    // 3. 等待搜索框可见
    await searchInput.waitFor({
      state: "visible",
      timeout: 10000,
    });

    // 4. 点击搜索框
    await searchInput.click();

    // 5. 检查是否成功获得焦点
    const isFocused = await searchInput.evaluate((element) => {
      return document.activeElement === element;
    });

    this.logger.info({ isFocused }, "搜索框点击结果");

    if (!isFocused) {
      throw new Error("搜索框没有成功获得焦点");
    }
  }
}
