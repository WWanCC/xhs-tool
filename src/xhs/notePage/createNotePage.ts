import type { Page } from "playwright";
import type { Note } from "../noteList/createNoteList.js";
import { appConfig } from "../../config.js";
import { assertAccessible } from "../guard.js";

export function createNotePage(page: Page) {
    const checkAccess = () => assertAccessible(page);

    async function verify(noteId: string) {
        await checkAccess();
        const path = new URL(page.url()).pathname;
        const id = /^\/(?:search_result|explore)\/([a-f0-9]{24})\/?$/i.exec(path)?.[1];
        if (id?.toLowerCase() !== noteId) throw new Error("详情地址与预期笔记不符");
        const detail = page.locator("#noteContainer, .note-detail-mask, #note-detail, .note-detail").filter({visible:true}).first();
        await detail.waitFor({ state: "visible", timeout: appConfig.timeout.action });
        const actual = await detail.getAttribute("note-id", {timeout: appConfig.timeout.action});
        if (actual && actual.toLowerCase() !== noteId) throw new Error("详情元素 ID 不匹配");
    }

    async function open(note: Note): Promise<boolean> {
        const response = await page.goto(note.href, {
            waitUntil: "domcontentloaded",
            timeout: appConfig.timeout.navigation,
        });
        await checkAccess();
        if (response && [404, 410].includes(response.status())) return false;
        if (!response?.ok()) throw new Error("详情请求异常 HTTP " + (response?.status() ?? "unknown"));
        await verify(note.noteId);
        return true;
    }

    return { open, verify, checkAccess };
}
