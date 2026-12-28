# 发布到 Coopanion 扩展市场

扩展发布在 npm，Coopanion 市场通过 `cortico-world` keyword 发现它。官方索引提供额外的标签、讨论和认证信息；普通市场发现不等于官方认证。

官方依据：
- https://github.com/Pal-AI-Lab/Cortico/blob/main/docs/extensions.md
- https://github.com/Pal-AI-Lab/cortico-extensions/blob/main/README.md

## 当前状态

- 本分支版本：`1.27.1`，MIT，Windows 10/11 与 macOS 13+，World API 6。
- 发布包名：`better-cortico-world-netease-companion`（历史发布 1.0.0、1.0.1、1.2.0、1.3.0、1.4.0、1.4.1、1.5.0、1.6.0、1.7.0、1.8.0、1.9.0、1.9.1、1.10.0、1.11.0、1.12.0、1.13.0、1.14.0、1.15.0、1.15.1、1.15.2、1.15.3、1.16.0、1.16.1、1.17.0、1.17.1、1.18.0、1.18.1、1.18.2、1.19.0、1.20.0、1.21.0、1.21.1、1.21.2、1.22.0、1.22.1、1.23.0、1.24.0、1.25.0、1.26.0、1.26.1、1.27.0；1.1.0 未单独发布，内容包含在 1.2.0 中；当前版本 1.27.1，发布状态以 npm registry 为准）。
- 1.27.0 起 npm 安装会带入本机听音依赖 `@huggingface/transformers` 与 `sherpa-onnx-node`（约 460MB），模型权重不随包分发，由用户在设置页手动下载。
- 市场显示名：`听搭子`；原名 `cortico-world-netease-companion@0.3.2` 由原作者 `oceanxuhaiao` 持有，不能覆盖。
- npm 账号已登录；发布时需要账号所有者提供 2FA 动态码（`--otp=`）。

## 详情页展示从哪里来

市场详情页不是 GitHub 页面，而是从 npm 包文档和官方索引组合出来：

- `repository` → 「源代码仓库」
- `homepage` → 「项目主页」
- `bugs` → 「问题反馈」
- `displayName` → 扩展名；`description` → 简介
- `author`、`license`、`version` → 信息区
- `cortico.tags` → 标签，需与官方 index.json 词表对应
- 「新品」、评分、评论、认证 → 官方索引与扩展市场登录状态

因此把 `repository`、`homepage`、`bugs` 写成真实地址，发布后详情页就会出现 GitHub 仓库入口。

## 发布步骤

1. `npm login --auth-type=web`，然后 `npm whoami` 核对账号。
2. 确认包名可用：`npm view <包名> version` 应返回 404；若使用 scoped 名称，发布时带 `--access public`。
3. 更新 `CHANGELOG.md` 与版本号，执行 `npm ci`、`npm run verify`、`npm publish --dry-run --access public`。
4. `npm publish --access public`。
5. 在 Coopanion 扩展页刷新并搜索包名，验证安装、启用、更新和回退入口。
6. 如需立即同步官方索引，在 https://github.com/Pal-AI-Lab/cortico-extensions/issues/new 创建标题为 `[sync] <包名>` 的 issue；这是索引同步，不是认证申请。

## 自动发布

- 在 GitHub 仓库 Settings → Secrets and variables → Actions 添加 `NPM_TOKEN`：npm Automation token，需有该包的 publish 权限。没有这个 secret 时 `release.yml` 会在发布步骤失败。
- 推送 `v*` 标签（内容需与 `package.json` 版本一致）后，`release.yml` 会依次运行类型检查、测试、`describe`、`check`，再执行 `npm publish --provenance --access public`，最后用 `GITHUB_TOKEN` 创建 GitHub Release。
- 手动 `npm publish` 之后立刻打 tag 时，registry 传播有延迟：发布步骤会先重试 4 次（每次间隔 20 秒）确认该版本是否已存在，确认已发布就跳过 `npm publish`，不会因为查不到而误判成未发布。
- `ci.yml` 在 main 推送和 PR 时运行同样的检查，并校验 `describe.json` 没有未提交的生成差异。
- 本地仍可手动发布；自动流程只是为了减少漏跑测试或版本不一致。

## 以后更新

运行验证并更新 CHANGELOG，升版本后重新 `npm publish`。npm 同一版本不能覆盖。

宿主只检查 npm `latest` 并在扩展页显示更新按钮；安装后状态变为 `pending-restart`，需要重启 Coopanion 进程才会加载新代码，不存在后台自动升级。本机目录（`link:`）安装不参与更新检查。
