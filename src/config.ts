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

        // 每次滚动的距离占可视区域高度的比例
        scrollRatio: 0.5,

        // 允许连续无法推进的最大轮数
        maxIdleRounds: 4,

        // 列表最大推进轮数
        maxScrolls: 300,

        // 等待列表加载新帖子的时间上限（毫秒）
        loadWaitMs: 3000,
    },

    // 这里只写区间和候选值，在每次需要使用时再取值。
    random: {
        stayMs: { min: 2000, max: 4000 }, // 成功打开后的停留时间
        gapMs: { min: 2000, max: 3000 },  // 下一篇之前的等待时间

        // 评论区激活。所有点都相对于本次选中的同一个控件，单位为百分比。
        click: {
            enabled: true, // false 恢复 Playwright 默认点击，停留时间不受影响
            points: [
                { xPct: 25, yPct: 50 }, // 左侧
                { xPct: 50, yPct: 50 }, // 中间
                { xPct: 75, yPct: 50 }, // 右侧
            ],
        },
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

type PointPercent = Readonly<{ xPct: number; yPct: number }>;
export type ClickConfig = Readonly<{
    enabled: boolean;
    points: readonly PointPercent[];
}>;

export function checkClickConfig(config: ClickConfig): void {
    if (typeof config?.enabled !== "boolean") {
        throw new TypeError("random.click.enabled 必须是布尔值");
    }
    if (!config.enabled) return;
    if (!Array.isArray(config.points) || config.points.length === 0) {
        throw new RangeError("启用随机落点时 random.click.points 不能为空");
    }
    const valid = (value: number) => Number.isFinite(value) && value > 0 && value < 100;
    for (const [index, point] of config.points.entries()) {
        if (!valid(point?.xPct) || !valid(point?.yPct)) {
            throw new RangeError(`random.click.points[${index}] 的 xPct、yPct 必须大于 0 且小于 100`);
        }
    }
}

// 先检查全部参数，避免处理到下一篇才发现配置出错。
export function validateRandomConfig(): void {
    const { random } = appConfig;
    for (const name of ["stayMs", "gapMs"] as const) {
        const range = random[name];
        // 超出 Node.js 定时器的有效范围会使等待缩短到 1 毫秒。
        if (!Number.isInteger(range?.min) || !Number.isInteger(range?.max) ||
            range.min < 1 || range.max < range.min || range.max > 2_147_483_647) {
            throw new RangeError(`random.${name} 配置无效，请使用 1～2147483647 毫秒的整数，最小值不能超过最大值`);
        }
    }
    checkClickConfig(random.click);
}
