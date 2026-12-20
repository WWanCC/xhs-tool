import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import * as random from '../dist/utils/random.js';
import { clickWithin } from '../dist/browser/clickWithin.js';
import { appConfig, checkClickConfig, validateRandomConfig } from '../dist/config.js';

test('闭区间、固定值和空候选', () => {
    assert.equal(random.int({ min: 2000, max: 2000 }), 2000);
    assert.equal(random.int({ min: 0, max: 0 }), 0);
    assert.equal(random.int({ min: Number.MAX_SAFE_INTEGER, max: Number.MAX_SAFE_INTEGER }), Number.MAX_SAFE_INTEGER);
    assert.throws(() => random.int({ min: 0, max: 2 ** 48 - 1 }), RangeError);
    assert.equal(random.pick(['only']), 'only');
    assert.throws(() => random.pick([]), RangeError);
    assert.throws(() => random.int({ min: 7, max: 3 }), RangeError);
    assert.throws(() => random.int({ min: 0.5, max: 1 }), RangeError);
    for (const range of [appConfig.random.stayMs, appConfig.random.gapMs]) {
        for (let i = 0; i < 100; i++) {
            const ms = random.int(range);
            assert.ok(Number.isInteger(ms) && ms >= range.min && ms <= range.max);
        }
    }
});

const left = { xPct: 25, yPct: 50 };
const center = { xPct: 50, yPct: 50 };
const right = { xPct: 75, yPct: 50 };
const config = (...points) => ({ enabled: true, points });

test('任一候选点配置错误都提前报错，关闭后不使用配置点', () => {
    validateRandomConfig();
    assert.throws(() => checkClickConfig({ enabled: 'true', points: [left] }), /enabled/);
    assert.throws(() => checkClickConfig(config()), /不能为空/);
    for (const invalid of [0, -10, 100, 101, null, '25', undefined, NaN, Infinity]) {
        assert.throws(() => checkClickConfig(config(left, { ...right, xPct: invalid })), /points\[1\]/);
        assert.throws(() => checkClickConfig(config({ ...left, yPct: invalid }, right)), /points\[0\]/);
    }
    assert.doesNotThrow(() => checkClickConfig({ enabled: false, points: [] }));
});

test('落点和浏览器接收的点击事件一致，全程本地', async t => {
    const browser = await chromium.launch(process.env.TEST_CHROMIUM ?
        { executablePath: process.env.TEST_CHROMIUM, args: ['--disable-gpu'] } : {});
    t.after(() => browser.close());
    const page = await browser.newPage({ serviceWorkers: 'block' });
    await page.route('**/*', r => r.abort());
    await page.setContent(`<style>
        #entry { display:block;box-sizing:content-box;border:4px solid blue;
          width:100px;height:20px;padding:10px;margin:60px; }
        </style>
        <span id="entry">评论</span>
        <button>发送</button>
        <script>
          window.clicks = [];
          document.addEventListener('click', e => {
            window.clicks.push({ id: e.target.id, x: e.offsetX, y: e.offsetY });
          });
        </script>`);
    const entry = page.locator('#entry');
    const consume = () => page.evaluate(() => window.clicks.splice(0));
    async function verify(cfg, x, y) {
        const result = await clickWithin(entry, cfg, 2000);
        assert.equal(result.mode, 'relative');
        assert.deepEqual(result.position, { x, y });
        assert.deepEqual(await consume(), [{ id: 'entry', x, y }]);
    }

    await t.test('带边框与内边距的同一个控件，三组相对位置都能命中', async () => {
        for (const [point, x] of [[left, 30], [center, 60], [right, 90]]) {
            await verify(config(point), x, 20);
        }
        const result = await clickWithin(entry, config(left, center, right), 2000);
        assert.ok([30, 60, 90].includes(result.position.x));
        assert.deepEqual(await consume(), [{ id: 'entry', ...result.position }]);
    });

    await t.test('换掉 DOM 并改变尺寸后同一个 Locator 重新计算位置', async () => {
        await entry.evaluate(el => {
            const next = el.cloneNode(true);
            next.style.width = '180px';
            next.style.height = '60px';
            el.replaceWith(next);
        });
        await verify(config({ xPct: 25, yPct: 75 }), 50, 60);
        await verify(config({ xPct: 0.01, yPct: 99.99 }), 1, 79);
    });

    await t.test('关闭配置后沿用默认点击', async () => {
        const result = await clickWithin(entry, { enabled: false, points: [] }, 2000);
        assert.equal(result.mode, 'auto');
        assert.deepEqual((await consume()).map(e => e.id), ['entry']);
    });

    await t.test('被覆盖时超时停止，不强制点击或切换到相邻按钮', async () => {
        await page.locator('button').evaluate(el => {
            el.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:5';
        });
        await assert.rejects(clickWithin(entry, config(left), 500), /Timeout/);
        assert.deepEqual(await consume(), []);
        await page.locator('button').evaluate(el => el.removeAttribute('style'));
    });

    await t.test('多行行内控件让 Playwright 选择可见位置', async () => {
        await entry.evaluate(el => {
            el.style.cssText = 'display:inline;border:none;margin:0;padding:0';
            el.innerHTML = '第一行<br>第二行';
        });
        const result = await clickWithin(entry, config(left), 2000);
        assert.equal(result.mode, 'auto-layout');
        assert.deepEqual((await consume()).map(e => e.id), ['entry']);
    });
});
