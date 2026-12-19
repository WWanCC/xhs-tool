# 小红书 V2 · 双标签页试验版

使用 Node.js 24、pnpm 12.29.0 和 TypeScript。在含 package.json 的项目根目录执行命令。

## Windows PowerShell

```powershell
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm check
pnpm test
```

实跑前先检查 `src/config.ts`。当前默认 `targetCount: 0`，不会按成功篇数停止。
初次测试可改为 `targetCount: 2`，再运行 `pnpm dev`，观察 B 页是否显示正确详情、A 页是否仍在搜索结果。
首次默认以可见的持久化浏览器打开。若提示登录，请在浏览器登录后回终端按 Enter。
新目录使用自己的 data/v2-profile。不要同时启动多个进程使用同一资料目录。
搜索默认关键词为 AI漫剧。
任务退出后会关闭本次创建的详情页，persistent 模式还会关闭本次浏览器。CDP 模式沿用原项目的连接方式。

## 两次打开之间的等待

在 `src/config.ts` 的 `task` 中设置以下参数，单位为毫秒，区间两端都可能取到。

| 参数 | 默认值 | 何时等待 |
| --- | --- | --- |
| `minStayMs` / `maxStayMs` | 1000～2000 | 详情打开成功后停留，随后再次核对笔记，日志字段为 `stayTime` |
| `minGapMs` / `maxGapMs` | 2000～3000 | 找到下一篇未尝试的笔记，准备打开前额外等待，日志字段为 `gapMs` |

例如第一篇打开成功后抽到 1300 毫秒，第二篇打开前抽到 2400 毫秒，两次主动等待合计 3700 毫秒。
B 页在第二次导航之前仍显示第一篇。实际经过时间还包括页面加载、校验和可能的列表滚动。

- 第一篇没有篇间等待。重复 ID 直接跳过，达到目标后也没有额外的篇间等待。
- 404 或 410 会跳过详情停留。只要还有下一篇，仍会执行篇间等待，包括滚动后的第一篇。
- 等待结束后复查 B 页和 A 页，识别到登录或验证提示就停止。详情导航返回 403 或 429 时停止，不自动重试。
- 中断日志里的 `nextNoteId` 表示尚未打开的下一篇，`noteId` 表示已经尝试打开的笔记。
- 每组参数必须是 1～2147483647 的整数，最小值不能超过最大值。两个值相等可固定等待时间。

额外等待会降低连续打开详情的频率。它无法保证平台不会要求验证。

## 参数与结果

修改 src/config.ts 中的 task。targetCount 是成功数，设为 0 时持续到明确末尾、停滞、推进上限或异常。
scrollRatio 为滚动容器高度的比例，默认 0.5。loadWaitMs 控制触底时每轮的等待时间。
maxIdleRounds 默认 4，maxScrolls 默认 300，统计推进轮次（含触底检查），并非真实滚动事件数。

- target 达到指定成功数。end 触底且识别到页面末尾文案。
- stalled 无法继续推进。scroll-limit 达到推进上限。这两种状态均不代表遍历完成。
- 404/410 跳过。登录异常、验证、限流、详情不符或导航错误会停止。先人工检查页面情况。
- 只有本次运行去重，不跨运行保存进度。没有评论、点赞或发送操作。

## 阅读顺序

1. src/main.ts 先搜索，再在同一 BrowserContext 创建第二个 Page。
2. src/xhs/noteList/createNoteList.ts 从列表读取 noteId 和完整 href，滚动时寻找最近可滚动父容器。
3. src/tasks/createNoteTask.ts 用 for...of 串行遍历本轮快照，按 ID 去重。没有独立待处理队列。
4. src/xhs/notePage/createNotePage.ts 复用详情页 goto，检查 HTTP 状态、地址、可见详情容器及可用的 note-id。
5. src/xhs/guard.ts 识别部分异常地址和提示。真实页面的路径、选择器和末尾文案尚需实测。
   如果独立链接不显示详情，先检查实际地址路径和详情容器。分享日志时请隐藏链接参数及账号信息。

## 离线回归

安装后运行 pnpm test。测试会编译到 dist 并在 Chromium 中拦截请求构造模拟列表。
测试包含等待顺序与参数、目标数量、重叠与卸载、同页复用、末尾和停滞、失效链接及错帖。
模拟 403、429 以及两个标签页出现验证提示的用例会输出 Detail interrupted，以最后测试结果为准。
模拟结果无法保证真实搜索结果完整，尤其是从未渲染出来的卡片。
