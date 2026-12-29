# 小小桌面

一个面向 Windows 10/11 的桌面小组件：记录前台程序的使用时长，回看最近 7 天，同时把内存、CPU、GPU、磁盘状态放在桌面一角。

![小小桌面 · 玻璃风格设计预览](docs/glass/screenshots/gallery.png)

> 上图为设计阶段的玻璃风格预览（示例数据）。仓库内还保留了从四套布局探索到三套玻璃风格的完整静态设计稿，见 [docs/](docs/index.html)。

## 立即下载

- **[⬇ 下载 Windows 版（ZIP，约 151 MB）](https://github.com/UP-William/xiaoxiao-desktop/releases/latest/download/xiaoxiao-desktop-v2.0.0-win32-x64.zip)**
- [应用商店式下载页](https://up-william.github.io/xiaoxiao-desktop/download.html)：版本、大小、校验值、安装步骤
- [GitHub Release 页面](https://github.com/UP-William/xiaoxiao-desktop/releases/latest)
## 功能

- **程序使用时长**：按前台活跃程序统计当日使用时长，系统空闲时自动暂停计时；默认保留最近 180 天数据。
- **当日与 7 天记忆**：查看今日程序排行、7 天柱状对比、日均、周总计和单日最高。
- **系统状态栏**：内存占用圆环、CPU、GPU（NVIDIA，读取 `nvidia-smi`，无数据时显示 `--`）和系统盘占用。
- **快速优化内存**：通过 Windows `EmptyWorkingSet` 修剪可访问进程的工作集，并反馈释放量；实际效果取决于当时系统状态。
- **玻璃外观**：清透 / 奶油 / 虹彩三套主题；可调玻璃颜色、玻璃透明度、底色透明度（0% 时底板为纯色）；自定义软件头像；窗口置顶。
- **桌面交互**：0.3 秒流畅展开/收起动画；悬停 0.3 秒自动展开，离开后自动收起；悬停“运行 / 7 天 / 设置”切换界面；窗口除按钮外全区域可拖动。
- **贴边收纳**：拖到屏幕左/右侧边缘松手会吸附为竖向长条（30×280），再拖离边缘即可恢复；普通最小化横条玻璃部分高度 30px（相对 60px 减半）。
- **托盘与开机启动**：常驻系统托盘；打包运行时注册 Windows 登录启动项。

## 数据与隐私

- 不包含云服务或账号系统，运行时不需要联网。
- 使用数据、设置和日志只保存在本机：`%APPDATA%\小小桌面\`（`usage.json`、`settings.json`、`app.log`）。
- 软件头像会被缩放到 128×128 PNG 并随设置保存到本机。
- 这是个人效率工具，使用时长按前台窗口和空闲状态估算，不用于精确考勤或审计。

## 技术栈

| 部分 | 实现 |
| --- | --- |
| 桌面外壳 | Electron 45.7.0（无边框、透明窗口、单实例） |
| 界面 | 原生 HTML / CSS / JavaScript，无前端框架 |
| 使用统计 | `app/src/usage.js`（纯 JavaScript，可单测） |
| 系统监控助手 | C# / .NET Framework 4（`native/SysHelper.cs`，仓库内附已编译的 `SysHelper.exe`） |
| 打包 | `@electron/packager` 20.3.1 |

在 Node.js 24.22.0、npm 11.19.1、Windows 11 x64 环境验证。

## 仓库结构

```text
README.md
app/
  src/                  Electron 主进程、preload、使用统计、渲染界面
  native/               SysHelper.cs 与预编译 SysHelper.exe
  scripts/              package.js、generate-icon.py
  assets/               应用图标
  test/                 Node 内置测试（usage.test.js、helper.test.js）
  package.json          依赖与 scripts
  package-lock.json
docs/                   静态界面设计稿与截图（可用于 GitHub Pages）
  index.html            4 套布局探索
  glass/                3 套玻璃风格 + 完整设置/7 天页
```

## 下载使用

- 在 [Releases](https://github.com/UP-William/xiaoxiao-desktop/releases/latest) 下载 `xiaoxiao-desktop-v2.0.0-win32-x64.zip`。
- 解压后运行 `小小桌面.exe`（免安装，绿色版）。
- 首次运行后建议在 Windows 设置中确认开机启动项，或在开始菜单中右键把“小小桌面”固定到任务栏。
- 数据目录可在“设置 → 软件头像”等界面中按主题调整；卸载时可一并删除 `%APPDATA%\小小桌面\`。

## 从源码运行

在 Windows PowerShell 中：

```powershell
git clone https://github.com/UP-William/xiaoxiao-desktop.git
cd xiaoxiao-desktop/app
npm install
# Electron 45.7.0 的 npm 包没有自动下载二进制的 postinstall；若 dist 不存在，执行：
node node_modules/electron/install.js
npm start
```

如果 Electron 下载慢，可在执行下载前设置镜像（本项目构建时使用过）：

```powershell
$env:ELECTRON_MIRROR = "https://npmmirror.com/mirrors/electron/"
$env:ELECTRON_CUSTOM_DIR = "v45.7.0"
node node_modules/electron/install.js
```

### 测试

```powershell
cd app
npm test
```

`npm test` 会运行 `test/usage.test.js` 与 `test/helper.test.js`。当前基线为 8 项全部通过。

### 构建 Windows 版本

```powershell
cd app
npm run package
```

输出目录为 `app/dist/小小桌面-win32-x64/`。`scripts/package.js` 会把 `native/` 和 `assets/` 作为 `extraResource` 一并放进 resources，确保打包后的程序可以找到 `SysHelper.exe` 和图标。

- 重新生成 `native/SysHelper.exe`：Windows 自带 .NET Framework C# 编译器可把 `native/SysHelper.cs` 编译为可执行文件；仓库已包含编译结果。
- 重新生成图标：`scripts/generate-icon.py`（需要 Python 3、Pillow、NumPy）。

## 设计稿

在线设计稿：[https://up-william.github.io/xiaoxiao-desktop/](https://up-william.github.io/xiaoxiao-desktop/)

`docs/` 是最初布局探索的可直接打开静态站点：4 套布局（经典双栏 / 方形聚光 / 贴边竖栏 / 迷你伸缩）和后续 3 套玻璃风格（清透 / 奶油 / 虹彩）。本地可通过以下方式查看：

```powershell
node docs/_serve.mjs
# 打开终端显示的本地地址
```

也可以直接打开 `docs/index.html`（部分交互和字体加载以本地服务为准）。

## 已知限制

- 仅支持 Windows x64；透明窗口的实际亚克力/模糊效果受 Windows 合成器与显卡影响。
- GPU 占用依赖 NVIDIA 的 `nvidia-smi`；其他显卡显示 `--`。
- “快速优化内存”通过 `EmptyWorkingSet` 修剪工作集，不是权威的内存清理工具。
- 安装包未签名，首次运行时 Windows SmartScreen 可能提示。

## 许可

本仓库目前未附带开源许可证。如需在 MIT、Apache-2.0 等许可下复用，请先由作者在仓库中添加 `LICENSE`。

---

作者：[UP-William](https://github.com/UP-William)
