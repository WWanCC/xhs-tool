# Playwright Learning V2

基于 V1 升级，使用 TypeScript + Node.js + Playwright Library API。

## V2 支持的浏览器模式

`src/config/appConfig.ts` 中的 `browser.mode` 支持三种模式：

- `persistent`：Playwright 启动持久化 Chromium，复用 `data/xhs-profile` 用户数据目录。**当前默认模式**。
- `cdp`：通过 `http://127.0.0.1:9222` 连接已经运行并开放 CDP 的 Chrome。
- `launch`：Playwright 启动临时 Chromium + 非持久化 BrowserContext，保留 V1 功能。

修改 `mode` 即可切换。切换前请先关闭当前由该用户数据目录启动的浏览器，不能同时启动两个使用同一 `userDataDir` 的 Chromium 实例。

## 安装与运行

```bash
pnpm install
pnpm exec playwright install chromium
pnpm dev
```

首次使用 `persistent` 模式时，浏览器会打开小红书。请人工登录。退出程序后，Chromium 会将浏览器用户数据保存在 `data/xhs-profile`；下次运行会复用同一目录。

## 切换 CDP 模式

1. 在 `src/config/appConfig.ts` 将 `mode` 改为 `"cdp"`。
2. 启动一个独立的 Chrome 实例，并指定远程调试端口和专用用户数据目录。Windows 示例（按本机 Chrome 安装位置调整）：

```powershell
start chrome --remote-debugging-port=9222 --user-data-dir="$env:LOCALAPPDATA\ChromeAutomationProfile"
```

3. 在该 Chrome 实例中打开小红书并登录。
4. 执行 `pnpm dev`。BrowserManager 会连接 `http://127.0.0.1:9222`，优先复用 URL 包含 `xiaohongshu.com` 的标签页。

Chrome 136 起，远程调试开关不能用于默认 Chrome 用户数据目录；请使用独立目录。不要将 CDP 端口暴露到不可信网络，因为连接方可以访问该浏览器会话及其登录状态。

## 资源释放规则

- CDP：不关闭外部 Chrome 的默认 BrowserContext；如果 BrowserManager 自己新建了 Page，则先关闭该 Page，随后调用 `browser.close()` 断开 Playwright 连接。
- Launch：先关闭 BrowserContext，再关闭 Browser。
- Persistent：关闭持久化 BrowserContext；Playwright 文档规定该操作会自动关闭对应浏览器。若 Context 关闭失败且 Browser 仍连接，BrowserManager 会尝试 Browser.close() 兜底。
- `BrowserSession.browser` 的类型为 `Browser | null`，因为 `BrowserContext.browser()` 的公开返回类型允许 `null`。

## 安全与数据

- `data/xhs-profile/` 包含 Cookies、Local Storage 和其他浏览器用户数据，可能包含账号会话凭证。
- `data/`、`logs/`、`.env` 已加入 `.gitignore`。
- V2 压缩包不携带 V1 上传包中的真实浏览器用户数据和日志。解压后首次运行需要重新登录，或者在本机将自己已有的 `data/xhs-profile` 目录放回项目根目录。
- 不要分享用户数据目录，不要提交到 Git。

## 检查

```bash
pnpm typecheck
```
