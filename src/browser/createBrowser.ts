
import { chromium, type BrowserContext } from "playwright";
import { appConfig } from "../config.js";
import { logger } from "../logger.js";

const log = logger.child({ module: "[browser]" });

export type BrowserSession = {
    context: BrowserContext;
    close: () => Promise<void>;
};

export async function createBrowser(): Promise<BrowserSession> {
    const { mode, headless, userDataDir, cdpEndpoint } =
        appConfig.browser;

    if (mode === "persistent") {
        const context = await chromium.launchPersistentContext(
            userDataDir,
            { headless },
        );

        log.info({ mode }, "Persistent browser started");

        return {
            context,
            close: async () => {
                await context.close();
                log.info({ mode }, "Persistent browser closed");
            },
        };
    }

    const browser = await chromium.connectOverCDP(cdpEndpoint);
    const context = browser.contexts()[0];

    if (!context) {
        await browser.close();

        throw new Error(
            "CDP connection succeeded, but no BrowserContext was found.",
        );
    }

    log.info({ mode }, "Connected to existing browser via CDP");

    return {
        context,
        close: async () => {
            await browser.close();
            log.info({ mode }, "CDP connection closed");
        },
    };
}
