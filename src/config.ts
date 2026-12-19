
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

    task: {
        keyword: "AI漫剧",
        targetCount: 0, // 0 表示不限制成功数，首次试跑可改为 2
        // 详情加载并校验成功后的停留时间（毫秒）
        minStayMs: 1000,
        maxStayMs: 2000,
        // 从第二次尝试开始，打开下一篇前额外等待（毫秒），上一篇失效也会等待
        minGapMs: 2000,
        maxGapMs: 3000,
        scrollRatio: 0.5,
        maxIdleRounds: 4,
        maxScrolls: 300,
        loadWaitMs: 2500,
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
