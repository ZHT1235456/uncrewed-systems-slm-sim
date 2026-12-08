# 基于小语言模型的无人系统仿真平台

用自然语言安排民用无人机、无人艇及其联合水域任务，在同一个工作台核对模型的解析结果、预览航线并运行三维仿真。

## Windows 运行

安装包由 Tauri 2 和 NSIS 生成，位于 `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/`。同级 `release/` 中的 `uncrewed-systems-lab.exe` 可直接启动。运行依赖 Windows WebView2。桌面软件默认全屏，右上角可切换全屏或退出软件。程序内含场景、合成数据、离线 INT8 模型和归档实验报告。训练服务由下面的命令单独启动。

1. 在「任务工作台」输入中英文指令，或点击一条示例，然后选择「用本地模型解析」。
2. 查看任务类型、设备、目标数、优先级、返航条件和诊断，并在右侧预览参考航线。可修改参数，再选择「确认并运行仿真」。「解析与规划详情」提供原始模型输出和规则对照。
3. 在「实验记录」查阅原始指令、模型输出、实际执行参数和设备轨迹，回放或导出 CSV、JSON。项目可在「项目管理」导出和打开。

「研究工具」提供手动仿真、规划与控制对照、训练和数据集管理。

选择首页「漂浮物」示例可体验无人机定位、位置交接和无人艇近距核验。「观察漂浮物」可切换到四类物体的近景。场景作业观测随实验归档，漂浮轨迹可在回放中查看。

## 从源码开发

需要 Node.js 20.19+ 或 22.12+，以及可选的 Rust MSVC 工具链。Windows 桌面构建需要 Microsoft C++ Build Tools 与 WebView2。 [Tauri 安装前置条件](https://v2.tauri.app/start/prerequisites/)

```powershell
npm ci
npm run dev
npm test
npm run test:e2e
npm run experiment
npm run tauri -- build --target x86_64-pc-windows-msvc --bundles nsis
npm run test:desktop
```

浏览器开发入口是 `http://127.0.0.1:1420`。浏览器端到端测试使用 Microsoft Edge。桌面验收脚本启动已构建的 WebView2 应用，在当前本地项目记录一次仿真实验，并核查离线推理、归档恢复和回放。`npm run experiment` 写入固定种子的规划与控制结果。若需要生成样例轨迹图，安装 Matplotlib 并运行 `python scripts/plot_experiment.py`。

## 数据、训练与部署

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r ml/requirements.txt
.\.venv\Scripts\python.exe -m ml.data_engine --publish public/datasets/v1
.\.venv\Scripts\python.exe -m ml.train --device cpu --steps 300 --batch 16 --threads 6
.\.venv\Scripts\python.exe -m ml.evaluate
.\.venv\Scripts\python.exe -m ml.export
.\.venv\Scripts\python.exe -m ml.service
```

已存在的同名检查点可用 `--resume --steps 360 --batch 16` 续训，新实验用 `--run ml/runs/<name>`。`--mode finetune --init <last.pt>` 加载初始权重，`--mode distill --teacher <last.pt>` 采用温度蒸馏。运行目录中的 `pause.flag` 在下一优化步触发检查点和暂停。实时训练中心会显示服务接口连接、实测指标和历史运行。数据集修订的 JSON 可通过 `python -m ml.import_revision <导出文件> --output ml/data/revision` 生成带摘要的训练分割。

| 交付项 | 位置 |
| --- | --- |
| 实验报告与原始指标 | [首轮报告](experiments/REPORT.md)、[96 次仿真实验](experiments/control-benchmark.json)、[模型评估](experiments/model-evaluation.json) |
| 场景作业验证 | [2.0 引擎的 24 次预设实验](experiments/scenario-validation.json)、[协同追踪的 Windows 实机截图](experiments/screenshots/debris-native.png) |
| 模型与检查点 | [部署模型](public/models/mission-encoder.int8.onnx)、[模型清单](public/models/manifest.json)、`ml/runs/mission-encoder-v1/last.pt` |
| 研究、架构与设计 | [文献综述](docs/research/review.md)、[系统架构](docs/architecture/runtime.md)、[视觉规范](docs/design/system.md) |
| 开发日志 | [开发记录](docs/development-log.md) |
| 实验室监控 | [不停机恢复记录](docs/operations/nvidia.md) |

## 本版验证范围

八个民用场景支持固定步长仿真、环境参数、相机、图层、目标编辑、归档和回放。当前无人机与无人艇动力学为降阶模型，采用规则协同调度。MPC、NMPC、行为树执行器和真实环境标定处于文献比较或扩展设计阶段。首轮训练、比较和部署使用合成语料，结论范围见实验报告。远程 GPU 上有其他作业，本次训练产物来自本机 CPU。
