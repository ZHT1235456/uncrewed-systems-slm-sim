use serde::Serialize;
use serde_json::{json, Value};
use std::{
    fs::{self, File},
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager, State};

#[derive(Default)]
pub struct Training(Mutex<Option<Job>>);

struct Job {
    key: String,
    directory: PathBuf,
    child: Child,
    stopping: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrainingView {
    key: String,
    status: String,
    progress: Option<Value>,
    report: Option<Value>,
    log: String,
    directory: Option<String>,
}

fn working_root(app: &AppHandle, key: &str) -> Result<PathBuf, String> {
    if !matches!(key, "forest" | "pasture" | "supermimic") {
        return Err("训练任务无效".into());
    }
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("labor")
        .join(key))
}

fn command(program: impl AsRef<std::ffi::OsStr>) -> Command {
    let mut process = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        process.creation_flags(0x08000000);
    }
    process
}

fn uv() -> PathBuf {
    #[cfg(windows)]
    if let Some(home) = std::env::var_os("USERPROFILE") {
        let home = PathBuf::from(home);
        for path in [
            ".local/bin/uv.exe",
            "anaconda3/Scripts/uv.exe",
            ".cargo/bin/uv.exe",
        ] {
            let installed = home.join(path);
            if installed.is_file() {
                return installed;
            }
        }
    }
    PathBuf::from("uv")
}

fn json_file(path: &Path) -> Option<Value> {
    let file = File::open(path).ok()?;
    serde_json::from_reader(file.take(512 * 1024)).ok()
}

fn tail(path: &Path) -> String {
    let mut bytes = Vec::new();
    if let Ok(mut file) = File::open(path) {
        let start = file
            .metadata()
            .map_or(0, |meta| meta.len().saturating_sub(6500));
        if file.seek(SeekFrom::Start(start)).is_ok() {
            let _ = file.take(6500).read_to_end(&mut bytes);
        }
    }
    String::from_utf8_lossy(&bytes).into_owned()
}

fn refresh(job: &mut Option<Job>) -> Result<(), String> {
    if let Some(active) = job.as_mut() {
        if let Some(exit) = active.child.try_wait().map_err(|e| e.to_string())? {
            let result = if active.stopping {
                "cancelled"
            } else if exit.success()
                && (active.key == "supermimic" || active.directory.join("policy.json").is_file())
            {
                "completed"
            } else {
                "failed"
            };
            let record =
                serde_json::to_vec(&json!({ "status": result })).map_err(|e| e.to_string())?;
            fs::write(active.directory.join("exit.json"), record).map_err(|e| e.to_string())?;
            *job = None;
        }
    }
    Ok(())
}

fn start(
    job: &mut Option<Job>,
    key: String,
    directory: PathBuf,
    mut process: Command,
) -> Result<(), String> {
    fs::create_dir_all(&directory).map_err(|e| e.to_string())?;
    let out = File::create(directory.join("run.log")).map_err(|e| e.to_string())?;
    let err = out.try_clone().map_err(|e| e.to_string())?;
    let child = process
        .stdin(Stdio::null())
        .stdout(out)
        .stderr(err)
        .env("PYTHONUNBUFFERED", "1")
        .env("PYTHONIOENCODING", "utf-8")
        .spawn()
        .map_err(|e| format!("训练进程启动失败。{e}"))?;
    *job = Some(Job {
        key,
        directory,
        child,
        stopping: false,
    });
    Ok(())
}

fn run_directory(root: PathBuf) -> PathBuf {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    root.join(format!("{millis}-{}", std::process::id()))
}

#[tauri::command]
pub fn labor_status(
    app: AppHandle,
    state: State<'_, Training>,
    key: String,
) -> Result<TrainingView, String> {
    let root = working_root(&app, &key)?;
    let mut job = state.0.lock().map_err(|e| e.to_string())?;
    refresh(&mut job)?;
    let live = job.as_ref().filter(|active| active.key == key);
    let directory = live.map(|active| active.directory.clone()).or_else(|| {
        fs::read_dir(root)
            .ok()?
            .filter_map(Result::ok)
            .filter(|entry| entry.path().is_dir())
            .max_by_key(|entry| entry.file_name())
            .map(|entry| entry.path())
    });
    let mut view = TrainingView {
        key,
        status: "idle".into(),
        progress: None,
        report: None,
        log: String::new(),
        directory: None,
    };
    if let Some(path) = directory {
        view.status = if let Some(active) = live {
            if active.stopping {
                "stopping"
            } else {
                "running"
            }
            .into()
        } else {
            json_file(&path.join("exit.json"))
                .and_then(|value| value["status"].as_str().map(str::to_owned))
                .unwrap_or_else(|| {
                    if path.join("policy.json").is_file() {
                        "completed"
                    } else {
                        "interrupted"
                    }
                    .into()
                })
        };
        view.progress = json_file(&path.join("progress.json"));
        view.report = json_file(&path.join("policy.json"));
        view.log = tail(&path.join("run.log"));
        view.directory = Some(path.display().to_string());
    }
    Ok(view)
}

