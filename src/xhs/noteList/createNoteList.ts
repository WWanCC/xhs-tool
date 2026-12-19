import type { Page } from "playwright";
import { setTimeout as sleep } from "node:timers/promises";
import { appConfig } from "../../config.js";
import { assertAccessible } from "../guard.js";

export type Note = { noteId: string; href: string };

export function createNoteList(page: Page) {
    const covers = page.locator("section.note-item a.cover[href]");
    const origin = new URL(appConfig.xhs.baseUrl).origin;

    async function checkList() {
        await assertAccessible(page);
        if (!/^\/search_result(_ai)?\/?$/.test(new URL(page.url()).pathname)) {
            throw new Error("列表页已离开搜索结果");
        }
    }

    async function getNotes(): Promise<Note[]> {
        await checkList();
        const hrefs = await covers.evaluateAll(nodes =>
            nodes.map(node => (node as HTMLAnchorElement).href)
        );
        const notes: Note[] = [];
        for (const href of hrefs) {
            if (!URL.canParse(href)) continue;
            const url = new URL(href);
            const noteId = /^\/(?:search_result|explore)\/([a-f0-9]{24})\/?$/i.exec(url.pathname)?.[1];
            if (url.origin === origin && noteId && !url.username && !url.password) {
                notes.push({ noteId: noteId.toLowerCase(), href });
            }
        }
        return notes;
    }

    // 从封面向上寻找最近的滚动容器，普通网页则使用文档滚动元素。
    async function advance(attempted: Set<string>) {
        await checkList();
        const before = await getNotes();
        if (before.some(n => !attempted.has(n.noteId))) return "new";
        const position = await page.evaluate(ratio => {
            let el = document.querySelector("section.note-item a.cover[href]")?.parentElement;
            while (el && !(/^(auto|scroll|overlay)$/.test(getComputedStyle(el).overflowY)
                && el.scrollHeight > el.clientHeight)) el = el.parentElement;
            const root = el ?? document.scrollingElement ?? document.documentElement;
            const top = root.scrollTop;
            const bottom = top + root.clientHeight >= root.scrollHeight - 2;
            if (!bottom) root.scrollBy({ top: Math.ceil(root.clientHeight * ratio), behavior: "instant" });
            return { bottom, moved: root.scrollTop > top };
        }, appConfig.task.scrollRatio);

        const deadline = Date.now() + appConfig.task.loadWaitMs;
        do {
            await sleep(250);
            const notes = await getNotes();
            if (notes.some(n => !attempted.has(n.noteId))) return "new";
            if (position.moved) return "moved";
            if (position.bottom && await page.getByText(/^(没有更多了[~～]?|已经到底了|到底了|暂时没有找到相关笔记)$/).first().isVisible()) {
                return "end";
            }
        } while (Date.now() < deadline);
        return "idle";
    }

    async function ready() {
        await checkList();
        await covers.first().waitFor({state: "attached", timeout: appConfig.timeout.action});
        if (!(await getNotes()).length) throw new Error("未识别到有效笔记链接，请检查列表结构");
    }

    return { ready, getNotes, advance, checkList };
}
