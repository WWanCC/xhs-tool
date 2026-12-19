import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createNoteList } from '../dist/xhs/noteList/createNoteList.js';
import { createNotePage } from '../dist/xhs/notePage/createNotePage.js';
import { createNoteTask } from '../dist/tasks/createNoteTask.js';
import { appConfig } from '../dist/config.js';

test('本地双标签页测试，无真实站点请求', async t => {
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
    Object.assign(appConfig.task,{minStayMs:1,maxStayMs:2,targetCount:2,loadWaitMs:260,maxIdleRounds:2});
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
    mode='wrong';
    await assert.rejects(page.open(note),/ID 不匹配/);
    mode='blocked';
    await assert.rejects(task.run(),/429/);
});
