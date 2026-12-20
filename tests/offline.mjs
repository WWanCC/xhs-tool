import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createNoteList } from '../dist/xhs/noteList/createNoteList.js';
import { createNotePage } from '../dist/xhs/notePage/createNotePage.js';
import { createNoteTask } from '../dist/tasks/createNoteTask.js';
import { appConfig } from '../dist/config.js';

test('间隔覆盖跨轮和失效链接，重复 ID、首篇和任务结束不多等', async t => {
    const original = { ...appConfig.task };
    t.after(() => Object.assign(appConfig.task, original));
    const originalRandom = { ...appConfig.random };
    t.after(() => Object.assign(appConfig.random, originalRandom));
    appConfig.task.targetCount = 2;
    appConfig.random.stayMs = { min: 15, max: 15 };
    appConfig.random.gapMs = { min: 30, max: 30 };
    const events = [];
    const rounds = [['a', 'a', 'b'], ['b', 'c', 'd']];
    let round = 0;
    const list = {
        async ready() {},
        async getNotes() { return rounds[round].map(noteId => ({noteId})); },
        async checkList() {},
        async advance() { round++; return 'new'; },
    };
    const detail = {
        async checkAccess() {},
        async open({noteId}) { events.push(noteId); return noteId !== 'b'; },
        async verify() {},
    };
    const task = createNoteTask(list, detail, async ms => { events.push(ms); });
    assert.deepEqual(await task.run(), {
        reason: 'target', attemptedCount: 3, processedCount: 2, skippedCount: 1, scrolls: 1,
    });
    assert.deepEqual(events, ['a', 15, 30, 'b', 30, 'c', 15]);
});

test('等待或落点配置错误时，在启动列表之前停止', async t => {
    const original = { ...appConfig.random };
    t.after(() => Object.assign(appConfig.random, original));
    const task = createNoteTask({ async ready() { assert.fail('不应启动列表'); } }, {});
    for (const bad of [
        { gapMs: { min: -1, max: 2 } }, { gapMs: { min: 1, max: 2_147_483_648 } },
        { gapMs: { min: 4, max: 3 } }, { stayMs: { min: 1.5, max: 3 } },
        { click: { enabled: true, points: [{ xPct: 120, yPct: 50 }] } }
    ]) {
        Object.assign(appConfig.random, original, bad);
        await assert.rejects(task.run(), RangeError);
    }
});

test('本地双标签页测试，无真实站点请求', async t => {
    const originalTask = { ...appConfig.task };
    t.after(() => Object.assign(appConfig.task, originalTask));
    const browser = await chromium.launch(process.env.TEST_CHROMIUM ?
        { executablePath: process.env.TEST_CHROMIUM, args: ['--disable-gpu'] } : {});
    t.after(() => browser.close());
    const context = await browser.newContext();
    const list = await context.newPage();
    const detail = await context.newPage();
    const original = appConfig.xhs.baseUrl + '/search_result_ai?keyword=test';
    const ids = Array.from({length: 12}, (_,i) => (i+1).toString(16).padStart(24,'0'));
    const received = [];
    let mode = 'normal';
    await context.route('**/*', async route => {
        const url = new URL(route.request().url());
        const id = url.pathname.split('/').pop();
        if (!ids.includes(id)) return route.abort();
        received.push(id);
        if (mode === 'blocked') return route.fulfill({status:429,body:'blocked'});
        if (mode === 'forbidden') return route.fulfill({status:403,body:'forbidden'});
        if (mode === 'gone') return route.fulfill({status:410,body:'gone'});
        if (mode === 'missing') return route.fulfill({status:404,body:'missing'});
        const actual = mode === 'wrong' ? ids[1] : id;
        return route.fulfill({contentType:'text/html', body: url.searchParams.get('key') === 'demo'
            ? '<div id="noteContainer" note-id="'+actual+'">detail</div>' : 'bad'});
    });
    await list.route(original, r => r.fulfill({contentType:'text/html',body:
        '<div id="box" style="height:300px;overflow:auto"><div style="height:1200px"><div id="cards"></div></div></div>'}));
    await list.goto(original);
    await list.evaluate(ids => {
        const box = document.querySelector('#box');
        const cards = document.querySelector('#cards');
        function draw() {
            const start = Math.floor(box.scrollTop/100);
            const items = ids.slice(start,start+3);
            cards.style.transform='translateY('+box.scrollTop+'px)';
            cards.innerHTML = [...items,items[0]].map(id =>
                '<section class="note-item"><a class="cover" href="/search_result/'+id+'?key=demo">card</a></section>'
            ).join('') + (start===9 ? '<span>没有更多了</span>' : '');
        }
        box.onscroll=draw;
        draw();
    },ids);
    const notes = createNoteList(list);
    const page = createNotePage(detail);
    const task = createNoteTask(notes,page);
    const originalRandom = { ...appConfig.random };
    t.after(() => Object.assign(appConfig.random, originalRandom));
    appConfig.random.stayMs = { min: 1, max: 2 };
    appConfig.random.gapMs = { min: 5, max: 8 };
    Object.assign(appConfig.task, { targetCount: 2, loadWaitMs: 260, maxIdleRounds: 2 });
    assert.equal((await task.run()).reason, 'target');
    assert.deepEqual(received,ids.slice(0,2));
    received.length=0;
    appConfig.task.targetCount=0;
    const result=await task.run();
    assert.equal(result.reason,'end');
    assert.equal(result.processedCount,12);
    assert.deepEqual(received,ids);
    assert.equal(list.url(),original);
    assert.equal(context.pages().length,2);
    await list.locator('span').evaluate(el=>el.remove());
    assert.equal((await task.run()).reason,'stalled');
    const note={noteId:ids[0],href:appConfig.xhs.baseUrl+'/search_result/'+ids[0]+'?key=demo'};
    mode='missing';
    assert.equal(await page.open(note),false);
    mode='gone';
    assert.equal(await page.open(note),false);
    mode='wrong';
    await assert.rejects(page.open(note),/ID 不匹配/);
    for (const [failure, match] of [['blocked', /429/], ['forbidden', /403/]]) {
        received.length=0;
        mode=failure;
        await assert.rejects(task.run(),match);
        assert.equal(received.length,1);
    }
    mode='normal';
    for (const tab of [detail,list]) {
        received.length=0;
        const delays=[];
        const guardedTask=createNoteTask(notes,page,async ms => {
            delays.push(ms);
            if (delays.length === 2) {
                await tab.evaluate(() => {
                    const warning=document.createElement('div');
                    warning.textContent='请完成验证';
                    document.body.append(warning);
                });
            }
        });
        await assert.rejects(guardedTask.run(), /已停止任务/);
        assert.equal(received.length,1);
        assert.equal(delays.length,2);
        assert.ok(delays[0]>=1 && delays[0]<=2 && delays[1]>=5 && delays[1]<=8);
        await tab.getByText('请完成验证').evaluate(el=>el.remove());
    }
});
