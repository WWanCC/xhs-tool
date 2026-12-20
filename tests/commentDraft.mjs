import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { appConfig } from '../dist/config.js';
import { createCommentEditor } from '../dist/xhs/commentEditor/createCommentEditor.js';
import { createNotePage } from '../dist/xhs/notePage/createNotePage.js';
import { createNoteTask } from '../dist/tasks/createNoteTask.js';

const buttons = '<div data-v-f91c09d4="" class="right-btn-area"><button data-v-f91c09d4="" class="btn submit gray" disabled=""> 发送 </button><button data-v-f91c09d4="" class="btn cancel"> 取消 </button></div>';
const id = '1'.padStart(24, '0');
const draft = '测试草稿，未发送。';

function fixture(mode, noteId) {
    const editor = mode === 'textarea'
        ? '<textarea id="content-textarea"></textarea>'
        : '<div id="content-textarea" contenteditable="true"></div>';
    return `<!doctype html><html><meta charset="utf-8">
        <style>
          .box { position: relative; width: 360px; height: 64px; }
          .not-active, #content-textarea { position:absolute; inset:0; background:white; }
        </style>
        <div id="noteContainer" note-id="${noteId}">
          <button class="btn submit">发送</button>
          <form>
            <div class="box">
              ${editor}
              <div class="not-active inner-when-not-active">
                <span>${mode === 'collapsed' ? '评论' : '说点什么...'}</span>
              </div>
            </div>
            ${mode === 'missing' ? '' : buttons}
            ${mode === 'duplicate' ? buttons : ''}
            <div hidden>${buttons}</div>
          </form>
        </div>
        <script>
          const mode = ${JSON.stringify(mode)};
          const input = document.querySelector('#content-textarea');
          const mask = document.querySelector('.not-active');
          const form = document.querySelector('form');
          const submit = form.querySelector('button.submit');
          window.events = [];
          if (mode === 'positions') {
            mask.innerHTML = '<span style="display:block;width:80px;height:24px">评论</span>';
            window.positions = [];
            document.addEventListener('pointerdown', e => {
              window.positions.push([e.target.id || e.target.innerText, e.offsetX, e.offsetY]);
            }, true);
          }
          if (mode === 'inside-buttons') {
            mask.innerHTML = '<div class="right-btn-area"><button class="btn submit"><span>评论</span></button></div>';
          }
          if (mode === 'challenge-after-entry') mask.innerHTML = '<span>评论</span>';
          // 捕获意外点击、按键或表单提交，即使发送按钮处于禁用状态也记录指针按下。
          for (const type of ['pointerdown', 'click', 'keydown', 'submit']) {
            document.addEventListener(type, e => {
              if (type === 'submit') e.preventDefault();
              if (type === 'submit' || type === 'keydown' || e.target.closest('button')) {
                events.push('unexpected:' + type);
              }
            }, true);
          }
          if (mode === 'existing') input.textContent = '原先写的内容';
          if (mode === 'direct' || mode === 'textarea') mask.hidden = true;
          if (mode === 'direct') input.focus();
          if (mode === 'wrong-label') submit.textContent = '转发';
          mask.onclick = () => {
            events.push(mask.textContent.trim());
            if (mask.textContent.trim() === '评论') {
              if (mode === 'challenge-after-entry') {
                document.body.insertAdjacentHTML('beforeend', '<span>请完成验证</span>');
              }
              setTimeout(() => {
                mask.innerHTML = mode === 'positions'
                  ? '<span style="display:block;width:160px;height:40px">说点什么...</span>'
                  : '<span>说点什么...</span>';
              }, 50);
              return;
            }
            mask.remove();
            if (mode === 'wrong-note') document.querySelector('#noteContainer').setAttribute('note-id', '2'.repeat(24));
            if (mode === 'blocked') document.body.insertAdjacentHTML('beforeend', '<span>请完成验证</span>');
            if (mode !== 'blurred' && mode !== 'positions') input.focus();
          };
          input.onclick = () => {
            events.push('editor-click');
            if (mode === 'blurred') input.blur();
          };
          input.oninput = () => {
            events.push('input');
            if (mode === 'rewrite') input.textContent = '被页面改写的文字';
            if (mode !== 'disabled' && submit) {
              // 模拟前端异步重建按钮，data-v 和 gray 都不再存在。
              setTimeout(() => { submit.outerHTML = '<button class="btn submit">发送</button>'; }, 50);
            }
          };
        </script></html>`;
}

