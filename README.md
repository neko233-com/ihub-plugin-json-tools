# iHub JSON Tools

一个可直接运行的离线 JSON 插件：格式化、压缩、校验与复制都在插件 iframe 中完成，不会把输入发送到网络。

## 可用状态

此目录是一个**自包含的本地开发/导入包**，不是只含 manifest 的占位符：`plugin.json` 与已提交的 `dist/index.html`、`dist/main.js` 都在包根目录下，因此可以通过 iHub 的“插件中心 → 开发者 → 链接本地插件”直接链接此目录。

也可以将本目录原样放进一个 GitHub 仓库后，从 iHub 导入 `github:owner/repository`。导入器只克隆仓库并读取已提交的构建文件；它不需要、也不会运行 `npm install`、`pnpm install`、构建脚本或 Git hook。

官方仓库已发布 [`v1.0.1`](https://github.com/neko233-com/ihub-plugin-json-tools/tree/v1.0.1) 标签。可从 iHub 导入 `neko233-com/ihub-plugin-json-tools@v1.0.1`；主仓 registry lock 记录该标签解析出的 commit 与已提交前端文件的 SHA-256。它没有原生二进制，也没有发布者签名验证；不要把这件事误称为完整供应链签名。

## 包内容

```text
plugin.json       # v1 清单，入口为 dist/index.html
dist/index.html   # 自包含 UI、样式和离线文案
dist/main.js      # 已提交的无依赖浏览器 bundle
src/main.ts       # 对应的 TypeScript 源码，供审阅和后续构建
```

运行时没有 `node_modules`、package manager lockfile、远端 CDN 或安装钩子。`dist/` 是分发物，链接或 GitHub 导入时必须保留。

## 权限与行为

- 只声明 `clipboard.write`，用于“复制结果”。优先使用浏览器 Clipboard API；不可用时才经 iHub 的受控桥接调用主机剪贴板。
- 不声明网络、文件系统、进程、原生 worker 或全局快捷键权限。
- JSON 格式化、压缩和校验全部使用浏览器内置的 `JSON.parse` / `JSON.stringify`，输入不会离开当前 WebView。

## 兼容性

需要 iHub `>=0.1.0`、插件 API `^1.0.0`，适用于 Windows 和 macOS。插件入口使用相对资源路径，因此可由 iHub 的 asset iframe 从任意规范化安装目录加载。
