import { resolve } from "node:path";

// 浏览器运行模式
export type BrowserMode = "launch" | "cdp" | "persistent";

export interface BrowserConfig {
  mode: BrowserMode;

  headless: boolean;

  slowMo: number;

  // CDP 模式：连接已经运行并开放远程调试端口的 Chrome
  cdpEndpoint: string;

  // Persistent 模式：专用浏览器用户数据目录
  userDataDir: string;

  // CDP / Persistent 模式：优先查找包含该字符串的已有标签页
  targetUrlIncludes?: string;
}

export interface AppConfig {
  baseUrl: string;
  browser: BrowserConfig;
}

export const appConfig: AppConfig = {
  baseUrl: "https://www.xiaohongshu.com/",

  browser: {
    // 可选："cdp" | "persistent" | "launch"
    // 小红书日常自动化建议使用 persistent，复用专用登录状态。
    mode: "persistent",

    headless: false,
    slowMo: 100,

    cdpEndpoint: "http://127.0.0.1:9222",

    // 必须使用自动化专用目录，不要指向日常 Chrome 默认 User Data。
    userDataDir: resolve(process.cwd(), "data", "xhs-profile"),

    targetUrlIncludes: "xiaohongshu.com",
  },
};
