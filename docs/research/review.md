# 水域无人系统文献综述与技术路线

本项目的研究问题是，在明确的民用仿真任务域内，约 10M 参数模型能否在较小延迟和内存开销下生成足够可靠的结构化任务。系统分别观察语义准确率、路径可行性和闭环轨迹误差。

## 微型模型与语料

Eldan 和 Li 用语域受控的合成短故事展示了 10M 以下模型生成连贯语句的可行性。水域任务需要验证另一组指标，包括任务类型、参数组合和异常诊断。SmolLM2 的数据中心方法提供语料配比与训练阶段的可比较证据，其模型规模更大。BERT 的双向表示契合这里的多字段抽取。Hinton 等人的温度蒸馏可用于比较软标签与硬标签的学习效率。[TinyStories](https://arxiv.org/abs/2305.07759) [SmolLM2](https://arxiv.org/abs/2502.02737) [BERT](https://aclanthology.org/N19-1423/) [知识蒸馏](https://arxiv.org/abs/1503.02531)

| 候选方案 | 主要成本与适用条件 | 本版设计 |
| --- | --- | --- |
| 双向 Encoder | 一次前向，注意力随序列长度二次增长，适合有限结构字段 | 72 token，5 层，384 宽，6 头，6 个并行预测头 |
| Decoder-only | 可生成开放文本，逐 token 推理和 JSON grammar 增加成本 | 可作为生成式后续对照 |
| Encoder–Decoder | 可表达序列到序列转换，双栈和交叉注意力分配额外预算 | 适用于扩展长任务序列时比较 |
| RMSNorm、RoPE、SwiGLU、GQA | 分别改变归一化、位置、FFN 门控和 KV 存储。GQA 的节省主要针对生成期 KV 缓存 | 固定短句下采用 LayerNorm、学习式位置与 GELU，便于一次前向和 ONNX 验证 |
| 状态空间和混合模块 | 可改善长上下文复杂度，专用内核、导出路径与序列边界值得单独评估 | 首轮以标准算子覆盖部署端 |
| 规则与词袋 | 规则成本较低，词袋可学习词形关联。两者在模板集上均可能强于 Transformer | 在同一个保留测试集报告拒绝、准确率与延迟 |

模型优化方向的原始研究见 [RMSNorm](https://arxiv.org/abs/1910.07467) [RoFormer](https://arxiv.org/abs/2104.09864) [GLU 变体](https://arxiv.org/abs/2002.05202) [GQA](https://arxiv.org/abs/2305.13245) [Mamba](https://arxiv.org/abs/2312.00752)。

工程假设采用中英混合分词。中文按字符，英文按连续字母，数字单独编码。训练集学习词表，部署端共享规范化与截断策略。结构化输出采用定长分类头和互斥类别，平台类别受任务能力矩阵约束。对公开机器人语料做数据迁移需要独立授权、标签映射和泄漏检查。首轮语料为项目生成器产生的水域任务，语言模板和地点分组隔离，测试含两个训练禁用的参数组合。模板共享若干任务词汇，对真实用户指令的泛化能力仍待测量。

## 分层任务与多设备协同

SayCan 提供语言建议与环境可行性分离的实例。Garrett 等描述将离散动作和连续空间几何结合的任务与运动规划。本项目的模型输出经过独立能力与字段校验，之后选择场景的作业流程、观测条件与连续控制参数。联合测绘按传感角色分配测线，漂浮物协同则根据无人机产生的位置报告分配无人艇任务。[SayCan](https://arxiv.org/abs/2204.01691) [TAMP](https://doi.org/10.1146/annurev-control-091420-084139)

| 方法 | 取舍 |
| --- | --- |
| 有限状态机 | 用显式迁移表示航行、搜索、等待、接近、观测、失联保持和返航。场景的观测证据决定作业何时完成。 |
| 行为树 | 子树复用和回退处理适合更复杂的任务，持续 tick 需要定义副作用和暂停语义 |
| HTN | 适合分解复杂科学任务，需要为设备与场景定义领域方法和资源约束 |
| PDDL | 可在定义谓词后搜索通用动作序列，连续障碍、流场和转弯特性依赖运动层的可行性检查 |

[行为树与状态机的机器人软件研究](https://arxiv.org/abs/2208.04211) [行为树教材](https://arxiv.org/abs/1709.00084)。

当前运动规划采用欧氏启发的八邻域 A*，用连续线段检测验收每一条边，再以视线剪枝降低折点数量。算法受 5 m 网格精度、静态岸线近似和最小净距约束。直连作为对照，在受限场景缺少可行绕行路径。连续采样路线和时空优化可改善复杂交互，但需要控制计算预算与失败恢复策略。[Hart、Nilsson 与 Raphael](https://doi.org/10.1109/TSSC.1968.300136)

### 场景作业的实测依据

| 实际作业 | 场景中的实现 |
| --- | --- |
| Valun Bay 试验采集漂流器数据，并用无人机搜索水面目标。NOAA 的漂浮海洋垃圾技术报告说明了表流、风和不同漂浮材料迎风程度的作用。 [Valun Bay 现场试验](https://arxiv.org/abs/2602.08450) [NOAA 漂浮垃圾输运报告](https://marinedebris.noaa.gov/live/s3fs-public/publications-files/Modeling_Oceanic_Transport_of_Floating_Marine_Debris.pdf) | 按物体类型设置不同风漂系数，积分独立位姿。无人机在视距和遮挡条件下记录目标坐标，无人艇用报告估计目标位置，再接近核验。 |
| 沿海测绘研究使用无人机摄影测量与无人艇测深，分别取得陆域和水域信息。 [无人机与无人艇协同测绘方法](https://www.mdpi.com/2072-4292/16/17/3328) | 生成两种方向的独立测线。设备沿线移动并覆盖至少 80% 的采样分段后，才登记相应的摄影航带或模拟测深观测。 |
| 小型无人艇的自主探头系统在外场部署过定深水质传感器。 [自主探头实测](https://johannah.github.io/papers/sample-at-depth.pdf) | 进入采样站、减速并连续稳位 3.2 秒后生成一条水样记录。模拟盐度来自河口空间分布和固定种子的测量扰动。 |
| USGS 的走航 ADCP 方法沿横断面记录流速，并按往返测线减少方向偏差。 [USGS 走航测量规范](https://pubs.usgs.gov/tm/3a22/) | 无人艇沿垂直于主流方向的断面交替横渡，在通过测线时连续采样，逐次归档表层流速均值和样本数。 |

漂移、探头、测深和检测均采用可复现的低阶仿真代理。当前的距离与遮挡检测、风漂系数、盐度分布和单层流速用于比较任务过程，实测校准需要独立数据。

### 早期运输与编队参考

- 奥克尼的 Royal Mail 和 Skyports 岛间邮递为分散接收台提供了实际任务参考。白崖群岛采用多机分别装载、飞往各自接收台和逐件交付的流程。 [奥克尼群岛委员会发布的 Royal Mail 公告](https://www.orkney.gov.uk/latest-news/royal-mail-press-release-royal-mail-and-skyports-drone-services-launch-fully-electric-drone-deliveries-in-orkney/)
- MIT Roboat 把无人艇作为城市水道的多用途原型。西渠集装港采用船载泊位转运场景，分别建模了仓库、桥吊、泊位、周转货箱和工作艇。 [MIT Roboat 城市水道原型](https://senseable.mit.edu/roundaround/)
- NOAA 的多艘无人船观测为按设备分派覆盖区域提供实测参考。这里用确定性的任务分派、分开的起始位置和局部间距模型处理多个载具。 [NOAA 多设备海洋观测](https://repository.library.noaa.gov/view/noaa/52306)

## 农林牧作业参考

| 对象 | 实现 |
| --- | --- |
| 极飞 R150 农业无人车 | 依据四轮驱动、防滚架、双离心播盘和可换运输托架重新建模。 [官方产品](https://www.xaircraft.cn/xauv_r150) |
| 大疆 AGRAS T50 和 FlyCart 30 | 植保无人机参考同轴双桨、药箱和离心雾化装置。运输机使用吊运挂点和绞车。 [AGRAS T50](https://www.dji.com/t50) · [FlyCart 30](https://www.dji.com/flycart-30) |
| 宇树 B2 | 从厂商仿真仓库的 OBJ 与 MJCF 构造 12 关节网格，独立试验复用模型质量、惯量、关节和碰撞形状。 [厂商 B2 模型](https://github.com/unitreerobotics/unitree_mujoco/tree/1eb6642e3f3fdfb7fb13a9794fd6a2dd93ea0e7d/unitree_robots/b2) |
| 植保覆盖 | 生成平行作业带并比较方向与掉头代价。地头连接段关喷。 [Fields2Cover](https://arxiv.org/abs/2210.07838) |
| SuperMimic | 使用可微世界模型训练 G1 全身动作跟踪。应用通过官方 CLI 接收 G1 参考动作。四足负重交接使用 B2 的 MuJoCo 刚体模型和控制增益搜索。 [论文](https://arxiv.org/abs/2610.28480) · [官方实现](https://github.com/HybridRobotics/supermimic/tree/5fb92297ab4fe3d86629d9f0c635334791bb0d5f) |

## 动力学和控制

无人机采用受限水平加速度、垂直二阶模型、航向状态和推导出的可视姿态。无人艇采用纵荡、横荡、艏摇三自由度模型，含线性与二次阻尼、海流叠加和波浪表现。Fossen 给出完整的模型与坐标变换框架，Lee 等给出完整的 SE(3) 无人机几何控制参照。本版参数是量级合理的仿真参数，后续需要用辨识数据和完整耦合验证。[Fossen](https://www.fossen.biz/html/marineCraftModel.html) [Lee、Leok 与 McClamroch](https://arxiv.org/abs/1003.2005)

PD 与局部 LQR 型线性反馈在固定 50 ms 步长下提供可测的轻量对照。无人机的 LQR 增益来自连续双积分器的闭式调节；无人艇比较使用线性化航向反馈，两者均受执行器限幅。PID 可通过积分补偿常值扰动，需要对积分饱和和模式切换加以处理。MPC 可显式纳入执行器限制和预测扰动，NMPC 可表达更完整的耦合动力学，优化求解、模型失配与预测时域是主要成本。CBF 的前向不变性保证依赖模型、约束可行性和实现条件，当前监督使用显式地理净距、能源、通信和时间门限。[约束 MPC](https://doi.org/10.1016/S0005-1098(99)00214-9) [CBF](https://arxiv.org/abs/1903.11199)

## 农林牧生态共生

| 场景 | 参考机制与仿真实现 |
| --- | --- |
| 花带果园 | 花带给野生蜂类与天敌提供栖息地。补播影响花源，高侧风喷洒增加花带受扰，访花和虫害共同影响坐果指标。 [果园花带田间试验](https://eprints.lancs.ac.uk/id/eprint/84000/) |
| 混播轮牧 | 草地引入白三叶后，饲草产量与品质随混播比例和施氮变化。草场在放牧与轮休之间轮换，补播推动豆科覆盖恢复。 [白三叶混播试验](https://www.cambridge.org/core/journals/journal-of-agricultural-science/article/abs/production-and-quality-benefits-of-white-clover-inclusion-into-ryegrass-swards-at-different-nitrogen-fertilizer-rates/02217E66EC4E9C47798F855A7D1854C2) |
| 林地更新 | 树木与菌根的碳氮交换为根系建立指标提供参考。空运与地面设备接力种植，坡地作业扰动和地表覆盖参与幼苗成活推演。 [菌根碳氮示踪研究](https://doi.org/10.1111/nph.12139) |
| 稻鱼共作 | 稻株提供遮阴，鱼类通过摄食等行为降低害虫压力。鱼沟开闸改变水路供氧条件，投喂与鱼群活动同步影响溶氧指标。 [稻鱼共作田间研究](https://pmc.ncbi.nlm.nih.gov/articles/PMC3250190/) |
| 桑蚕鱼循环 | 桑叶供蚕，蚕沙还塘，塘泥回桑地。三个环节按公斤记账，上游交付后才开放下一道工序。 [FAO 农业文化遗产案例](https://www.fao.org/giahs/giahs-around-the-world/china-zhejiang-huzhou-system/en) |

两套作业方案使用相同初始环境和种子。生态响应率采用用于任务设计的代理参数。逐日状态、得分和交付时刻可随实验导出。 [复现实验](../../experiments/ecology-missions.json)

## 实验解释

扰动来自固定种子的仿真风、波、流和噪声。按照 Tobin 等的域随机化思路改变条件可调查敏感性，真实水域迁移还需要传感标定、参数辨识和实测域验证。GPU 占用、推理耗时和数值模型指标采用各自测量流程。模型的高结构有效率只表明类型和能力约束满足，语义准确率、路径成功率与任务完成率需要各自证据。[域随机化](https://arxiv.org/abs/1703.06907)

训练基线输出在 `experiments/model-evaluation.json`。初版算法结果在 `experiments/control-benchmark.json`。第二版场景使用八个预设场景和种子 42、43、44 记录作业观测和漂浮物核验时序。续航验证按余量保护返程判定完成。动力学积分结果可按场景版本、配置和种子复现。 [场景验证原始结果](../../experiments/scenario-validation.json)
