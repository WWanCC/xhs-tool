import { errors, type Page } from "playwright";
import { clickWithin } from "../../browser/clickWithin.js";
import { logger } from "../../logger.js";
import { appConfig } from "../../config.js";
import { assertAccessible } from "../guard.js";

const log = logger.child({ module: "[commentEditor]" });

export function createCommentEditor(page: Page) {
    const timeout = appConfig.timeout.action;
    // 限定在评论入口内，避免点击正文、评论列表或操作按钮中的同名文字。
    const mask = page.locator(".not-active.inner-when-not-active:visible");
    const entry = mask.locator("span:visible").filter({ hasText: /^\s*评论\s*$/ });
    const placeholder = mask.locator("span:visible").filter({
        hasText: /^\s*说点什么(?:\.{3}|…{1,2}|。{3})?\s*$/,
    });

    // 遮罩消失后才允许使用编辑器。Locator 会在页面重绘时重新定位。
    const activeArea = page.locator("body").filter({ hasNot: mask });
    const editor = activeArea.locator("#content-textarea:visible");
    const focused = activeArea.locator("#content-textarea:visible:focus-within");

    // 不依赖 data-v-*、gray 或 disabled。按钮只在本模块内读取，不向调用方暴露。
    const sendButton = page.locator(".right-btn-area button.btn.submit:visible")
        .and(page.getByRole("button", { name: "发送", exact: true }));

    // 激活流程只能使用这三个控件。发送、取消都不参与选择。
    const controls = { entry, placeholder, editor };
    const buttons = ":is(.right-btn-area, button.btn.submit, button.btn.cancel)";
    const outsideButtons = page.locator(`:is(span, #content-textarea):not(${buttons}, ${buttons} *)`);
    async function clickControl(control: keyof typeof controls) {
        await assertAccessible(page);
        const target = controls[control].and(outsideButtons).filter({ hasNot: page.locator(buttons) });
        const result = await clickWithin(target, appConfig.random.click, timeout);
        log.info({ control, ...result }, "已点击评论区控件");
    }

    async function activate(): Promise<void> {
        await assertAccessible(page);
        // first 仅用于等待任一入口出现。实际点击保持严格定位，有歧义就停止。
        await entry.or(placeholder).or(editor).first().waitFor({ state: "visible", timeout });
        if (await entry.isVisible()) {
            await clickControl("entry");
            await assertAccessible(page);
            await placeholder.or(editor).first().waitFor({ state: "visible", timeout });
        }
        if (await placeholder.isVisible()) {
            await clickControl("placeholder");
            await assertAccessible(page);
        }
        await editor.waitFor({ state: "visible", timeout });
        if (!await editor.isEditable({ timeout })) throw new Error("评论编辑器不可编辑");
        if (!await focused.isVisible()) await clickControl("editor");
        // fill 自身也会聚焦，必须在填写之前确认入口激活成功。
        await focused.waitFor({ state: "visible", timeout });
        await assertAccessible(page);
    }

    async function readDraft() {
        return editor.evaluate(el => {
            if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
                return { text: el.value, hasAttachment: false };
            }
            if (!(el instanceof HTMLElement) || !el.isContentEditable) {
                throw new Error("无法确认评论编辑器类型");
            }
            return {
                text: el.innerText,
                hasAttachment: !!el.querySelector('img, video, audio, [contenteditable="false"]'),
            };
        }, undefined, { timeout });
    }

    async function hasContent(): Promise<boolean> {
        const { text, hasAttachment } = await readDraft();
        return hasAttachment || text.trim().length > 0;
    }

    async function fillDraft(text: string): Promise<void> {
        if (!text.trim()) throw new Error("评论草稿不能为空");
        await assertAccessible(page);
        if (!await focused.isVisible()) throw new Error("评论编辑器已失去焦点");
        if (await hasContent()) throw new Error("评论编辑器已有内容，停止以免覆盖");
        await focused.fill(text.trim(), { timeout });
    }

    async function verifyDraft(text: string): Promise<void> {
        const actual = await readDraft();
        const normalize = (value: string) => value.replace(/\r\n?/g, "\n").trim();
        if (!text.trim() || actual.hasAttachment || normalize(actual.text) !== normalize(text)) {
            throw new Error("评论草稿回读不一致，任务已停止");
        }
    }

    async function readSendState(afterInput = false) {
        await sendButton.waitFor({ state: "visible", timeout });
        if (afterInput && await sendButton.isDisabled({ timeout })) {
            // 部分页面会延迟更新 disabled。短暂等待，依然禁用也是有效的观察结果。
            try {
                await sendButton.and(page.getByRole("button", { disabled: false }))
                    .waitFor({ state: "visible", timeout: Math.min(timeout, 1000) });
            } catch (error) {
                if (!(error instanceof errors.TimeoutError)) throw error;
            }
            await sendButton.waitFor({ state: "visible", timeout });
        }
        return { disabled: await sendButton.isDisabled({ timeout }) };
    }

    return { activate, hasContent, fillDraft, verifyDraft, readSendState };
}
