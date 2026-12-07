# 实验室 NVIDIA 监控恢复

2026 年 12 月 7 日在 `zht@dell` 核实，当前载入的 NVIDIA 内核模块为 `595.99.02`，系统 NVML、内核磁盘模块和 DKMS 软件包为 `595.112.07`。Ubuntu 文档将这种状态归因于系统升级后仍在运行较早的模块。[Ubuntu 排障指南](https://ubuntu.com/os/docs/latest/how-to/graphical-interface/gpu-drivers/troubleshoot-nvidia/)

## 当前可用的监控命令

连接 `lab-zht-wifi` 或校园网 `lab-zht` 并核对 `whoami` 与 `hostname`。在服务器使用以下命令读取四张卡的实时状态。

```bash
base="$HOME/tidetrace-study-20261207/.nvml-595.99.02"
env LD_LIBRARY_PATH="$base/lib" "$base/bin/nvidia-smi"
```

部署通过 Ubuntu 归档签名验证 `InRelease`，再验证包索引与两个 `.deb` 的 SHA-256，只在用户项目路径解包。`LD_LIBRARY_PATH` 只作用于这次监控命令。2026 年 12 月 7 日 22:40（北京时间）实测四张 RTX 4090 可查询，各卡总显存为 24,564 MiB。系统默认 `nvidia-smi` 目前仍报告版本不匹配，维护窗口切换内核模块后再恢复该系统命令。[实验室快照](../../public/reports/server.json) [归档校验脚本](../../scripts/nvml-local.sh)

## 维护窗口检查

在管理员安排作业迁移或完成后，验证磁盘模块、正在运行的模块和 NVML 同版本，再运行 GPU 检查。对系统驱动的维护由服务器管理员统一安排。

```bash
cat /sys/module/nvidia/version
modinfo -F version nvidia
dpkg-query -W libnvidia-compute-595 nvidia-dkms-595-open
nvidia-smi
```

服务器共有 40 个逻辑 CPU，376 GiB 内存，用户分区检查时可用约 1.4 TiB。基础系统 Python 3.10.12，系统 `python3 -m venv` 缺少 `ensurepip`，存在 `uv` 可用于项目级独立环境。当前实验报告中的首轮训练使用本机 PyTorch CPU。
