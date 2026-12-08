# 基于小语言模型的无人系统仿真平台

打开软件即可在全屏作业大厅预览三维场景。用底部任务轨道切换场景，或在作业地图上选择地点查看现场。点击「进入场景」后，使用底部可收起的对话框派出编队。任务记录支持逐台设备回放。Windows 默认全屏，窗口控件在右上角。

## 软件截图

### 全屏作业大厅

![作业大厅显示海湾测绘的三维场景、任务列表和作业地图](docs/figures/fig_lobby_survey.png)

### 空中与水面运输

| 岛间邮航 | 港内箱货转运 |
| --- | --- |
| ![岛间邮航场景中的无人机编队和任务对话框](docs/figures/fig_airmail.png) | ![港内箱货转运场景中的无人艇编队、码头和集装箱吊机](docs/figures/fig_freight.png) |

### 花带果园的生态观测

![花带果园的三维作业场景和访花、坐果等生态指标](docs/figures/fig_orchard.png)

## 可以玩的场景

| 用途 | 场景 | 作业与默认编队 |
| --- | --- | --- |
| 农业 | 平原农田 | 无人农机补播，植保无人机按平行作业带低空喷洒 |
| 生态共生 | 花带果园、混播轮牧、林地更新、稻鱼共作、桑蚕鱼循环 | 编队完成作业，继续观察生境变化并评估生态目标 |
| 牧业 | 丘陵牧场 | 无人机吊运饲料，无人车运送料包，机器狗在坡地补给饮水槽 |
| 林业 | 山地林场 | 无人机吊运工具，机器狗沿坡度合格的崎岖林道检查 |
| 风电 | 草原风场 | 无人机和无人车运备件，机器狗检查碎石机位 |
| 运输 | 岛间邮航、港内箱货转运 | 无人机投递岛间邮包，无人艇在泊位之间转运货箱 |
| 测绘巡检 | 海湾测绘、港池巡检 | 空中摄影、水下测深和岸边设施检查 |
| 水域观测 | 河口采样、海峡测流、潮滩生态观测 | 稳位取样、断面测流和低扰动观测 |
| 漂浮物 | 漂浮物追踪 | 无人机报告漂移位置，无人艇分配并核验目标 |
| 设备演练 | 湖面续航、通信恢复演练 | 余量返航、失联保持和航线恢复 |

每种设备最多可派出 6 台。货件经历装载、随载具运输和目的地交付，场景记录保留设备编号。模型随软件发布并在本地运行。对话会保留指令中写明的设备数和任务数量，发送后可以核对编队、交付数量和返航安排。

可直接说「让两架无人机喷洒农药，三辆无人车补播四块田，做完返场」。陆地场景右上角的「优化方案」显示作业带、转弯、坡度和轮派对照。选中设备后使用「跟随」查看喷洒、吊运或落脚。

## 生态共生

在主页的「生态共生」选择五种场景。左侧显示观察日和生态指标，右上的「优化方案」用同一环境和种子推演保育与连续作业。执行后的生态变化和交付时刻都能回放。

| 场景 | 作业 | 观察结果 |
| --- | --- | --- |
| 花带果园 | 补播花带、低风漂移窗口内局部喷洒、空运物资 | 访花、坐果、虫害和花带受扰 |
| 混播轮牧 | 选择可放牧地块，补播白三叶，检查轮休围栏 | 牧草覆盖、豆科比例和裸地 |
| 林地更新 | 送苗接力，机器狗沿坡地补植 | 幼苗存活、林地覆盖和根系建立 |
| 稻鱼共作 | 开启鱼沟闸门，空运饵料 | 溶氧指数、鱼群活力与稻株遮阴 |
| 桑蚕鱼循环 | 依序转运桑叶、蚕沙和塘泥 | 回用质量、塘水状态与桑叶储备 |

生态尺度用于玩法和同条件对照，使用相对指数和加速观察日。桑蚕鱼循环在仿真内部按质量记录物料。 [原型依据](docs/research/review.md) · [五关验证](experiments/ecology-missions.json)

## 机器人训练

「机器人训练」提供林地碎石坡和牧场草丘的 B2 负重交接实验。用厂商 12 关节刚体模型和 MuJoCo 求解足端接触，以交叉熵搜索优化控制增益。每套策略使用四组训练地形，并在三组独立地形上与默认增益对照。训练过程和策略文件都能从桌面端操作。Windows 首次运行需要可用的 `uv`，用于安装隔离的 Python 和 MuJoCo 依赖。

SuperMimic 页启动官方 `SuperMimic-GenCoord-G1` 训练脚本。需要已执行 `uv sync` 的上游项目、单个已重定向到 G1 的 `.npz` 动作及可用 NVIDIA CUDA 设备。日志写到应用数据目录，W&B 以离线模式运行。上游人体动作跟踪的结果和四足负重实验分别评估。 [SuperMimic 上游](https://github.com/HybridRobotics/supermimic) · [B2 厂商模型](https://github.com/unitreerobotics/unitree_mujoco/tree/1eb6642e3f3fdfb7fb13a9794fd6a2dd93ea0e7d/unitree_robots/b2)

```powershell
uv run --no-project --python 3.12 --with mujoco==4.1.0 --with numpy==2.5.5 robotics/train_b2.py --profile forest --output .local/labor-forest
```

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

开发入口为 `http://127.0.0.1:1420`。浏览器验收涵盖任务大厅、地图定位、岛间运输、漂浮物回放、植保和果园生态方案。原生测试检查大厅全屏预览、场景切换、对话收起、五个生态场景的中文任务方案、四足训练入口和右上角退出。原生训练日志写入应用数据目录。

### 开发端微调

十九类任务的模型从 v4 检查点在本机 CPU 上微调 750 步，加入五种生态共生任务和对应设备组合。

```powershell
.\.venv\Scripts\python.exe -m ml.data_engine --output ml/data/v5 --seed 20261208
.\.venv\Scripts\python.exe -m ml.train --data ml/data/v5 --run ml/runs/mission-encoder-v5 --device cpu --mode finetune --init ml/runs/mission-encoder-v4/last.pt --steps 750 --batch 16 --threads 4 --lr 0.00036 --save-every 150 --seed 4215
.\.venv\Scripts\python.exe -m ml.export --data ml/data/v5 --run ml/runs/mission-encoder-v5 --output public/models
```

| 交付项 | 位置 |
| --- | --- |
| 编队、路线与模型测试 | [陆地优化历史](experiments/land-validation.json)、[水域场景试验](experiments/game-validation.json)、[模型评估](public/models/manifest.json) |
| 四足负重评估 | [林地策略](public/reports/labor-forest.json)、[牧场策略](public/reports/labor-pasture.json) |
| 设计依据 | [民用作业资料](docs/research/review.md)、[运行架构](docs/architecture/runtime.md)、[游戏界面规范](docs/design/system.md) |
| 桌面核验 | [Windows 原生验收](experiments/desktop-verification.json)、[构建清单](experiments/windows-release.json) |
| 项目历史 | [首轮报告](experiments/REPORT.md)、[第二版场景试验](experiments/scenario-validation.json)、[开发日志](docs/development-log.md) |
