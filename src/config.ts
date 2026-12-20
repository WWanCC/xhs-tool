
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
        // 搜索关键词
        keyword: "AI漫剧",

        // 目标成功处理数量，0 表示不限制
        targetCount: 1, // 初次检查评论草稿只处理 1 篇

        // 打开帖子后的最短停留时间（毫秒）
        minStayMs: 2000,

        // 打开帖子后的最长停留时间（毫秒）
        maxStayMs: 4000,

        // 打开下一篇之前的最短等待时间（毫秒）
        minGapMs: 2000,

        // 打开下一篇之前的最长等待时间（毫秒）
        maxGapMs: 3000,

        // 每次滚动的距离占可视区域高度的比例
        scrollRatio: 0.5,

        // 允许连续无法推进的最大轮数
        maxIdleRounds: 4,

        // 列表最大推进轮数
        maxScrolls: 300,

        // 等待列表加载新帖子的时间上限（毫秒）
        loadWaitMs: 3000,
    },

    // 只写入页面并回读，不提交。关闭后恢复仅浏览模式。
    comment: {
        enabled: true,
        draftText: "这是一条测试草稿",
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
