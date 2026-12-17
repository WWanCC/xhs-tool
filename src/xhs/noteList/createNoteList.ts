
import type { Page } from "playwright";
import { logger } from "../../logger.js";

const log = logger.child({ module: "[noteList]" });

export function createNoteList(page: Page) {
    // 定位搜索结果中的笔记封面链接
    const noteLinks = page.locator(
        'section.note-item a.cover[href^="/search_result/"]'
    );

    async function getIds(): Promise<string[]> {
        // 等待至少一篇笔记出现
        await noteLinks.first().waitFor({
            state: "visible",
        });

        // 读取当前 DOM 中所有笔记链接的 href
        const hrefs = await noteLinks.evaluateAll(
            elements =>
                elements.map(element =>
                    (element as HTMLAnchorElement).href
                )
        );

        // 从链接中提取笔记 ID
        const noteIds = hrefs
            .map(href => {
                const url = new URL(href);
                return url.pathname.split("/").pop() ?? "";
            })
            .filter(Boolean);

        // 去重
        const uniqueIds = [...new Set(noteIds)];

        log.info({
            count: uniqueIds.length,
        }, "Note IDs collected");

        return uniqueIds;
    }

    return {
        getIds,
    };
}
