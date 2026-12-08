# 基于小语言模型的无人系统仿真平台

直接进入三维场景。选择用途和地点，在底部对话框派出编队，核对方案后开始任务。对话框可随时收起，任务记录支持逐台设备回放。Windows 默认全屏，窗口控件在右上角。

## 可以玩的场景

| 用途 | 场景 | 作业与默认编队 |
| --- | --- | --- |
| 农业 | 黑龙江佳木斯建三江 | 3 架无人机沿航带测绘，3 辆无人农机按田垄补播 |
| 山地 | 陕西汉中秦巴山区 | 2 架无人机航摄，3 只机器狗沿坡度合格的林道核查 |
| 风电 | 内蒙古乌兰察布 | 2 架无人机查叶片，2 只机器狗查塔基，2 辆无人车送备件 |
| 运输 | 浙江舟山嵊泗、广东广州南沙港 | 4 架无人机投递离岛邮包，或 3 艘无人艇在泊位之间装箱转运 |
| 测绘巡检 | 山东青岛胶州湾、广东深圳妈湾港 | 空中摄影与水下测深分工，或从不同观察点检查岸边设施 |
| 水域观测 | 上海崇明长江口、海南海口琼州海峡、山东东营黄河口 | 稳位取样、并行断面测流、低扰动缓冲带观测 |
| 漂浮物 | 福建厦门湾 | 2 架无人机报告漂移位置，3 艘无人艇分配并核验目标 |
| 设备演练 | 江苏无锡太湖、广东珠海万山列岛 | 验证保留余量返航、失联保持和航线恢复 |

每种设备最多可派出 6 台。货件经历装载、随载具运输和目的地交付，场景记录保留设备编号。模型随软件发布并在本地运行。对话会保留指令中写明的设备数和任务数量，发送后可以核对编队、交付数量和返航安排。

可直接说「用两架无人机巡田，三辆无人车补播四块田，做完返场」。陆地场景右上角的「优化方案」显示作业带、转弯、坡度或轮转分配对照。点击设备标记可切换到跟随视角。

## Windows 运行

`src-tauri/target/x86_64-pc-windows-msvc/release/uncrewed-systems-lab.exe` 可直接启动。NSIS 安装包位于同目录下的 `bundle/nsis/`。应用使用 Windows WebView2。

## 开发与验收

需要 Node.js 20.19+ 或 22.12+。Windows 打包使用 Rust MSVC、Microsoft C++ Build Tools 和 WebView2。 [Tauri 安装前置条件](https://v2.tauri.app/start/prerequisites/)

```powershell
npm ci
npm run dev
npm test
npm run test:e2e
npm run tauri -- build --target x86_64-pc-windows-msvc --bundles nsis
npm run test:desktop
```

开发入口为 `http://127.0.0.1:1420`。浏览器测试用 Microsoft Edge 加载构建产物，原生测试检查 3D 全屏覆盖、对话框收起、两种运输、归档和回放。原生测试会在测试应用的活动项目中增加记录。

### 开发端微调

十三类用途的模型从 v2 检查点继续在本机 CPU 微调 520 步，扩展了陆地任务、设备组合与指令词表。

```powershell
.\.venv\Scripts\python.exe -m ml.data_engine --output ml/data/v3
.\.venv\Scripts\python.exe -m ml.train --data ml/data/v3 --run ml/runs/mission-encoder-v3 --device cpu --mode finetune --init ml/runs/mission-encoder-v2/last.pt --steps 520 --batch 16 --threads 5 --lr 0.0003 --save-every 130
.\.venv\Scripts\python.exe -m ml.export --data ml/data/v3 --run ml/runs/mission-encoder-v3 --output public/models
```

| 交付项 | 位置 |
| --- | --- |
| 编队、路线与新版模型测试 | [陆地优化对照](experiments/land-validation.json)、[水域场景试验](experiments/game-validation.json)、[模型评估](public/models/manifest.json) |
| 设计依据 | [民用作业资料](docs/research/review.md)、[运行架构](docs/architecture/runtime.md)、[游戏界面规范](docs/design/system.md) |
| 桌面核验 | [Windows 原生验收](experiments/desktop-verification.json)、[构建清单](experiments/windows-release.json) |
| 项目历史 | [首轮报告](experiments/REPORT.md)、[第二版场景试验](experiments/scenario-validation.json)、[开发日志](docs/development-log.md) |
