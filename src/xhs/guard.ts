import type { Page } from "playwright";
import { appConfig } from "../config.js";

export async function assertAccessible(page: Page) {
    const url = new URL(page.url());
    if (url.origin !== new URL(appConfig.xhs.baseUrl).origin ||
        /\/(website-login|login|captcha|verify|challenge|error)(\/|$)/i.test(url.pathname) ||
        await page.getByText(/^(访问异常|访问频繁|请完成验证|安全验证|请先登录|登录后查看|网络环境存在风险)/).first().isVisible()) {
        throw new Error("页面异常或需要登录、验证，已停止任务。");
    }
}
