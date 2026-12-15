
import { createBrowser } from "./browser/createBrowser.js";
import { logger } from "./logger.js";

const log = logger.child({ module: "main" });

async function main(): Promise<void> {
    const session = await createBrowser();

    try {
        log.info(
            {
                pageCount: session.context.pages().length,
            },
            "Browser context ready",
        );
    } finally {
        await session.close();
    }
}

main().catch((error: unknown) => {
    log.error({ err: error }, "Application failed");
    process.exitCode = 1;
});
