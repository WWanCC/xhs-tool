import type { Locator } from "playwright";
import * as random from "../utils/random.js";
import { checkClickConfig, type ClickConfig } from "../config.js";

// 每次操作都通过 Locator 读取当前控件。行内 span 的 clientWidth 可能为 0。
async function measurePaddingBox(target: Locator, timeout: number) {
    await target.scrollIntoViewIfNeeded({ timeout });
    return target.evaluate(el => {
        const rects = el.getClientRects();
        const box = rects[0];
        // 多行文本的外接矩形可能包含空白区域，交给 Playwright 选择可见落点。
        if (!box || rects.length !== 1) return null;
        const css = getComputedStyle(el);
        const width = Math.floor(box.width - parseFloat(css.borderLeftWidth) - parseFloat(css.borderRightWidth));
        const height = Math.floor(box.height - parseFloat(css.borderTopWidth) - parseFloat(css.borderBottomWidth));
        return width >= 3 && height >= 3 ? { width, height } : null;
    }, undefined, { timeout });
}

// 只点击已经选定的控件。位置相对内边距框，不使用页面坐标，也不强制点击。
export async function clickWithin(target: Locator, config: ClickConfig, timeout: number) {
    checkClickConfig(config);
    const size = config.enabled ? await measurePaddingBox(target, timeout) : null;
    if (!size) {
        await target.click({ timeout });
        return { mode: config.enabled ? "auto-layout" : "auto" };
    }

    // 先取一整对坐标，再换算为控件内部的 CSS 像素，避免取整落在边缘。
    const point = random.pick(config.points);
    const offset = (length: number, pct: number) =>
        Math.max(1, Math.min(length - 1, Math.round(length * pct / 100)));
    const position = {
        x: offset(size.width, point.xPct),
        y: offset(size.height, point.yPct),
    };
    await target.click({ position, timeout });
    return { mode: "relative", point, position };
}