#[tauri::command]
pub fn start_b2_labor(
    app: AppHandle,
    state: State<'_, Training>,
    profile: String,
) -> Result<(), String> {
    if !matches!(profile.as_str(), "forest" | "pasture") {
        return Err("路线需要选择林场或牧场".into());
    }
    let mut job = state.0.lock().map_err(|e| e.to_string())?;
    refresh(&mut job)?;
    if job.is_some() {
        return Err("已有训练正在运行".into());
    }
    let directory = run_directory(working_root(&app, &profile)?);
    fs::create_dir_all(&directory).map_err(|e| e.to_string())?;
    let script = directory.join("train_b2.py");
    fs::write(&script, include_bytes!("../../robotics/train_b2.py")).map_err(|e| e.to_string())?;
    fs::write(
        directory.join("b2-collision.xml"),
        include_bytes!("../../robotics/b2-collision.xml"),
    )
    .map_err(|e| e.to_string())?;
    fs::write(
        directory.join("LICENSE-Unitree-B2.txt"),
        include_bytes!("../../robotics/LICENSE-Unitree-B2.txt"),
    )
    .map_err(|e| e.to_string())?;
    let mut process = command(uv());
    process
        .current_dir(&directory)
        .args([
            "run",
            "--no-project",
            "--python",
            "3.12",
            "--with",
            "mujoco==4.1.0",
            "--with",
            "numpy==2.5.5",
            "python",
        ])
        .arg(script.as_os_str())
        .args(["--profile", &profile, "--output"])
        .arg(&directory);
    start(&mut job, profile, directory, process)
}

#[tauri::command]
pub fn start_supermimic(
    app: AppHandle,
    state: State<'_, Training>,
    checkout: String,
    motion: String,
    iterations: u32,
    gpu: u8,
) -> Result<(), String> {
    if !(100..=100_000).contains(&iterations) {
        return Err("迭代次数须为 100–100000".into());
    }
    let mut job = state.0.lock().map_err(|e| e.to_string())?;
    refresh(&mut job)?;
    if job.is_some() {
        return Err("已有训练正在运行".into());
    }
    let repository = PathBuf::from(checkout.trim());
    let script = repository.join("src/supermimic/scripts/train.py");
    if !repository.is_absolute() || !script.is_file() {
        return Err("请选择 SuperMimic 源码目录".into());
    }
    let motion = PathBuf::from(motion.trim());
    if !motion.is_absolute()
        || motion.extension().and_then(|ext| ext.to_str()) != Some("npz")
        || !motion.is_file()
        || motion.to_string_lossy().contains([',', '*', '?', '[', ']'])
    {
        return Err("请选择 G1 的单个 .npz 参考动作文件".into());
    }
    let python = repository.join(if cfg!(windows) {
        ".venv/Scripts/python.exe"
    } else {
        ".venv/bin/python"
    });
    if !python.is_file() {
        return Err("请在 SuperMimic 目录完成 uv sync".into());
    }
    let gpu = gpu.to_string();
    let test = command("nvidia-smi")
        .args(["-i", &gpu, "--query-gpu=name", "--format=csv,noheader"])
        .output();
    match test {
        Ok(output) if output.status.success() => {}
        Ok(output) => {
            return Err(format!(
                "CUDA 设备不可用。{}",
                String::from_utf8_lossy(&output.stderr).trim()
            ))
        }
        Err(_) => return Err("当前系统找不到 NVIDIA CUDA 设备".into()),
    }
    let key = "supermimic".to_string();
    let directory = run_directory(working_root(&app, &key)?);
    let mut process = command(python);
    process
        .current_dir(&directory)
        .arg(&script)
        .args([
            "SuperMimic-GenCoord-G1",
            "--device",
            "cuda:0",
            "--num-envs",
            "256",
            "--motion-file",
        ])
        .arg(motion)
        .args([
            "--runner.max-iterations",
            &iterations.to_string(),
            "--runner.run-name",
            "labor-g1",
        ])
        .env("CUDA_VISIBLE_DEVICES", gpu)
        .env("WANDB_MODE", "offline");
    start(&mut job, key, directory, process)
}

#[tauri::command]
pub fn stop_robot_training(state: State<'_, Training>, key: String) -> Result<(), String> {
    let mut job = state.0.lock().map_err(|e| e.to_string())?;
    refresh(&mut job)?;
    let active = job
        .as_mut()
        .filter(|item| item.key == key)
        .ok_or("此训练已结束")?;
    if active.key == "supermimic" {
        active.child.kill().map_err(|e| e.to_string())?;
    } else {
        fs::write(active.directory.join("stop"), []).map_err(|e| e.to_string())?;
    }
    active.stopping = true;
    Ok(())
}

pub fn close(app: &AppHandle) {
    let training = app.state::<Training>();
    let Ok(mut job) = training.0.lock() else {
        return;
    };
    let _ = refresh(&mut job);
    if let Some(active) = job.as_mut() {
        if active.key == "supermimic" {
            let _ = active.child.kill();
        } else {
            let _ = fs::write(active.directory.join("stop"), []);
        }
        let _ = fs::write(
            active.directory.join("exit.json"),
            br#"{"status":"cancelled"}"#,
        );
    }
}
