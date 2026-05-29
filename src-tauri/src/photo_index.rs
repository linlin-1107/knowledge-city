//! 第二步：盘外照片索引（不复制原件）+ FSEvents/inotify 监控骨架
//! 第三步规则分类仅用于「入库建筑」；此处只做「发现与登记」元数据，适配 20GB+ 照片盘。

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use once_cell::sync::Lazy;
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use rusqlite::{params, Connection};
use walkdir::WalkDir;

use crate::db;

/// 已为该绝对路径启动过 notify 监控（避免重复 watch）
static ACTIVE_WATCH: Lazy<Mutex<HashSet<String>>> = Lazy::new(|| Mutex::new(HashSet::new()));

/// 保留 watcher 实例，防止 Drop 后监控停止
static WATCHER_KEEPALIVE: Mutex<Vec<RecommendedWatcher>> = Mutex::new(Vec::new());

fn now_ts() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// 常见照片扩展名（含 RAW；不复制文件，只记路径与大小）
pub fn is_photo_extension(ext: &str) -> bool {
    matches!(
        ext.to_lowercase().as_str(),
        "jpg"
            | "jpeg"
            | "png"
            | "gif"
            | "webp"
            | "heic"
            | "heif"
            | "tif"
            | "tiff"
            | "bmp"
            | "raw"
            | "nef"
            | "cr2"
            | "arw"
            | "dng"
            | "orf"
            | "rw2"
    )
}

fn ext_of(path: &Path) -> Option<String> {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_lowercase())
}

