import type { Page } from "playwright";
import { logger } from "../../logger.js";

const log = logger.child({ module: "[auth]" });

export async function checkLoginStatus(
    page: Page,
): Promise<boolean> {
    const profileLink = page.getByRole("link", {
        name: "我",
        exact: true,
    });

    const isVisible = await profileLink.isVisible();

    if (!isVisible) {
        log.info("Profile entry not visible");
        return false;
    }

    const href = await profileLink.getAttribute("href");

    const isLoggedIn = /^\/user\/profile\/[^/]+$/.test(
        href ?? "",
    );

    log.info({ isLoggedIn }, "Login status checked");

    return isLoggedIn;
}