import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";
import type { Page } from "playwright";

export async function waitForDraftReview(page: Page, message: string): Promise<void> {
    if (page.isClosed()) throw new Error("详情页已关闭");
    const rl = createInterface({ input: stdin, output: stdout });
    const stop = () => rl.close();
    page.once("close", stop);
    rl.once("SIGINT", stop);
    try {
        stdout.write(`\n${message}\n请切回运行程序的终端按回车确认，勿在网页评论框按回车。\n`);
        for await (const _line of rl) return;
        throw new Error("人工检查已中断，任务停止");
    } finally {
        page.off("close", stop);
        rl.close();
    }
}
