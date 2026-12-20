<p align="center">
  <img src="assets/icon.png" width="112" alt="ArkTools Logo" />
</p>

<h1 align="center">ArkTools</h1>

<p align="center">
  面向 <b>PVZ Online</b> 本地离线学习研究服务端的桌面控制台工具。<br/>
  A local desktop console &amp; management utility for <i>PVZ Online</i> offline learning environments.
</p>

<p align="center">
  <img alt="Platform" src="https://img.shields.io/badge/Platform-Windows%2010%2F11-1E56A0" />
  <img alt="Python" src="https://img.shields.io/badge/Python-3.12-E84E24" />
  <img alt="License" src="https://img.shields.io/badge/License-GPL--3.0-1B7F5C" />
</p>

---

> **声明 / Notice**
>
> - 本项目定位为 **PVZ Online 本地离线学习研究工具**，仅用于个人本地环境调试与技术交流。
> - 本项目**不包含**任何游戏客户端本体、美术资源文件、服务端源码或个人存档数据；所有路径与账号均需在首次运行时由用户自行配置。
> - 严禁将本工具用于商业倒卖、外挂作弊或干扰官方服务器。

---

## 功能说明

基于 `pywebview`（Edge WebView2）+ `FastAPI` 构建，提供以下功能模块：

| 模块 | 功能说明 |
| :--- | :--- |
| **服务端与客户端启停** | 一键启动服务端并等待端口就绪后拉起客户端；后台静默运行，支持服务端 / 客户端 / 双栏实时日志查看、账号概览与常用资源快捷操作 |
| **货币与物品发放** | 支持各类货币、凭证与抽卡券的增量/覆盖修改；常用养成材料检索与批量发放；角色信物按星级分档（6★ / 5★ / 4★ / 1~3★）；待发清单支持逐项修改数量 |
| **角色管理** | 按星级 / 职业 / 持有状态筛选；支持编辑角色等级、进阶阶段、潜能、技能等级、专精、模组等级与好感度，以及一键添加或拉满 |
| **时装管理** | 支持按全部 / 已持有 / 未持有、星级与系列筛选，提供单件解锁与一键全量解锁 |
| **抽卡记录** | 读取本地 `gacha_history.jsonl`，展示总抽数、高星出率与当前保底计数，支持按卡池与星级筛选 |
| **卡池与活动切换** | 支持按版本打包切换本地时间与活动阶段；支持检索历届卡池与活动，以及免重启热更新自定义 UP 角色与概率 |
| **存档备份与还原** | 支持按账号手动创建带备注的存档快照并安全还原（服务端运行时禁止还原，还原前自动再备一份）；执行 GM 操作与停止服务端前自动备份 |
| **安全确认与配置** | 常规 GM 操作需二次确认，高危操作（全解锁时装、覆盖全量货币、还原存档）需三步确认；首次运行自动弹出路径配置窗口 |

## 上游项目与配套服务端

本工具需要配合本地服务端与客户端启动器使用：

- **主要配套服务端（魔改 Fork，推荐）**：[`SonSp/OpenBachelorS`](https://github.com/SonSp/OpenBachelorS)（`dev` 分支）
  - 本项目主要基于该魔改分支开发与适配。相比上游原版，该分支内置了仅限本机回环（`127.0.0.1`）访问的 `/admin/*` 管理接口，完整支持角色编辑、物资发放、抽卡记录、版本时间切换与卡池 UP 热更新。
- **上游原项目**：
  - 服务端上游：[`pfyy/OpenBachelorS`](https://github.com/pfyy/OpenBachelorS)（若使用原版上游，本工具仅支持进程启停、日志查看与本地存档备份，不含 `/admin/*` 管理功能）。
  - 客户端启动器：[`pfyy/OpenBachelorC`](https://github.com/pfyy/OpenBachelorC)（用于通过本工具一键拉起本地客户端）。

## 前置依赖

1. **Windows 10 / 11（64 位）** 与 **Python 3.12**（`py -3.12`）。
2. **Edge WebView2 Runtime**（Windows 11 默认内置）。
3. **配套本地服务端**：推荐使用上方 [`SonSp/OpenBachelorS`](https://github.com/SonSp/OpenBachelorS)（`dev` 分支），详见其仓库 `README.md` 中的已知未完善项说明。
4. **可选本地图片目录**：工具本身不包含任何图片资源，没有图片也可正常使用全部功能。如果你本地已有按 `avatar/`、`portrait/`、`item/` 组织的 PNG 图片文件夹，可在「⚙ 设置 → 可选美术资源目录」中填入该路径，界面会自动加载对应图标与立绘，无需额外数据库。

## 快速开始

### 方式一：下载预编译版本

前往本仓库的 [Releases 页面](https://github.com/SonSp/ArkTools/releases) 下载 `ArkTools-windows-x64.zip` 并解压（或直接下载 `ArkTools.exe`），双击启动后按首次配置窗口提示填入本地路径即可。

### 方式二：源码运行

1. 克隆本仓库：
   ```bash
   git clone https://github.com/SonSp/ArkTools.git
   cd ArkTools
   ```
2. 双击 **`setup.cmd`** 创建 `.venv` 并安装依赖。
3. 双击 **`start.cmd`** 启动桌面窗口。
4. 首次打开会弹出路径配置窗口，填入本地服务端目录与客户端目录（可选填入本地图片目录）并保存。
   - 配置保存在本地 `settings.json`（已被 `.gitignore` 忽略，不会随 Git 提交）。
   - 也可以参考 [settings.example.json](settings.example.json) 手动编写配置。

### 方式三：自行打包单文件 `.exe`

先运行一次 `setup.cmd`，然后双击 **`build_exe.cmd`**，产物将输出至 `dist\ArkTools.exe`。

## 目录结构

```text
ArkTools/
├─ app.py                  # 本地 FastAPI 控制器 + pywebview 窗口入口
├─ process_mgr.py          # 服务端/客户端进程管理、双栏日志与自动备份
├─ settings.example.json   # 脱敏配置模板
├─ requirements.txt        # Python 依赖
├─ setup.cmd               # 一键创建虚拟环境并安装依赖
├─ start.cmd               # 启动 ArkTools 桌面窗口
├─ build_exe.cmd           # PyInstaller 单文件打包脚本
├─ tools/gen_icon.py       # 多分辨率图标生成脚本
├─ assets/                 # icon.png / icon.ico
├─ static/                 # HTML / CSS / JS 前端与 favicon.svg
└─ LICENSE                 # GNU GPL-3.0
```

## 快捷键

- `Alt + 1` ~ `Alt + 7`：快速切换各功能面板。

## 开源协议

本项目基于 **[GNU General Public License v3.0 (GPL-3.0)](LICENSE)** 开源。任何基于本项目的修改或衍生分发也必须以 GPL-3.0 协议开源并保留原始版权声明。
