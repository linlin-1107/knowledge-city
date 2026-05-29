//! macOS 个人数据区自动扫描：首次全量遍历，之后增量 + FSEvents 实时更新。
//! 仅登记元数据，不复制用户原件。

use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use once_cell::sync::Lazy;
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use rusqlite::{params, Connection};
use serde::Serialize;
use walkdir::WalkDir;

use crate::db;

/// 防止同一存档根重复启动后台扫描
static SCANNING_ROOTS: Lazy<Mutex<HashSet<String>>> = Lazy::new(|| Mutex::new(HashSet::new()));

/// 个人数据区 FSEvents 监控实例保活
static ZONE_WATCHERS: Mutex<Vec<RecommendedWatcher>> = Mutex::new(Vec::new());

static ACTIVE_ZONE_WATCH: Lazy<Mutex<HashSet<String>>> = Lazy::new(|| Mutex::new(HashSet::new()));

fn now_ts() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// macOS 用户可见个人数据区（不含系统架构目录）
#[cfg(target_os = "macos")]
pub fn macos_personal_zones(home: &Path) -> Vec<(&'static str, PathBuf)> {
    vec![
        ("desktop", home.join("Desktop")),
        ("documents", home.join("Documents")),
        ("downloads", home.join("Downloads")),
        ("pictures", home.join("Pictures")),
        ("music", home.join("Music")),
        ("movies", home.join("Movies")),
        ("public", home.join("Public")),
        ("library_app_support", home.join("Library/Application Support")),
        ("library_cloud", home.join("Library/CloudStorage")),
        ("library_mobile_docs", home.join("Library/Mobile Documents")),
    ]
}

#[cfg(not(target_os = "macos"))]
pub fn macos_personal_zones(_home: &Path) -> Vec<(&'static str, PathBuf)> {
    Vec::new()
}

fn ext_of(path: &Path) -> String {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_lowercase())
        .unwrap_or_default()
}

/// 遍历时应跳过的目录名（缓存、依赖、构建产物等）
/// 遍历时应跳过的目录名（供 project_watch 复用）
pub fn is_skipped_dir_name(name: &str) -> bool {
    matches!(
        name,
        "node_modules"
            | "target"
            | ".git"
            | ".Trash"
            | "Caches"
            | "Cache"
            | "Logs"
            | "TemporaryItems"
            | ".npm"
            | ".cargo"
            | ".rustup"
            | "__pycache__"
            | ".venv"
            | "venv"
    )
}

/// 路径是否应排除（KnowledgeCity 存档自身、系统缓存等）
pub fn should_exclude_path(path: &Path, city_root: &Path) -> bool {
    let s = path.to_string_lossy();
    if city_root.starts_with(path) || path.starts_with(city_root) {
        return true;
    }
    let lower = s.to_lowercase();
    if lower.contains("/library/caches/")
        || lower.contains("/.trash/")
        || lower.contains("/node_modules/")
        || lower.contains("/target/debug/")
        || lower.contains("/target/release/")
    {
        return true;
    }
    false
}

