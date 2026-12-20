# 小红书 V2 · 评论草稿与发送按钮检查

搜索结果保留在 A 页，详情页 B 负责激活评论区、填写草稿、回读文字和检查发送按钮。默认处理 1 篇成功的笔记，等待你在终端确认。程序没有发送操作。

这是针对 dev-V2 合并提交 897b54d 的完整恢复包。对照第一父提交 acea246 补回缺失的 16 个文件，合入上次的评论草稿模块、终端检查和离线测试，保留远程配置中的中文注释。保留本地的 2～4 秒详情停留和 3 秒列表加载等待，沿用草稿版的单篇检查。

## 恢复到 Git 仓库

如需修复远程分支，推荐先在新目录克隆 dev-V2，避免覆盖原有本地修改。仅在 HEAD 仍是 897b54d 时将压缩包直接解压至该目录。保留克隆生成的 .git，不需要从其他目录搬运它。只想运行时可直接解压到空目录。

完成下方检查后，运行以下命令核对暂存区。

```powershell
git add -- .gitignore README.md data/.gitkeep logs/.gitkeep package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json src tests
git diff --cached --stat
git diff --cached --check
```

以干净的 897b54d 为起点，预期新增 19 个文件、修改 3 个文件，没有删除项。确认没有浏览器资料、日志、依赖目录或无关文件再提交。若远程已有后续提交，先对照差异，不要强推。

## Windows PowerShell

使用 Node.js 24 和 pnpm。项目指定 pnpm 12.29.0。在含 package.json 的目录执行以下命令。测试会拦截请求并使用模拟页面。

```powershell
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm check
pnpm test
```

## 首次检查

打开 `src/config.ts` 查看初始配置。修改示例文字时请避开敏感信息。

| 配置 | 默认值 | 作用 |
| --- | --- | --- |
| `task.keyword` | AI漫剧 | 搜索的关键词 |
| `task.targetCount` | 1 | 默认只完成一篇。404、410 不计入成功数 |
| `comment.enabled` | true | 改为 false 可恢复仅浏览模式 |
| `comment.draftText` | 这是一条测试草稿 | 写入当前评论输入框的文字，空白内容会停止任务 |

1. 运行 `pnpm dev`。若提示登录，在浏览器完成登录后切回终端按回车。
2. B 页打开笔记并核对身份，按当前页面激活“评论”或“说点什么...”入口。如果编辑器已展开，则检查焦点。已有内容时会暂停供你查看和复制，确认后结束，不覆盖原文。
3. 程序定位发送按钮、检查空白编辑器、填入文字并回读。在终端查看 `sendDisabledBefore` 和 `sendDisabledAfter`。true 表示禁用，false 表示可用。两次读取都不点击按钮。
4. **请切回终端按回车确认，勿在网页评论框按回车。** 程序重新检查帖子和文字，确认一致后计入完成。调高目标数后，每篇仍会暂停。默认只处理一篇，确认后关闭 B 页。

回读成功只说明文本在当前输入框内。离开详情、关闭浏览器或页面重绘后，未提交的文字可能消失。程序不保存草稿文件，也不实现断点续接。

默认使用持久化浏览器和 `data/v2-profile`。不要同时启动多个进程使用同一资料目录。任务退出时关闭本次创建的详情页。persistent 模式同时关闭本次浏览器，CDP 模式沿用原有连接方式。

## 发送按钮如何识别

定位器要求同一个元素既匹配 `.right-btn-area button.btn.submit:visible`，又是名称恰好为“发送”的按钮。它不依赖会变化的 `data-v-*`、`gray` 和 `disabled`，也不选择“取消”。输入前找不到唯一匹配时停止，不会通过坐标或强制点击继续。

输入后最多额外等待约一秒让页面更新禁用状态。按钮仍被禁用时记录当前状态，完成与否取决于草稿回读、帖子身份和人工检查。程序不会修改按钮属性，也不会向评论框发送按键。搜索页使用的 Enter 只作用于 A 页搜索框。

真实页面的入口和编辑器可能变化。若提示定位超时，先对照 `src/xhs/commentEditor/createCommentEditor.ts` 检查 B 页的 `.not-active.inner-when-not-active`、`#content-textarea` 和按钮容器。登录、验证或错帖时停止任务。

## 两次打开之间的等待

在 `src/config.ts` 的 `task` 中设置以下参数，单位为毫秒，区间两端都可能取到。

| 参数 | 默认值 | 何时等待 |
| --- | --- | --- |
| `minStayMs` / `maxStayMs` | 2000～4000 | 详情打开成功后停留，随后再次核对笔记，日志字段为 `stayTime` |
| `minGapMs` / `maxGapMs` | 2000～3000 | 找到下一篇未尝试的笔记，准备打开前额外等待，日志字段为 `gapMs` |

例如第一篇打开成功后抽到 2300 毫秒，第二篇打开前抽到 2400 毫秒，两次主动等待合计 4700 毫秒。
B 页在第二次导航之前仍显示第一篇。实际经过时间还包括页面加载、校验、人工检查和可能的列表滚动。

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
- 仅在本次运行中去重。只填草稿，不发送、不点赞。

## 阅读顺序

1. src/main.ts 先搜索，再在同一 BrowserContext 创建第二个 Page。
2. src/xhs/noteList/createNoteList.ts 从列表读取 noteId 和完整 href，滚动时寻找最近可滚动父容器。
3. src/tasks/createNoteTask.ts 用 for...of 串行遍历本轮快照，按 ID 去重。没有独立待处理队列。
4. src/xhs/notePage/createNotePage.ts 复用详情页 goto，检查 HTTP 状态、地址、可见详情容器及可用的 note-id。
5. src/xhs/commentEditor/createCommentEditor.ts 激活、填写、回读和查询按钮。src/tasks/waitForDraftReview.ts 等待终端输入。
6. src/xhs/guard.ts 识别部分异常地址和提示。真实页面的路径、选择器和末尾文案尚需实测。
   如果独立链接不显示详情，先检查实际地址路径和详情容器。分享日志时请隐藏链接参数及账号信息。

## 离线回归

安装后运行 pnpm test。测试会编译到 dist 并在 Chromium 中拦截请求构造模拟列表。
测试包含等待顺序与参数、目标数量、重叠与卸载、同页复用、末尾和停滞、失效链接及错帖。
tests/commentDraft.mjs 使用提供的按钮 HTML 模拟禁用、启用、重绘、缺失和重复匹配，检查评论区的按键、按钮点击和表单提交事件。还覆盖原有草稿保护、两篇串行复用和失焦等情况。
模拟异常、已有内容或验证提示的用例会输出 Detail interrupted，以最后测试结果为准。
模拟结果无法保证真实搜索结果完整，尤其是从未渲染出来的卡片。
