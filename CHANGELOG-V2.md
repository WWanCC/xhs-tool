# V2 变更记录

## 版本目标

支持 CDP 连接和 Playwright Persistent 持久化连接，同时保留 V1 普通 Launch 模式。

## 主要变更

1. `BrowserMode` 扩展为 `launch | cdp | persistent`。
2. 默认运行模式改为 `persistent`，用户数据目录为项目根目录下 `data/xhs-profile`。
3. `BrowserManager.start()` 统一管理三种模式。
4. `BrowserSession.browser` 调整为 `Browser | null`，匹配 `BrowserContext.browser()` 的官方类型。
5. CDP 模式不关闭外部默认 BrowserContext；只关闭由 BrowserManager 新建的 Page，然后断开 Playwright CDP 连接。
6. Persistent 模式通过 `launchPersistentContext()` 创建持久化 Context；关闭 Context 会自动关闭对应浏览器。
7. `close()` 分别处理 Page、Context、Browser 的关闭步骤，尽可能继续清理并保留多个清理异常。
8. `main.ts` 使用 `await using`，并使用 `appConfig.baseUrl`。
9. 删除独立实验脚本 `src/persistent-login.ts`，持久化入口统一由 BrowserManager 管理。
10. 新增 `.gitignore`，忽略 `data/`、`logs/`、依赖目录和环境变量文件。
11. 新增 `pnpm typecheck` 命令。

## 安全说明

V1 压缩包中的真实 Chromium 用户数据目录和 `logs/app.log` 未复制到 V2。V2 解压后首次运行需要重新登录，或者由用户在本机自行放回自己的 `data/xhs-profile` 目录。不要将该目录提交或分享。