test('离线评论编辑器，拦截所有请求', async t => {
    const oldTask = { ...appConfig.task };
    const oldTimeout = appConfig.timeout.action;
    t.after(() => {
        Object.assign(appConfig.task, oldTask);
        appConfig.timeout.action = oldTimeout;
    });
    const oldStay = appConfig.random.stayMs;
    t.after(() => { appConfig.random.stayMs = oldStay; });
    appConfig.random.stayMs = { min: 1, max: 1 };
    appConfig.task.targetCount = 1;
    appConfig.timeout.action = 1500;
    const browser = await chromium.launch(process.env.TEST_CHROMIUM
        ? { executablePath: process.env.TEST_CHROMIUM, args: ['--disable-gpu'] } : {});
    t.after(() => browser.close());

    async function setup(t, mode) {
        const context = await browser.newContext({ serviceWorkers: 'block' });
        t.after(() => context.close());
        const page = await context.newPage();
        const opened = [];
        const requests = [];
        await context.route('**/*', route => {
            const req = route.request();
            const url = new URL(req.url());
            const match = /^\/explore\/([a-f0-9]{24})$/.exec(url.pathname);
            if (req.method() !== 'GET' || !match || url.origin !== appConfig.xhs.baseUrl) {
                requests.push(req.method() + ' ' + url.pathname);
                return route.abort();
            }
            opened.push(match[1]);
            return route.fulfill({ contentType: 'text/html; charset=utf-8', body: fixture(mode, match[1]) });
        });
        const notes = [id, '2'.repeat(24)].map(noteId => ({
            noteId, href: appConfig.xhs.baseUrl + '/explore/' + noteId,
        }));
        const list = {
            async ready() {}, async getNotes() { return notes; }, async checkList() {},
            async advance() { return 'end'; },
        };
        const detail = createNotePage(page);
        const editor = createCommentEditor(page);
        const task = createNoteTask(list, detail, async () => {});
        const events = () => page.evaluate(() => window.events);
        const input = page.locator('#content-textarea');
        const run = (review = async () => {}, text = draft) => task.run({ editor, text, review });
        async function checkNoSend() {
            assert.deepEqual(requests, []);
            assert.deepEqual((await events()).filter(x => x.startsWith('unexpected:')), []);
        }
        return { page, input, run, editor, events, checkNoSend, opened, detail, notes };
    }

    await t.test('收起入口、占位文字、聚焦、单次填写、按钮重绘及人工暂停', async t => {
        const f = await setup(t, 'collapsed');
        let reviews = 0;
        const result = await f.run(async () => {
            reviews++;
            assert.deepEqual(f.opened, [id]);
            assert.equal(await f.input.innerText(), draft);
            assert.equal((await f.editor.readSendState()).disabled, false);
            assert.deepEqual(await f.events(), ['评论', '说点什么...', 'input']);
        });
        assert.equal(reviews, 1);
        assert.equal(result.processedCount, 1);
        assert.equal(result.reason, 'target');
        assert.deepEqual(f.opened, [id]);
        await f.checkNoSend();
    });

    await t.test('配置传到评论、占位文字和编辑器，重绘后每一步分别换算落点', async t => {
        const original = appConfig.random.click;
        t.after(() => { appConfig.random.click = original; });
        appConfig.random.click = { enabled: true, points: [{ xPct: 25, yPct: 75 }] };
        const f = await setup(t, 'positions');
        assert.equal((await f.run()).processedCount, 1);
        assert.deepEqual(await f.page.evaluate(() => window.positions), [
            ['评论', 20, 18], ['说点什么...', 40, 30], ['content-textarea', 90, 48],
        ]);
        assert.deepEqual(await f.events(), ['评论', '说点什么...', 'editor-click', 'input']);
        await f.checkNoSend();
    });

    await t.test('关闭随机落点后仍能填写和检查草稿', async t => {
        const original = appConfig.random.click;
        t.after(() => { appConfig.random.click = original; });
        appConfig.random.click = { enabled: false, points: [] };
        const f = await setup(t, 'collapsed');
        assert.equal((await f.run()).processedCount, 1);
        assert.deepEqual(await f.events(), ['评论', '说点什么...', 'input']);
        await f.checkNoSend();
    });

    await t.test('第一层入口点击后出现验证，第二层保持未点击', async t => {
        const f = await setup(t, 'challenge-after-entry');
        await assert.rejects(f.run(), /已停止任务/);
        assert.deepEqual(await f.events(), ['评论']);
        await f.checkNoSend();
    });

    await t.test('匹配的文字位于发送按钮内部时不能触发任何点击', async t => {
        const f = await setup(t, 'inside-buttons');
        await assert.rejects(f.run(), /Timeout/);
        assert.deepEqual(await f.events(), []);
        await f.checkNoSend();
    });

    await t.test('原样 HTML 的发送按钮禁用也能定位，排除取消、隐藏及其他同名按钮', async t => {
        const f = await setup(t, 'disabled');
        await f.detail.open(f.notes[0]);
        await f.editor.activate();
        assert.deepEqual(await f.editor.readSendState(), { disabled: true });
        await f.editor.fillDraft(draft);
        await f.editor.verifyDraft(draft);
        assert.deepEqual(await f.editor.readSendState(true), { disabled: true });
        assert.deepEqual(await f.events(), ['说点什么...', 'input']);
        await f.checkNoSend();
    });

    for (const mode of ['direct', 'textarea']) {
        await t.test('已激活编辑器或普通输入框 ' + mode, async t => {
            const f = await setup(t, mode);
            assert.equal((await f.run()).processedCount, 1);
            assert.deepEqual(await f.events(), mode === 'direct' ? ['input'] : ['editor-click', 'input']);
            await f.checkNoSend();
        });
    }

    await t.test('已有文字保持原样，暂停并中止，不能打开下一篇', async t => {
        const f = await setup(t, 'existing');
        let reviewed = false;
        await assert.rejects(f.run(async message => {
            assert.match(message, /已有内容/);
            reviewed = true;
        }), /原有评论/);
        assert.equal(reviewed, true);
        assert.equal(await f.input.innerText(), '原先写的内容');
        assert.deepEqual(await f.events(), ['说点什么...']);
        assert.deepEqual(f.opened, [id]);
        await f.checkNoSend();
    });

    await t.test('两篇串行复用同一详情页，确认前不会切换笔记', async t => {
        const f = await setup(t, 'direct');
        const count = appConfig.task.targetCount;
        t.after(() => { appConfig.task.targetCount = count; });
        appConfig.task.targetCount = 2;
        let reviews = 0;
        const result = await f.run(async message => {
            assert.match(message, /发送按钮可用/);
            reviews++;
            assert.equal(f.opened.length, reviews);
            assert.equal(await f.input.innerText(), draft);
            assert.equal(f.page.context().pages().length, 1);
            assert.deepEqual(await f.events(), ['input']);
            await f.checkNoSend();
        });
        assert.equal(reviews, 2);
        assert.equal(result.processedCount, 2);
        assert.deepEqual(f.opened, [id, '2'.repeat(24)]);
    });

    await t.test('核对期间出现验证提示，不再打开下一篇', async t => {
        const f = await setup(t, 'direct');
        await assert.rejects(f.run(() => f.page.evaluate(() => {
            document.body.insertAdjacentHTML('beforeend', '<div>安全验证</div>');
        })), /已停止任务/);
        assert.deepEqual(f.opened, [id]);
        await f.checkNoSend();
    });

    for (const [mode, expected] of [
        ['missing', /Timeout/], ['duplicate', /strict mode violation/],
        ['wrong-label', /Timeout/], ['wrong-note', /ID 不匹配/],
        ['blocked', /已停止任务/], ['blurred', /Timeout/],
    ]) {
        await t.test('输入前停止 ' + mode, async t => {
            const f = await setup(t, mode);
            await assert.rejects(f.run(), expected);
            assert.equal(await f.input.innerText(), '');
            assert.deepEqual(f.opened, [id]);
            await f.checkNoSend();
        });
    }

    await t.test('页面改写输入或人工检查期间文本变化都不能记为完成', async t => {
        const f = await setup(t, 'rewrite');
        await assert.rejects(f.run(), /回读不一致/);
        await f.checkNoSend();
        const g = await setup(t, 'direct');
        await assert.rejects(g.run(() => g.input.evaluate(e => { e.textContent = '已修改'; })), /回读不一致/);
        await g.checkNoSend();
    });

    await t.test('空白草稿在导航前终止', async t => {
        const f = await setup(t, 'direct');
        await assert.rejects(f.run(undefined, '  '), /不能为空/);
        assert.deepEqual(f.opened, []);
    });
});
