
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { logger } from "../../logger.js";

const log = logger.child({ module: "[auth]" });

export async function waitForManualLogin(): Promise<void> {
    const rl = createInterface({
        input: stdin,
        output: stdout,
    });

    try {
        await rl.question(
            "\n在浏览器内完成小红书登录，完成后按 Enter 继续...\n",
        );

        log.info("Manual login confirmation received");
    } finally {
        rl.close();
    }
}
