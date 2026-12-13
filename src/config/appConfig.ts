
import { resolve } from "node:path";

// 浏览器运行模式：只保留 CDP 和 Persistent。
export type BrowserMode = "cdp" | "persistent";

export interface BrowserConfig {
  mode: BrowserMode;

  // Persistent 模式：是否使用无头浏览器。
  headless: boolean;

  // Persistent 模式：操作延迟。
  slowMo: number;

  // CDP 模式：连接已经运行并开放远程调试端口的 Chrome。
  cdpEndpoint: string;

  // Persistent 模式：专用浏览器用户数据目录。
  userDataDir: string;

  // 优先查找包含该字符串的已有标签页。
  targetUrlIncludes?: string;
}

export interface AppConfig {
  baseUrl: string;
  browser: BrowserConfig;
}

export const appConfig: AppConfig = {
  baseUrl: "https://www.xiaohongshu.com/",

  browser: {
    // 可选："cdp" | "persistent"
    mode: "persistent",

    headless: false,
    slowMo: 100,

    cdpEndpoint: "http://127.0.0.1:9222",

    // 使用自动化专用目录，不要指向日常 Chrome 默认 User Data。
    userDataDir: resolve(
      process.cwd(),
      "data",
      "xhs-profile",
    ),

    targetUrlIncludes: "xiaohongshu.com",
  },
};