/// 单条 upsert（WAL 下可多连接并发短写）
pub fn upsert_indexed_file(conn: &Connection, file_path: &Path) -> Result<(), String> {
    let ext = ext_of(file_path).unwrap_or_default();
    if !is_photo_extension(&ext) {
        return Ok(());
    }
    let meta = fs::metadata(file_path).map_err(|e| e.to_string())?;
    if !meta.is_file() {
        return Ok(());
    }
    let size = meta.len() as i64;
    let modified = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let path_str = file_path.to_string_lossy().to_string();
    let filename = file_path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("unknown")
        .to_string();
    let scanned = now_ts();
    conn.execute(
        r#"INSERT INTO indexed_assets(path, filename, ext, size_bytes, modified_at, idx_kind, scanned_at, extra_json)
           VALUES (?1, ?2, ?3, ?4, ?5, 'image', ?6, NULL)
           ON CONFLICT(path) DO UPDATE SET
             size_bytes = excluded.size_bytes,
             modified_at = excluded.modified_at,
             scanned_at = excluded.scanned_at,
             filename = excluded.filename,
             ext = excluded.ext"#,
        params![path_str, filename, ext, size, modified, scanned],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// 递归扫描目录，登记所有照片（适合新电脑第一次拷完 20GB 后全量跑一遍）
pub fn scan_directory_recursive(city_root: &Path, dir: &Path) -> Result<u64, String> {
    if !dir.is_dir() {
        return Err("不是文件夹".into());
    }
    let conn = db::open_city_db(city_root)?;
    let mut count: u64 = 0;
    for entry in WalkDir::new(dir)
        .follow_links(false)
        .into_iter()
        .filter_map(|e| e.ok())
    {
        let p = entry.path();
        if !p.is_file() {
            continue;
        }
        let ext = match ext_of(p) {
            Some(e) if is_photo_extension(&e) => e,
            _ => continue,
        };
        let _ = ext;
        upsert_indexed_file(&conn, p)?;
        count += 1;
    }
    Ok(count)
}

pub fn insert_watch_root(conn: &Connection, path: &Path) -> Result<(), String> {
    let pb = path.canonicalize().map_err(|e| format!("路径无效: {e}"))?;
    if !pb.is_dir() {
        return Err("监控路径必须是已存在的文件夹".into());
    }
    let s = pb.to_string_lossy().to_string();
    let ts = now_ts();
    conn.execute(
        "INSERT INTO watch_roots(path, created_at, enabled) VALUES (?1, ?2, 1)
         ON CONFLICT(path) DO UPDATE SET enabled = 1",
        params![s, ts],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn disable_watch_root(conn: &Connection, path: &str) -> Result<(), String> {
    conn.execute(
        "UPDATE watch_roots SET enabled = 0 WHERE path = ?1",
        params![path],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn list_watch_roots(conn: &Connection) -> Result<Vec<String>, String> {
    let mut stmt = conn
        .prepare("SELECT path FROM watch_roots WHERE enabled = 1 ORDER BY created_at DESC")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| r.get::<_, String>(0))
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())
}

pub fn index_stats(conn: &Connection) -> Result<(i64, i64), String> {
    let photos: i64 = conn
        .query_row("SELECT COUNT(*) FROM indexed_assets", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    let watches: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM watch_roots WHERE enabled = 1",
            [],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    Ok((photos, watches))
}

/// 启动一条 inotify/FSEvents 监控（notify 跨平台封装）
pub fn spawn_fs_watcher(city_root: PathBuf, watch_path: PathBuf) -> Result<(), String> {
    let watch_canon = watch_path
        .canonicalize()
        .map_err(|e| format!("监控目录无效: {e}"))?;
    let key = watch_canon.to_string_lossy().to_string();
    {
        let mut g = ACTIVE_WATCH
            .lock()
            .map_err(|_| "内部锁错误".to_string())?;
        if g.contains(&key) {
            return Ok(());
        }
        g.insert(key.clone());
    }

    let city = city_root.clone();
    let mut watcher = notify::recommended_watcher(
        move |res: Result<notify::Event, notify::Error>| {
        let Ok(event) = res else {
            return;
        };
        for p in event.paths {
            if p.is_file() {
                if let Ok(c) = db::open_city_db(&city) {
                    let _ = upsert_indexed_file(&c, &p);
                }
            }
        }
    })
    .map_err(|e| format!("无法创建文件监控: {e}"))?;

    watcher
        .watch(&watch_canon, RecursiveMode::Recursive)
        .map_err(|e| format!("watch 失败: {e}"))?;

    WATCHER_KEEPALIVE
        .lock()
        .map_err(|_| "内部锁错误".to_string())?
        .push(watcher);
    Ok(())
}

/// 清空已有 notify 实例并重新按库挂载（移除监控根或切换存档后调用）
pub fn cold_reload_watchers(root: &Path) -> Result<(), String> {
    {
        let mut v = WATCHER_KEEPALIVE
            .lock()
            .map_err(|_| "内部锁错误".to_string())?;
        v.clear();
    }
    {
        let mut g = ACTIVE_WATCH
            .lock()
            .map_err(|_| "内部锁错误".to_string())?;
        g.clear();
    }
    reload_watchers_from_db(root)
}

/// 应用启动或更换存档根后：按库内配置恢复监控线程
pub fn reload_watchers_from_db(root: &Path) -> Result<(), String> {
    let conn = db::open_city_db(root)?;
    let paths = list_watch_roots(&conn)?;
    drop(conn);
    let root_owned = root.to_path_buf();
    for p in paths {
        let pb = PathBuf::from(p);
        if pb.is_dir() {
            let _ = spawn_fs_watcher(root_owned.clone(), pb);
        }
    }
    Ok(())
}

/// 添加监控根：写库 + 起监控 + 后台全量扫一遍（满足「拷完盘即有全量信息」）
pub fn add_watch_root_pipeline(root: &Path, watch: &Path) -> Result<(), String> {
    let conn = db::open_city_db(root)?;
    insert_watch_root(&conn, watch)?;
    drop(conn);
    let root_o = root.to_path_buf();
    let watch_o = watch
        .canonicalize()
        .map_err(|e| format!("路径无效: {e}"))?;
    spawn_fs_watcher(root_o.clone(), watch_o.clone())?;
    std::thread::spawn(move || {
        let _ = scan_directory_recursive(&root_o, &watch_o);
    });
    Ok(())
}
