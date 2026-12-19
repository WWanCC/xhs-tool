# 小红书 V2 · 双标签页试验版

基于 WWanCC/xhs-tool 的 dev-V2，提交 7cd060926effd3553c885bcb76434f87cb94a051。
使用 Node.js 24、pnpm 12.29.0 和 TypeScript。解压后进入含 package.json 的目录。

## Windows PowerShell

```powershell
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm check
pnpm dev
```

首次默认以可见的持久化浏览器打开。若提示登录，请在浏览器登录后回终端按 Enter。
新目录使用自己的 data/v2-profile，包中不含账号数据。不要同时启动多个进程使用同一资料目录。
搜索默认关键词 AI漫剧。首次仅验证成功打开 2 篇，观察 B 页是否显示正确详情、A 页是否仍在搜索结果。
任务退出后会关闭本次创建的详情页，persistent 模式还会关闭本次浏览器。CDP 模式沿用原项目的连接方式。

## 参数与结果

修改 src/config.ts 中的 task。targetCount 是成功数，设为 0 时持续到明确末尾、停滞、推进上限或异常。
初始 2 篇通常不会触发滚动。验证详情页后可改成 30 测试滚动。每篇停留 1000～2000 毫秒。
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
预期的 HTTP 429 用例会打印一次 Detail interrupted，以最后测试结果为准。
测试包含目标数量、重叠与卸载、同页复用、末尾和停滞、404、错帖及 429。
模拟结果无法保证真实搜索结果完整，尤其是从未渲染出来的卡片。

建议提交信息：refactor(noteTask): 使用独立详情页串行访问笔记并按 ID 去重和滚动加载
