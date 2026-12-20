# 小红书 V2 · 评论草稿与可配置点击

基于 [dev-V2 · 5e4ac62](https://github.com/WWanCC/xhs-tool/commit/5e4ac6207da9d81b92cefd3467692aebf7cea411)。搜索列表保留在 A 页。B 页按顺序打开详情，激活评论区，填写草稿，回读文字并查询发送按钮状态。**默认成功检查一篇，等待终端确认，不发送评论。**

## 在 Windows 上运行

将完整压缩包解压到空目录，在含 `package.json` 的目录打开 PowerShell。项目使用 Node.js 24 和 pnpm 12.29.0。

```powershell
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm check
pnpm test
```

`pnpm test` 会编译 TypeScript，在本地使用模拟页面或拦截请求，无需登录。运行真实浏览器前先到 `src/config.ts` 检查关键词、目标数和草稿。启动命令为 `pnpm dev`。

1. 若提示登录，在浏览器手动登录后切回终端按回车。
2. B 页打开笔记后会检查页面身份，找到“评论”或“说点什么…”入口。已经聚焦的输入框不会被重复点击。已有草稿会暂停供你检查，确认后结束任务，原文不会被覆盖。
3. 空白编辑器会填入 `comment.draftText`。终端中的 `sendDisabledBefore` 和 `sendDisabledAfter` 表示输入前后的按钮禁用状态。程序只读取状态，不点击发送或取消。
4. **确认时请在终端按回车，别在网页评论框里按回车。** 任务复查帖子和草稿后才会计数。若有下一篇，详情页会复用。离开页面后草稿可能消失，程序不保存草稿副本。

## 随机配置

在 `src/config.ts` 的 `appConfig.random` 里调整。每次执行操作时才取值。

| 字段 | 默认值 | 作用 |
| --- | --- | --- |
| `stayMs` | `{ min: 2000, max: 4000 }` | 详情成功打开后的停留时间，单位为毫秒 |
| `gapMs` | `{ min: 2000, max: 3000 }` | 确实还有下一篇要打开时的额外等待，单位为毫秒 |
| `click.enabled` | `true` | 设为 `false` 可恢复 Playwright 默认点击。两组等待时间继续生效 |
| `click.points` | `(25,50)`、`(50,50)`、`(75,50)` | 同一控件内的三个候选位置。每次点击从中抽取一对百分比，可以重复 |

两组时间都包含上下限。须满足 1 ≤ min ≤ max ≤ 2147483647，且为整数。调试固定等待时令上下限相等。第一篇没有篇间等待。重复 ID 直接跳过。404 或 410 跳过详情停留，但下一篇仍会执行篇间等待。完成目标后不会额外等待。

### 点击落点

每个候选点的两个属性均大于 0 且小于 100。比如 `{ xPct: 25, yPct: 50 }` 表示距离控件内边距框左边 25%、上边 50%。对于内宽 120、内高 40 的控件，会得到 `{ x: 30, y: 20 }`。只保留一项即可固定位置。启用时会在打开浏览器前检查全部候选项。

点击流程只涉及以下三个控件，先按页面状态确定控件，再选位置。

| 日志中的 control | 何时发生 |
| --- | --- |
| `entry` | 先展开“评论”入口 |
| `placeholder` | 点击“说点什么…”占位文字 |
| `editor` | 编辑器已显示、可编辑但尚未获得焦点 |

日志中 `mode: relative` 表示使用配置点，`point` 为抽到的百分比，`position` 为传给 Playwright 的 CSS 像素偏移。`auto` 表示已关闭位置随机化。`auto-layout` 表示控件分行或内宽、内高不足 3 像素，交由 Playwright 在同一控件上选择可见位置。

控件每次点击前重新定位、测量。被遮挡时保留 Playwright 自带的可操作性检查，超时会停止。不会强制穿透遮挡、点击附近的其他控件或在失败后补点。选点不能保证避免平台验证。

### 从旧版本迁移

- 原 `task.minStayMs`、`task.maxStayMs` 分别迁入 `random.stayMs.min`、`random.stayMs.max`。原 `task.minGapMs`、`task.maxGapMs` 同理迁入 `random.gapMs`。
- 删除了教学版固定像素的 `demoButton` 配置。使用新的 `random.click.points` 百分比数组。原来针对固定尺寸的像素值不能直接填进百分比字段。
- 需要保留本地定制时，按字段迁移关键词、草稿和浏览器配置，避免用旧配置文件覆盖新版。压缩包不包含 Git 历史、IDE 配置、登录资料、日志、已安装的依赖或编译结果。

## 任务和安全检查

| 配置 | 默认值 | 含义 |
| --- | --- | --- |
| `task.keyword` | AI漫剧 | 搜索词 |
| `task.targetCount` | 1 | 目标成功数。0 表示不限制成功数，其他停止条件仍然有效 |
| `task.scrollRatio` | 0.5 | A 页滚动容器可视高度的一半，保留固定步长 |
| `task.maxIdleRounds` | 4 | 连续无法推进的轮数上限 |
| `task.maxScrolls` | 300 | 推进轮次上限，含触底检查 |
| `task.loadWaitMs` | 3000 | 每轮等待列表加载的上限，单位为毫秒 |
| `comment.enabled` | true | 关闭后只浏览，不进入草稿流程 |
| `comment.draftText` | 这是一条测试草稿 | 要写入输入框的文字，启用时不能为空 |

- 同一次运行按帖子 ID 去重。列表只保存当轮 ID 和链接的快照，滚动时无须保留卡片 DOM。没有断点续接。
- 识别到登录异常、验证提示、详情请求 403 或 429、帖子不匹配时停止。若页面改变，先人工检查选择器和日志。不要分享包含登录资料、链接参数或草稿的日志。
- 发送按钮要求同时匹配 `.right-btn-area button.btn.submit:visible` 及名称为“发送”的按钮。存在歧义或找不到时不写入。填写前后检查文字和按钮状态，按钮禁用也可以检查草稿。
- `target` 表示达到目标，`end` 表示识别到末尾。`stalled` 和 `scroll-limit` 分别表示无法推进和达到推进上限，均无法证明已遍历完毕。
- 默认浏览器模式为 persistent，目录为 `data/v2-profile`。不要用多个进程同时打开同一资料目录。CDP 模式和浏览器关闭逻辑保持原版行为。

## 代码入口

- `src/utils/random.ts` 提供 `int` 和 `pick`，只生成数值或选择数组项。
- `src/browser/clickWithin.ts` 负责测量已确定的 Locator 并执行一次点击。位置相对控件，不依赖网页的绝对坐标。
- `src/xhs/commentEditor/createCommentEditor.ts` 限定入口和编辑器，保护已有草稿，查询发送状态。
- `src/tasks/createNoteTask.ts` 在正确的步骤取值、记录日志、等待，保留可注入的等待函数。终端确认由 `src/tasks/waitForDraftReview.ts` 负责。
- `tests/random.mjs` 覆盖落点、几何变化和配置边界。`tests/commentDraft.mjs` 验证完整草稿操作并监听意外发送。`tests/offline.mjs` 验证双标签页、去重、等待和中止条件。
