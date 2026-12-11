# GitHub Desktop 简体中文汉化工具

[![GitHub Desktop 4.0.0](https://img.shields.io/badge/GitHub_Desktop-4.0.0-blue)](https://github.com/kakbga/desktop-tool/releases/tag/desktop-4.0.0-zh-CN)
[![GitHub Actions](https://img.shields.io/github/actions/workflow/status/kakbga/desktop-tool/update-language-pack.yml?branch=main&label=GitHub%20Actions&logo=github)](https://github.com/kakbga/desktop-tool/actions/workflows/update-language-pack.yml)
[![MIT License](https://img.shields.io/badge/License-MIT-green)](LICENSE)
[![Node.js 22+](https://img.shields.io/badge/Node.js-22%2B-339933)](https://nodejs.org/zh-cn/download)

本仓库提供 Windows 版 GitHub Desktop 的简体中文词典和汉化包生成工具以及客户端制作的简体中文汉化补丁。

## 汉化统计

<!-- localization-stats:start -->
| 项目 | 数量 |
| --- | ---: |
| 匹配的不同文案 | 1982 条 |
| 实际文本替换 | 2519 处 |
| 待审核候选 | 211 条 |
| 目标版本 | 4.0.0 |
| 当前状态 | 汉化稳定版 |
<!-- localization-stats:end -->

> 以上数据随版本更新实际匹配与替换数量，不代表已经实现或验证了 100% 汉化覆盖，这些待审核候选大多是错误提示、调试日志、代码片段或带变量的半句话，例如 Unable to resolve repository creation destination、ResizeObserver loop completed...、Executing 、 as it is outside the bounds,还有 GitHub Desktop、Copilot、Git 等产品名和技术名词。它们是生成器筛出来供审核的候选，不代表 137 条都是用户界面上漏翻的完整文案。

统计数据由 GitHub Actions 从对应版本的翻译报告同步；版本未更新时读取当前 Release 中的报告。

## 自动构建

GitHub Actions 每天北京时间 8:00 检查 GitHub Desktop 官方最新稳定版自动更新打包。若当前版本已有对应汉化包 Release，就跳过生成；发现新版本时才下载、生成并发布到 [Releases](https://github.com/kakbga/desktop-tool/releases)。打开最新版本的 Release，下载 `GitHubDesktop-版本号-zh-CN.zip` 后解压即可使用。手动运行工作流时可启用 `force`，强制重建并更新同版本 Release（例如词典有更新时）。Actions 运行记录中的 **Artifacts** 也会保留副本 30 天。

[查看所有 Releases发布版本](https://github.com/kakbga/desktop-tool/releases) & [查看 GitHub Actions 运行记录](https://github.com/kakbga/desktop-tool/actions/workflows/update-language-pack.yml)


## 安装或恢复

1. 正常退出 GitHub Desktop。
2. [下载](https://github.com/kakbga/desktop-tool/releases) 并解压对应版本的汉化包，进入 `app-版本号` 文件夹。
3. 双击 `install.cmd` 安装，然后重新启动 GitHub Desktop。
4. 要恢复英文界面，双击同一文件夹中的 `restore.cmd`。

安装无需管理员权限。安装脚本会校验版本和原始文件，并备份原版。更新同一版本的汉化时，先运行旧包中的 `restore.cmd`，再用新包的 `install.cmd`。不要混用不同版本的包。

## 历史版本

以下列出最新版本和最多 4 个仍提供汉化 ZIP 的历史版本。

<!-- localization-history:start -->
| GitHub Desktop 版本 | 安装说明 | 下载 |
| --- | --- | --- |
| 4.0.0（最新） | [安装或恢复](https://github.com/kakbga/desktop-tool#安装或恢复) | [下载 ZIP](https://github.com/kakbga/desktop-tool/releases/download/desktop-4.0.0-zh-CN/GitHubDesktop-4.0.0-zh-CN.zip) |
| 3.7.2 | [安装或恢复](https://github.com/kakbga/desktop-tool#安装或恢复) | [下载 ZIP](https://github.com/kakbga/desktop-tool/releases/download/desktop-3.7.2-zh-CN/GitHubDesktop-3.7.2-zh-CN.zip) |
| 3.7.1 | [安装或恢复](https://github.com/kakbga/desktop-tool#安装或恢复) | [下载 ZIP](https://github.com/kakbga/desktop-tool/releases/download/desktop-3.7.1-zh-CN/GitHubDesktop-3.7.1-zh-CN.zip) |
<!-- localization-history:end -->

## 本地构建

### 生成汉化包

需要安装 Node.js 22 或更高版本。

| 命令 | 用途 | 额外要求 |
| --- | --- | --- |
| `generate.cmd` | 使用本机已安装的 GitHub Desktop 正式版生成。自动选择版本号最高的安装目录。 | 如果该版本已安装汉化，先运行对应包里的 `restore.cmd` 恢复原版。 |
| `generate-latest.cmd` | 从 GitHub 官方下载最新 Windows x64 稳定版安装包，只解包，不会安装 GitHub Desktop，然后生成汉化包。 | 需要安装 7-Zip。 |

成功后，包和 ZIP 位于 `dist/`：

```text
dist/
├── app-版本号/                         # 解压后的汉化包
└── GitHubDesktop-版本号-zh-CN.zip      # 可分发的 ZIP
```
<!--
## 目录结构

```text
desktop-tool/
├── .github/
│   └── workflows/
│       └── update-language-pack.yml  # 定时检查版本、生成并发布汉化包
├── locales/
│   └── zh-CN.json                    # 简体中文词典
├── scripts/
│   ├── vendor/
│   │   ├── acorn.cjs                 # JavaScript 语法解析器
│   │   └── acorn.LICENSE             # 解析器许可证
│   ├── build-latest.ps1              # 下载后解包并生成最新版本汉化包
│   ├── download-latest.ps1           # 下载官方 Windows x64 稳定版
│   ├── generate.cjs                  # 扫描程序文件、替换文案并生成报告
│   ├── generate.ps1                  # 本地生成流程入口
│   ├── install.cmd                   # 汉化包内安装脚本模板
│   ├── install.ps1                   # 安装汉化并备份原文件
│   ├── javascript.cjs                # JavaScript 文案识别与源码映射
│   ├── package-common.ps1            # 安装和恢复共用逻辑
│   ├── restore.cmd                   # 汉化包内恢复脚本模板
│   └── restore.ps1                   # 恢复原版程序文件
├── dist/                             # 本地生成的汉化包和 ZIP（不会提交）
├── work/                             # 远程下载和解包时创建（不会提交）
├── generate.cmd                      # 使用本机已安装版本生成
├── generate-latest.cmd               # 下载官方最新稳定版并生成
├── install.cmd                       # 安装入口模板
├── restore.cmd                       # 恢复入口模板
├── package.json                      # 项目信息及 Node.js 版本要求
├── LICENSE                           # 项目许可证
└── README.md                         # 项目说明
```
-->

## 审核和补充翻译

生成包中的 `pending-ui-strings.json` 是待审核候选清单。它可能包含日志、内部标识、快捷键和产品名称，并非每项都需要翻译。确认是用户界面文案后，在 [`locales/zh-CN.json`](locales/zh-CN.json) 的 `entries` 数组中添加词条：

```json
{
  "text": "英文原文",
  "translation": "简体中文译文",
  "sources": ["app/src/ui/对应源码文件.tsx"]
}
```

`text` 和 `sources` 必须与候选清单中的原文和源码位置一致。若同一原文在不同位置需要不同译法，可添加可选的 `sourceTranslations`；其中的源码路径也必须列在 `sources` 中：

```json
{
  "text": "Open",
  "translation": "打开",
  "sources": ["app/src/ui/example.tsx", "app/src/ui/other-example.tsx"],
  "sourceTranslations": {
    "app/src/ui/example.tsx": "开启"
  }
}
```

普通词条不需要 `sourceTranslations`。修改词典后重新运行生成命令。

`translation-report.json` 记录了本次命中的词条、替换次数和待审核候选，便于复核生成结果。

当前生成器处理 `main.js` 和 `renderer.js`。独立的崩溃页面脚本 `crash.js` 不在处理范围内，因此崩溃页面仍可能显示英文。

## 来源与许可

本项目基础词库和生成器改编自：[Johnserf-Seed](https://github.com/Johnserf-Seed/GitHub-Desktop-Chinese-Language-Pack)

## 反馈与贡献

遇到漏译或安装问题，请在 Issue 中提供 GitHub Desktop 版本、界面位置、截图或完整报错。欢迎通过 Pull Request 补充 [zh-CN.json](locales/zh-CN.json)。[提交反馈](https://github.com/kakbga/desktop-tool/issues)

本仓库由 [kakbga](https://github.com/kakbga) 维护，汉化工具使用 MIT 许可证。GitHub Desktop 及第三方组件保留各自的许可证。[许可证](LICENSE)
