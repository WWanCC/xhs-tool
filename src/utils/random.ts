import { randomInt } from "node:crypto";

export type IntRange = Readonly<{ min: number; max: number }>;

// 两端都可以取到，最小值与最大值相等时，返回固定值。
export function int({ min, max }: IntRange): number {
    if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min > max) {
        throw new RangeError("请提供有效的整数区间，min 不能超过 max");
    }
    // 例如 2 到 4 共有 3 个选项，先取 0、1 或 2，最后加上起点 2。
    const count = max - min + 1;
    if (count >= 2 ** 48) throw new RangeError("整数区间过大");
    return min + randomInt(count);
}

// 只选取数据，调用方决定怎么用。支持 config.ts 里的 as const 数组。
export function pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new RangeError("没有可供选择的候选项");
    const index = int({ min: 0, max: items.length - 1 });
    // 上面已排除空数组，索引只会落在 0 到 length - 1。
    return items[index]!;
}