fn upsert_zone_row(
    conn: &Connection,
    zone_id: &str,
    zone_path: &str,
    full_done: i64,
    last_scan: i64,
    count: i64,
) -> Result<(), String> {
    conn.execute(
        r#"INSERT INTO personal_scan_zones(zone_id, zone_path, full_scan_done, last_scan_at, indexed_count)
           VALUES (?1, ?2, ?3, ?4, ?5)
           ON CONFLICT(zone_id) DO UPDATE SET
             zone_path = excluded.zone_path,
             full_scan_done = MAX(personal_scan_zones.full_scan_done, excluded.full_scan_done),
             last_scan_at = excluded.last_scan_at,
             indexed_count = excluded.indexed_count"#,
        params![zone_id, zone_path, full_done, last_scan, count],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

fn zone_full_scan_done(conn: &Connection, zone_id: &str) -> Result<bool, String> {
    let n: i64 = conn
        .query_row(
            "SELECT COALESCE(full_scan_done, 0) FROM personal_scan_zones WHERE zone_id = ?1",
            params![zone_id],
            |r| r.get(0),
        )
        .unwrap_or(0);
    Ok(n != 0)
}

fn stored_modified_at(conn: &Connection, path: &str) -> Result<Option<i64>, String> {
    let r = conn.query_row(
        "SELECT modified_at FROM personal_files WHERE path = ?1",
        params![path],
        |row| row.get(0),
    );
    match r {
        Ok(v) => Ok(Some(v)),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

/// 登记或更新单条个人文件元数据
pub fn upsert_personal_file(
    conn: &Connection,
    city_root: &Path,
    zone_id: &str,
    file_path: &Path,
) -> Result<bool, String> {
    if should_exclude_path(file_path, city_root) {
        return Ok(false);
    }
    let meta = match fs::metadata(file_path) {
        Ok(m) => m,
        Err(_) => return Ok(false),
    };
    if !meta.is_file() {
        return Ok(false);
    }
    let modified = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let path_str = file_path.to_string_lossy().to_string();
    if let Some(stored) = stored_modified_at(conn, &path_str)? {
        if stored == modified {
            return Ok(false);
        }
    }
    let size = meta.len() as i64;
    let filename = file_path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("unknown")
        .to_string();
    let ext = ext_of(file_path);
    let scanned = now_ts();
    conn.execute(
        r#"INSERT INTO personal_files(path, zone_id, filename, ext, size_bytes, modified_at, scanned_at)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
           ON CONFLICT(path) DO UPDATE SET
             zone_id = excluded.zone_id,
             filename = excluded.filename,
             ext = excluded.ext,
             size_bytes = excluded.size_bytes,
             modified_at = excluded.modified_at,
             scanned_at = excluded.scanned_at"#,
        params![path_str, zone_id, filename, ext, size, modified, scanned],
    )
    .map_err(|e| e.to_string())?;
    Ok(true)
}

fn remove_personal_file(conn: &Connection, path: &Path) -> Result<(), String> {
    let s = path.to_string_lossy().to_string();
    conn.execute("DELETE FROM personal_files WHERE path = ?1", params![s])
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// 扫描单个数据区：`full = true` 时全量登记；否则仅处理新增或 mtime 变化的文件
fn scan_zone(
    conn: &Connection,
    city_root: &Path,
    zone_id: &str,
    zone_dir: &Path,
    full: bool,
) -> Result<u64, String> {
    if !zone_dir.is_dir() {
        return Ok(0);
    }
    let zone_canon = zone_dir
        .canonicalize()
        .unwrap_or_else(|_| zone_dir.to_path_buf());
    let mut updated: u64 = 0;
    for entry in WalkDir::new(&zone_canon)
        .follow_links(false)
        .into_iter()
        .filter_entry(|e| {
            if e.file_type().is_dir() {
                if let Some(name) = e.file_name().to_str() {
                    if is_skipped_dir_name(name) {
                        return false;
                    }
                }
            }
            true
        })
        .filter_map(|e| e.ok())
    {
        let p = entry.path();
        if should_exclude_path(p, city_root) {
            continue;
        }
        if !p.is_file() {
            continue;
        }
        if !full {
            let path_str = p.to_string_lossy().to_string();
            let modified = fs::metadata(p)
                .ok()
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_secs() as i64)
                .unwrap_or(0);
            if let Some(stored) = stored_modified_at(conn, &path_str)? {
                if stored == modified {
                    continue;
                }
            }
        }
        if upsert_personal_file(conn, city_root, zone_id, p)? {
            updated += 1;
        }
    }
    let total: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM personal_files WHERE zone_id = ?1",
            params![zone_id],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    let full_flag = if full { 1 } else { 0 };
    let done = if full {
        1
    } else if zone_full_scan_done(conn, zone_id)? {
        1
    } else {
        full_flag
    };
    upsert_zone_row(
        conn,
        zone_id,
        &zone_canon.to_string_lossy(),
        done,
        now_ts(),
        total,
    )?;
    Ok(updated)
}

/// 对 macOS 个人数据区执行全量或增量扫描
pub fn run_personal_scan(city_root: &Path, force_full: bool) -> Result<PersonalScanReport, String> {
    let home = dirs::home_dir().ok_or_else(|| "无法解析用户主目录".to_string())?;
    let conn = db::open_city_db(city_root)?;
    let zones = macos_personal_zones(&home);
    if zones.is_empty() {
        return Ok(PersonalScanReport {
            mode: "unsupported".into(),
            zones_scanned: 0,
            files_updated: 0,
            total_indexed: 0,
        });
    }

    let any_full_pending = zones.iter().any(|(id, path)| {
        path.is_dir() && {
            zone_full_scan_done(&conn, id).map(|d| !d).unwrap_or(true)
        }
    });
    let full = force_full || any_full_pending;
    let mode = if full { "full" } else { "incremental" };

    let mut files_updated: u64 = 0;
    let mut zones_scanned: u64 = 0;
    for (zone_id, zone_path) in &zones {
        if !zone_path.is_dir() {
            continue;
        }
        let zone_full = full || !zone_full_scan_done(&conn, zone_id)?;
        let n = scan_zone(&conn, city_root, zone_id, zone_path, zone_full)?;
        files_updated += n;
        zones_scanned += 1;
    }

    let total_indexed: i64 = conn
        .query_row("SELECT COUNT(*) FROM personal_files", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;

    Ok(PersonalScanReport {
        mode: mode.into(),
        zones_scanned,
        files_updated,
        total_indexed,
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PersonalScanReportDto {
    pub mode: String,
    pub zones_scanned: u64,
    pub files_updated: u64,
    pub total_indexed: i64,
}

impl From<PersonalScanReport> for PersonalScanReportDto {
    fn from(r: PersonalScanReport) -> Self {
        Self {
            mode: r.mode,
            zones_scanned: r.zones_scanned,
            files_updated: r.files_updated,
            total_indexed: r.total_indexed,
        }
    }
}

#[derive(Debug, Clone)]
pub struct PersonalScanReport {
    pub mode: String,
    pub zones_scanned: u64,
    pub files_updated: u64,
    pub total_indexed: i64,
}

/// 启动个人数据区 FSEvents 监控（增量实时更新）
pub fn spawn_zone_watchers(city_root: PathBuf) -> Result<(), String> {
    #[cfg(not(target_os = "macos"))]
    {
        let _ = city_root;
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        let home = dirs::home_dir().ok_or_else(|| "无法解析用户主目录".to_string())?;
        for (_zone_id, zone_path) in macos_personal_zones(&home) {
            if !zone_path.is_dir() {
                continue;
            }
            let watch_canon = match zone_path.canonicalize() {
                Ok(p) => p,
                Err(_) => continue,
            };
            let key = watch_canon.to_string_lossy().to_string();
            {
                let mut g = ACTIVE_ZONE_WATCH
                    .lock()
                    .map_err(|_| "内部锁错误".to_string())?;
                if g.contains(&key) {
                    continue;
                }
                g.insert(key);
            }

            let city = city_root.clone();
            let zone_id_owned = infer_zone_id(&watch_canon);
            let mut watcher = notify::recommended_watcher(move |res: Result<notify::Event, notify::Error>| {
                let Ok(event) = res else {
                    return;
                };
                let Ok(c) = db::open_city_db(&city) else {
                    return;
                };
                use notify::EventKind;
                match event.kind {
                    EventKind::Remove(_) => {
                        for p in event.paths {
                            let _ = remove_personal_file(&c, &p);
                        }
                    }
                    _ => {
                        for p in event.paths {
                            if p.is_file() {
                                let _ = upsert_personal_file(&c, &city, &zone_id_owned, &p);
                            }
                        }
                    }
                }
            })
            .map_err(|e| format!("无法创建个人数据区监控: {e}"))?;

            if watcher
                .watch(&watch_canon, RecursiveMode::Recursive)
                .is_err()
            {
                continue;
            }
            ZONE_WATCHERS
                .lock()
                .map_err(|_| "内部锁错误".to_string())?
                .push(watcher);
        }
        Ok(())
    }
}

#[cfg(target_os = "macos")]
fn infer_zone_id(path: &Path) -> String {
    let s = path.to_string_lossy().to_lowercase();
    if s.ends_with("/desktop") {
        "desktop".into()
    } else if s.ends_with("/documents") {
        "documents".into()
    } else if s.ends_with("/downloads") {
        "downloads".into()
    } else if s.ends_with("/pictures") {
        "pictures".into()
    } else if s.ends_with("/music") {
        "music".into()
    } else if s.ends_with("/movies") {
        "movies".into()
    } else if s.contains("/library/application support") {
        "library_app_support".into()
    } else if s.contains("/library/cloudstorage") {
        "library_cloud".into()
    } else if s.contains("/library/mobile documents") {
        "library_mobile_docs".into()
    } else {
        "unknown".into()
    }
}

#[cfg(not(target_os = "macos"))]
fn infer_zone_id(_path: &Path) -> String {
    "unknown".into()
}

/// 清空监控并重建（切换存档根时调用）
pub fn reload_zone_watchers(root: &Path) -> Result<(), String> {
    {
        let mut v = ZONE_WATCHERS
            .lock()
            .map_err(|_| "内部锁错误".to_string())?;
        v.clear();
    }
    {
        let mut g = ACTIVE_ZONE_WATCH
            .lock()
            .map_err(|_| "内部锁错误".to_string())?;
        g.clear();
    }
    spawn_zone_watchers(root.to_path_buf())
}

pub fn personal_scan_stats(conn: &Connection) -> Result<(i64, i64), String> {
    let files: i64 = conn
        .query_row("SELECT COUNT(*) FROM personal_files", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    let zones: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM personal_scan_zones WHERE full_scan_done = 1",
            [],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    Ok((files, zones))
}

/// 应用启动 / 绑定存档根后：后台扫描 + 挂载 FSEvents（仅触发一次 per root）
pub fn ensure_startup_scan(root: &Path) -> Result<(), String> {
    #[cfg(not(target_os = "macos"))]
    {
        let _ = root;
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        let key = root
            .canonicalize()
            .unwrap_or_else(|_| root.to_path_buf())
            .to_string_lossy()
            .to_string();
        {
            let mut g = SCANNING_ROOTS
                .lock()
                .map_err(|_| "内部锁错误".to_string())?;
            if !g.insert(key.clone()) {
                return Ok(());
            }
        }

        reload_zone_watchers(root)?;

        let root_owned = root.to_path_buf();
        std::thread::Builder::new()
            .name("kc-personal-scan".into())
            .spawn(move || {
                let _ = run_personal_scan(&root_owned, false);
            })
            .map_err(|e| format!("无法启动个人数据区扫描线程: {e}"))?;
        Ok(())
    }
}
