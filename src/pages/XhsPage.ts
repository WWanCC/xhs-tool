import type { Page } from "playwright";

import { setTimeout as sleep } from "node:timers/promises";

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

  // 随机间隔逐字输入搜索关键词
  async typeSearchKeyword(
    keyword: string,
    minDelay = 80,
    maxDelay = 250,
  ): Promise<void> {
    this.logger.info({ keyword, minDelay, maxDelay }, "开始逐字输入搜索关键词");

    // 1. 参数检查
    if (!keyword.trim()) {
      throw new Error("搜索关键词不能为空");
    }

    if (
      !Number.isInteger(minDelay) ||
      !Number.isInteger(maxDelay) ||
      minDelay < 0 ||
      maxDelay < minDelay
    ) {
      throw new Error("随机延迟范围不合法");
    }

    // 2. 点击搜索框
    await this.clickSearchInput();

    // 3. 获取搜索框 Locator
    const searchInput = this.page.locator("#search-input-in-feeds");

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
          Math.floor(Math.random() * (maxDelay - minDelay + 1)) + minDelay;

        delays.push(delay);

        // 等待随机时间
        await sleep(delay);
      }
    }

    // 7. 获取实际输入内容
    const actualValue = await searchInput.inputValue();

    // 8. 验证输入结果
    if (actualValue !== keyword) {
      throw new Error(`输入内容不一致，预期：${keyword}，实际：${actualValue}`);
    }

    // 9. 记录输入结果和随机延迟
    this.logger.info(
      {
        keyword: actualValue,
        delays,
        delayCount: delays.length,
      },
      "逐字输入搜索关键词成功",
    );
  }

  // 提交搜索
 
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
      throw new Error("搜索关键词不能为空");
    }

    // 4. 创建 URL 等待任务
    // 注意：这里先不使用 await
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

}
