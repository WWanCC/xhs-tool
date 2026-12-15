
/**
 * 浏览器运行模式
 */
export type BrowserMode = "persistent" | "cdp";

const browserMode: BrowserMode = "persistent";

/**
 * 应用程序配置
 */
export const appConfig = {
    // 浏览器配置
    browser: {
        mode: browserMode,
        headless: false,
        userDataDir: "./data/v2-profile",
        cdpEndpoint: "http://127.0.0.1:9222",
    },

    // 小红书配置
    xhs: {
        baseUrl: "https://www.xiaohongshu.com",
    },

    // 超时配置（毫秒）
    timeout: {
        action: 10_000,
        navigation: 30_000,
    },

    // 日志配置
    log: {
        level: "info",
    },
} as const;
