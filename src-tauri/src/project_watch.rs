//! 事项/项目文件夹：从个人数据区自动发现 → 监控 → 登记元数据（不复制原件）。
//! 支持文件夹新建、改名路径修复、FSEvents 增量更新。

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use once_cell::sync::Lazy;
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use walkdir::WalkDir;

use crate::{db, personal_data_scan};

static PROJECT_WATCHERS: Mutex<Vec<RecommendedWatcher>> = Mutex::new(Vec::new());
static ZONE_DISCOVERY_WATCHERS: Mutex<Vec<RecommendedWatcher>> = Mutex::new(Vec::new());
static ACTIVE_PROJECT_WATCH: Lazy<Mutex<HashSet<String>>> = Lazy::new(|| Mutex::new(HashSet::new()));
static ACTIVE_ZONE_DISCOVERY: Lazy<Mutex<HashSet<String>>> = Lazy::new(|| Mutex::new(HashSet::new()));
static STARTUP_STARTED: Lazy<Mutex<HashSet<String>>> = Lazy::new(|| Mutex::new(HashSet::new()));

fn now_ts() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AutoRule {
    pub pattern: String,
    pub title: String,
    pub status: String,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AutoRulesConfig {
    #[serde(default = "default_scan_roots")]
    pub scan_roots: Vec<String>,
    #[serde(default)]
    pub rules: Vec<AutoRule>,
}

fn default_scan_roots() -> Vec<String> {
    vec![
        "Desktop".into(),
        "Documents".into(),
        "Downloads".into(),
    ]
}

fn default_rules_config() -> AutoRulesConfig {
    AutoRulesConfig {
        scan_roots: default_scan_roots(),
        rules: vec![
            AutoRule {
                pattern: "*客户项目*".into(),
                title: "客户项目".into(),
                status: "active".into(),
                tags: vec!["客户".into(), "项目".into()],
            },
            AutoRule {
                pattern: "*合同*".into(),
                title: "合同与方案".into(),
                status: "in_progress".into(),
                tags: vec!["合同".into(), "交付".into()],
            },
            AutoRule {
                pattern: "*归档*".into(),
                title: "归档暂存".into(),
                status: "in_progress".into(),
                tags: vec!["归档".into(), "暂存".into()],
            },
        ],
    }
}

pub fn ensure_auto_rules_file(city_root: &Path) -> Result<AutoRulesConfig, String> {
    let path = city_root.join(".city/project_auto_rules.json");
    if path.exists() {
        let raw = fs::read_to_string(&path).map_err(|e| e.to_string())?;
        return serde_json::from_str(&raw).map_err(|e| format!("解析 project_auto_rules.json 失败: {e}"));
    }
    let cfg = default_rules_config();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(
        &path,
        serde_json::to_string_pretty(&cfg).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    Ok(cfg)
}

/// 简单 glob：*关键词* / 前缀* / *后缀
pub fn pattern_matches(pattern: &str, name: &str) -> bool {
    let p = pattern.trim();
    if p.is_empty() {
        return false;
    }
    if p.starts_with('*') && p.ends_with('*') && p.len() > 2 {
        return name.contains(&p[1..p.len() - 1]);
    }
    if let Some(suffix) = p.strip_prefix('*') {
        return name.ends_with(suffix);
    }
    if let Some(prefix) = p.strip_suffix('*') {
        return name.starts_with(prefix);
    }
    name == p
}

fn ext_of(path: &Path) -> String {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_lowercase())
        .unwrap_or_default()
}

fn status_label(status: &str) -> &'static str {
    match status {
        "in_progress" => "办理中",
        "active" => "进行中",
        "completed" => "已完成",
        "archived" => "已归档",
        _ => "进行中",
    }
}

fn make_snippet(title: &str, status: &str, filename: &str) -> String {
    format!(
        "所属事项：{title}；状态：{}；原文件：{filename}",
        status_label(status)
    )
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectDto {
    pub id: String,
    pub folder_path: String,
    pub title: String,
    pub status: String,
    pub status_label: String,
    pub tags: Vec<String>,
    pub discovered_by: String,
    pub file_count: i64,
    pub last_activity_at: i64,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFileDto {
    pub path: String,
    pub project_id: String,
    pub filename: String,
    pub display_title: String,
    pub ext: String,
    pub size_bytes: i64,
    pub modified_at: i64,
    pub snippet: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectStatsDto {
    pub project_count: i64,
    pub active_count: i64,
    pub in_progress_count: i64,
    pub total_files: i64,
}

#[derive(Debug, Clone)]
struct ProjectRow {
    id: String,
    folder_path: String,
    title: String,
    status: String,
    tags_json: String,
    match_pattern: Option<String>,
}

fn load_project(conn: &Connection, id: &str) -> Result<ProjectRow, String> {
    conn.query_row(
        "SELECT id, folder_path, title, status, tags_json, match_pattern FROM projects WHERE id = ?1",
        params![id],
        |r| {
            Ok(ProjectRow {
                id: r.get(0)?,
                folder_path: r.get(1)?,
                title: r.get(2)?,
                status: r.get(3)?,
                tags_json: r.get(4)?,
                match_pattern: r.get(5)?,
            })
        },
    )
    .map_err(|e| e.to_string())
}

fn refresh_project_counts(conn: &Connection, project_id: &str) -> Result<(), String> {
    let count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM project_files WHERE project_id = ?1",
            params![project_id],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    let last: i64 = conn
        .query_row(
            "SELECT COALESCE(MAX(modified_at), 0) FROM project_files WHERE project_id = ?1",
            params![project_id],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    conn.execute(
        "UPDATE projects SET file_count = ?1, last_activity_at = ?2 WHERE id = ?3",
        params![count, last, project_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

fn stored_modified_at(conn: &Connection, path: &str) -> Result<Option<i64>, String> {
    match conn.query_row(
        "SELECT modified_at FROM project_files WHERE path = ?1",
        params![path],
        |r| r.get(0),
    ) {
        Ok(v) => Ok(Some(v)),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

fn upsert_project_file(
    conn: &Connection,
    city_root: &Path,
    project: &ProjectRow,
    file_path: &Path,
) -> Result<bool, String> {
    if personal_data_scan::should_exclude_path(file_path, city_root) {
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
    let filename = file_path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("unknown")
        .to_string();
    let ext = ext_of(file_path);
    let display_title = format!("{} · {}", project.title, filename);
    let snippet = make_snippet(&project.title, &project.status, &filename);
    let scanned = now_ts();
    conn.execute(
        r#"INSERT INTO project_files(path, project_id, filename, display_title, ext, size_bytes, modified_at, scanned_at, snippet)
           VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)
           ON CONFLICT(path) DO UPDATE SET
             project_id = excluded.project_id,
             filename = excluded.filename,
             display_title = excluded.display_title,
             ext = excluded.ext,
             size_bytes = excluded.size_bytes,
             modified_at = excluded.modified_at,
             scanned_at = excluded.scanned_at,
             snippet = excluded.snippet"#,
        params![
            path_str,
            project.id,
            filename,
            display_title,
            ext,
            meta.len() as i64,
            modified,
            scanned,
            snippet
        ],
    )
    .map_err(|e| e.to_string())?;
    refresh_project_counts(conn, &project.id)?;
    Ok(true)
}

fn remove_project_file(conn: &Connection, path: &Path, project_id: &str) -> Result<(), String> {
    let s = path.to_string_lossy().to_string();
    conn.execute("DELETE FROM project_files WHERE path = ?1", params![s])
        .map_err(|e| e.to_string())?;
    refresh_project_counts(conn, project_id)?;
    Ok(())
}

/// 将已登记项目文件移入系统回收站，并清除数据库登记
pub fn delete_project_file_to_trash(conn: &Connection, path: &Path) -> Result<(), String> {
    let path_str = path.to_string_lossy().to_string();
    let project_id: String = conn
        .query_row(
            "SELECT project_id FROM project_files WHERE path = ?1",
            params![path_str],
            |r| r.get(0),
        )
        .map_err(|_| "未在事项文件中登记该路径".to_string())?;
    if path.exists() {
        trash::delete(path).map_err(|e| format!("移入回收站失败: {e}"))?;
    }
    remove_project_file(conn, path, &project_id)
}

/// 将事项文件夹整体移入系统回收站，并清除项目与文件登记
pub fn delete_project_folder_to_trash(conn: &Connection, project_id: &str) -> Result<(), String> {
    let project = load_project(conn, project_id)?;
    let folder = PathBuf::from(&project.folder_path);
    conn.execute("DELETE FROM project_files WHERE project_id = ?1", params![project_id])
        .map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM projects WHERE id = ?1", params![project_id])
        .map_err(|e| e.to_string())?;
    if folder.exists() {
        trash::delete(&folder).map_err(|e| format!("移入回收站失败: {e}"))?;
    }
    Ok(())
}

pub fn scan_project_folder(
    conn: &Connection,
    city_root: &Path,
    project_id: &str,
    full: bool,
) -> Result<u64, String> {
    let project = load_project(conn, project_id)?;
    let folder = PathBuf::from(&project.folder_path);
    if !folder.is_dir() {
        return Ok(0);
    }
    let folder_canon = folder.canonicalize().unwrap_or(folder);
    let mut updated: u64 = 0;
    for entry in WalkDir::new(&folder_canon)
        .follow_links(false)
        .into_iter()
        .filter_entry(|e| {
            if e.file_type().is_dir() {
                if let Some(name) = e.file_name().to_str() {
                    if personal_data_scan::is_skipped_dir_name(name) {
                        return false;
                    }
                }
            }
            true
        })
        .filter_map(|e| e.ok())
    {
        let p = entry.path();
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
        if upsert_project_file(conn, city_root, &project, p)? {
            updated += 1;
        }
    }
    refresh_project_counts(conn, project_id)?;
    Ok(updated)
}

pub fn register_project_folder(
    conn: &Connection,
    city_root: &Path,
    folder: &Path,
    title: &str,
    status: &str,
    tags: &[String],
    discovered_by: &str,
    match_pattern: Option<&str>,
) -> Result<String, String> {
    let canon = folder
        .canonicalize()
        .map_err(|e| format!("文件夹无效: {e}"))?;
    if !canon.is_dir() {
        return Err("必须是已存在的文件夹".into());
    }
    let path_str = canon.to_string_lossy().to_string();
    let existing: Option<String> = conn
        .query_row(
            "SELECT id FROM projects WHERE folder_path = ?1",
            params![path_str],
            |r| r.get(0),
        )
        .ok();
    if let Some(id) = existing {
        conn.execute(
            "UPDATE projects SET title = ?1, status = ?2, tags_json = ?3 WHERE id = ?4",
            params![
                title,
                status,
                serde_json::to_string(tags).map_err(|e| e.to_string())?,
                id
            ],
        )
        .map_err(|e| e.to_string())?;
        return Ok(id);
    }
    let id = uuid::Uuid::new_v4().to_string();
    let ts = now_ts();
    conn.execute(
        r#"INSERT INTO projects(id, folder_path, title, status, tags_json, match_pattern, discovered_by, file_count, last_activity_at, created_at)
           VALUES (?1,?2,?3,?4,?5,?6,?7,0,0,?8)"#,
        params![
            id,
            path_str,
            title,
            status,
            serde_json::to_string(tags).map_err(|e| e.to_string())?,
            match_pattern,
            discovered_by,
            ts
        ],
    )
    .map_err(|e| e.to_string())?;
    let _ = scan_project_folder(conn, city_root, &id, true);
    Ok(id)
}

fn scan_roots_for_home(home: &Path, cfg: &AutoRulesConfig) -> Vec<PathBuf> {
    cfg.scan_roots
        .iter()
        .map(|r| home.join(r))
        .filter(|p| p.is_dir())
        .collect()
}

/// 在个人数据区扫描匹配规则的新文件夹并自动登记
pub fn discover_projects_by_rules(
    conn: &Connection,
    city_root: &Path,
    home: &Path,
    cfg: &AutoRulesConfig,
) -> Result<u64, String> {
    let mut discovered: u64 = 0;
    for root in scan_roots_for_home(home, cfg) {
        let entries = match fs::read_dir(&root) {
            Ok(e) => e,
            Err(_) => continue,
        };
        for entry in entries.filter_map(|e| e.ok()) {
            let path = entry.path();
            if !path.is_dir() {
                continue;
            }
            let name = path
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_string();
            if personal_data_scan::is_skipped_dir_name(&name) {
                continue;
            }
            for rule in &cfg.rules {
                if !pattern_matches(&rule.pattern, &name) {
                    continue;
                }
                let canon = path.canonicalize().unwrap_or(path.clone());
                let path_str = canon.to_string_lossy().to_string();
                let exists: bool = conn
                    .query_row(
                        "SELECT 1 FROM projects WHERE folder_path = ?1",
                        params![path_str],
                        |_| Ok(true),
                    )
                    .unwrap_or(false);
                if exists {
                    break;
                }
                register_project_folder(
                    conn,
                    city_root,
                    &canon,
                    &rule.title,
                    &rule.status,
                    &rule.tags,
                    "auto",
                    Some(&rule.pattern),
                )?;
                discovered += 1;
                break;
            }
            // 二级子目录（如 Documents/项目/客户名）
            if let Ok(sub) = fs::read_dir(&path) {
                for sub_entry in sub.filter_map(|e| e.ok()) {
                    let sub_path = sub_entry.path();
                    if !sub_path.is_dir() {
                        continue;
                    }
                    let sub_name = sub_path
                        .file_name()
                        .and_then(|s| s.to_str())
                        .unwrap_or("")
                        .to_string();
                    for rule in &cfg.rules {
                        if !pattern_matches(&rule.pattern, &sub_name) {
                            continue;
                        }
                        let canon = sub_path.canonicalize().unwrap_or(sub_path.clone());
                        let path_str = canon.to_string_lossy().to_string();
                        let exists: bool = conn
                            .query_row(
                                "SELECT 1 FROM projects WHERE folder_path = ?1",
                                params![path_str],
                                |_| Ok(true),
                            )
                            .unwrap_or(false);
                        if exists {
                            break;
                        }
                        register_project_folder(
                            conn,
                            city_root,
                            &canon,
                            &rule.title,
                            &rule.status,
                            &rule.tags,
                            "auto",
                            Some(&rule.pattern),
                        )?;
                        discovered += 1;
                        break;
                    }
                }
            }
        }
    }
    Ok(discovered)
}

/// 文件夹改名后：按 match_pattern 在个人数据区找新路径并更新
pub fn reconcile_renamed_projects(
    conn: &Connection,
    home: &Path,
    cfg: &AutoRulesConfig,
) -> Result<u64, String> {
    let mut fixed: u64 = 0;
    let mut stmt = conn
        .prepare("SELECT id, folder_path, match_pattern, title FROM projects")
        .map_err(|e| e.to_string())?;
    let rows: Vec<(String, String, Option<String>, String)> = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
        .map_err(|e| e.to_string())?
        .filter_map(|r| r.ok())
        .collect();

    let mut candidates: HashMap<String, PathBuf> = HashMap::new();
    for root in scan_roots_for_home(home, cfg) {
        collect_matching_dirs(&root, cfg, 0, 2, &mut candidates);
    }

    for (id, old_path, pattern, title) in rows {
        if PathBuf::from(&old_path).is_dir() {
            continue;
        }
        let pat = pattern.as_deref().unwrap_or("");
        let mut new_path: Option<PathBuf> = None;
        if !pat.is_empty() {
            for (name, path) in &candidates {
                if pattern_matches(pat, name) {
                    new_path = Some(path.clone());
                    break;
                }
            }
        }
        if new_path.is_none() {
            for (_, path) in &candidates {
                if path.file_name().and_then(|s| s.to_str()) == Some(title.as_str()) {
                    new_path = Some(path.clone());
                    break;
                }
            }
        }
        if let Some(np) = new_path {
            let new_str = np.to_string_lossy().to_string();
            if new_str != old_path {
                conn.execute(
                    "UPDATE projects SET folder_path = ?1 WHERE id = ?2",
                    params![new_str, id],
                )
                .map_err(|e| e.to_string())?;
                conn.execute(
                    "UPDATE project_files SET display_title = REPLACE(display_title, ?1, ?2) WHERE project_id = ?3",
                    params![
                        format!("{} ·", title),
                        format!("{} ·", title),
                        id
                    ],
                )
                .ok();
                fixed += 1;
            }
        }
    }
    Ok(fixed)
}

fn collect_matching_dirs(
    dir: &Path,
    cfg: &AutoRulesConfig,
    depth: u32,
    max_depth: u32,
    out: &mut HashMap<String, PathBuf>,
) {
    if depth > max_depth {
        return;
    }
    let entries = match fs::read_dir(dir) {
        Ok(e) => e,
        Err(_) => return,
    };
    for entry in entries.filter_map(|e| e.ok()) {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let name = path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_string();
        if personal_data_scan::is_skipped_dir_name(&name) {
            continue;
        }
        for rule in &cfg.rules {
            if pattern_matches(&rule.pattern, &name) {
                out.insert(name.clone(), path.canonicalize().unwrap_or(path.clone()));
                break;
            }
        }
        collect_matching_dirs(&path, cfg, depth + 1, max_depth, out);
    }
}

pub fn list_projects(conn: &Connection) -> Result<Vec<ProjectDto>, String> {
    let mut stmt = conn
        .prepare(
            r#"SELECT id, folder_path, title, status, tags_json, discovered_by, file_count, last_activity_at, created_at
               FROM projects ORDER BY last_activity_at DESC, created_at DESC"#,
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            let status: String = r.get(3)?;
            let tags_str: String = r.get(4)?;
            let tags: Vec<String> =
                serde_json::from_str(&tags_str).unwrap_or_else(|_| Vec::new());
            Ok(ProjectDto {
                id: r.get(0)?,
                folder_path: r.get(1)?,
                title: r.get(2)?,
                status: status.clone(),
                status_label: status_label(&status).to_string(),
                tags,
                discovered_by: r.get(5)?,
                file_count: r.get(6)?,
                last_activity_at: r.get(7)?,
                created_at: r.get(8)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())
}

pub fn list_project_files(
    conn: &Connection,
    project_id: &str,
    limit: i64,
) -> Result<Vec<ProjectFileDto>, String> {
    let mut stmt = conn
        .prepare(
            r#"SELECT path, project_id, filename, display_title, ext, size_bytes, modified_at, snippet
               FROM project_files WHERE project_id = ?1 ORDER BY modified_at DESC LIMIT ?2"#,
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![project_id, limit], |r| {
            Ok(ProjectFileDto {
                path: r.get(0)?,
                project_id: r.get(1)?,
                filename: r.get(2)?,
                display_title: r.get(3)?,
                ext: r.get(4)?,
                size_bytes: r.get(5)?,
                modified_at: r.get(6)?,
                snippet: r.get(7)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())
}

pub fn update_project_status(conn: &Connection, project_id: &str, status: &str) -> Result<(), String> {
    conn.execute(
        "UPDATE projects SET status = ?1 WHERE id = ?2",
        params![status, project_id],
    )
    .map_err(|e| e.to_string())?;
    let project = load_project(conn, project_id)?;
    let mut stmt = conn
        .prepare("SELECT path, filename FROM project_files WHERE project_id = ?1")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![project_id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
        .map_err(|e| e.to_string())?;
    for row in rows.flatten() {
        let (path, filename) = row;
        let snippet = make_snippet(&project.title, status, &filename);
        conn.execute(
            "UPDATE project_files SET snippet = ?1 WHERE path = ?2",
            params![snippet, path],
        )
        .ok();
    }
    Ok(())
}

pub fn project_stats(conn: &Connection) -> Result<ProjectStatsDto, String> {
    let project_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM projects", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    let active_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM projects WHERE status IN ('active', 'in_progress')",
            [],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    let in_progress_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM projects WHERE status = 'in_progress'",
            [],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    let total_files: i64 = conn
        .query_row("SELECT COUNT(*) FROM project_files", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    Ok(ProjectStatsDto {
        project_count,
        active_count,
        in_progress_count,
        total_files,
    })
}

pub fn search_project_files(conn: &Connection, query: &str, limit: i64) -> Result<Vec<ProjectFileDto>, String> {
    let q = format!("%{}%", query.trim().to_lowercase());
    let mut stmt = conn
        .prepare(
            r#"SELECT pf.path, pf.project_id, pf.filename, pf.display_title, pf.ext, pf.size_bytes, pf.modified_at, pf.snippet
               FROM project_files pf
               JOIN projects p ON p.id = pf.project_id
               WHERE lower(pf.display_title) LIKE ?1 OR lower(pf.filename) LIKE ?1
                  OR lower(pf.snippet) LIKE ?1 OR lower(p.title) LIKE ?1 OR lower(p.tags_json) LIKE ?1
               ORDER BY pf.modified_at DESC LIMIT ?2"#,
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![q, limit], |r| {
            Ok(ProjectFileDto {
                path: r.get(0)?,
                project_id: r.get(1)?,
                filename: r.get(2)?,
                display_title: r.get(3)?,
                ext: r.get(4)?,
                size_bytes: r.get(5)?,
                modified_at: r.get(6)?,
                snippet: r.get(7)?,
            })
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())
}

fn spawn_project_watcher(city_root: PathBuf, project_id: String, folder_path: PathBuf) -> Result<(), String> {
    let watch_canon = folder_path
        .canonicalize()
        .map_err(|e| format!("监控目录无效: {e}"))?;
    let key = watch_canon.to_string_lossy().to_string();
    {
        let mut g = ACTIVE_PROJECT_WATCH
            .lock()
            .map_err(|_| "内部锁错误".to_string())?;
        if g.contains(&key) {
            return Ok(());
        }
        g.insert(key);
    }

    let city = city_root.clone();
    let pid = project_id.clone();
    let mut watcher = notify::recommended_watcher(move |res: Result<notify::Event, notify::Error>| {
        let Ok(event) = res else {
            return;
        };
        let Ok(c) = db::open_city_db(&city) else {
            return;
        };
        let Ok(project) = load_project(&c, &pid) else {
            return;
        };
        use notify::EventKind;
        match event.kind {
            EventKind::Remove(_) => {
                for p in event.paths {
                    let _ = remove_project_file(&c, &p, &pid);
                }
            }
            _ => {
                for p in event.paths {
                    if p.is_file() {
                        let _ = upsert_project_file(&c, &city, &project, &p);
                    }
                }
            }
        }
    })
    .map_err(|e| format!("无法创建项目监控: {e}"))?;

    watcher
        .watch(&watch_canon, RecursiveMode::Recursive)
        .map_err(|e| format!("项目 watch 失败: {e}"))?;

    PROJECT_WATCHERS
        .lock()
        .map_err(|_| "内部锁错误".to_string())?
        .push(watcher);
    Ok(())
}

/// 监控 Desktop/Documents/Downloads，新建文件夹时触发自动发现
fn spawn_zone_discovery_watchers(city_root: PathBuf, home: PathBuf, cfg: AutoRulesConfig) -> Result<(), String> {
    for root_name in &cfg.scan_roots {
        let zone = home.join(root_name);
        if !zone.is_dir() {
            continue;
        }
        let watch_canon = match zone.canonicalize() {
            Ok(p) => p,
            Err(_) => continue,
        };
        let key = watch_canon.to_string_lossy().to_string();
        {
            let mut g = ACTIVE_ZONE_DISCOVERY
                .lock()
                .map_err(|_| "内部锁错误".to_string())?;
            if g.contains(&key) {
                continue;
            }
            g.insert(key);
        }
        let city = city_root.clone();
        let home_c = home.clone();
        let cfg_c = cfg.clone();
        let mut watcher = notify::recommended_watcher(move |res: Result<notify::Event, notify::Error>| {
            let Ok(_event) = res else {
                return;
            };
            if let Ok(c) = db::open_city_db(&city) {
                let _ = discover_projects_by_rules(&c, &city, &home_c, &cfg_c);
            }
        })
        .map_err(|e| format!("无法创建个人区发现监控: {e}"))?;
        if watcher.watch(&watch_canon, RecursiveMode::NonRecursive).is_err() {
            continue;
        }
        ZONE_DISCOVERY_WATCHERS
            .lock()
            .map_err(|_| "内部锁错误".to_string())?
            .push(watcher);
    }
    Ok(())
}

pub fn reload_all_watchers(city_root: &Path) -> Result<(), String> {
    {
        let mut v = PROJECT_WATCHERS
            .lock()
            .map_err(|_| "内部锁错误".to_string())?;
        v.clear();
    }
    {
        let mut g = ACTIVE_PROJECT_WATCH
            .lock()
            .map_err(|_| "内部锁错误".to_string())?;
        g.clear();
    }
    {
        let mut v = ZONE_DISCOVERY_WATCHERS
            .lock()
            .map_err(|_| "内部锁错误".to_string())?;
        v.clear();
    }
    {
        let mut g = ACTIVE_ZONE_DISCOVERY
            .lock()
            .map_err(|_| "内部锁错误".to_string())?;
        g.clear();
    }

    let home = dirs::home_dir().ok_or_else(|| "无法解析用户主目录".to_string())?;
    let cfg = ensure_auto_rules_file(city_root)?;
    let conn = db::open_city_db(city_root)?;
    let projects: Vec<(String, String)> = conn
        .prepare("SELECT id, folder_path FROM projects")
        .map_err(|e| e.to_string())?
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
        .map_err(|e| e.to_string())?
        .filter_map(|r| r.ok())
        .collect();
    drop(conn);

    let root_owned = city_root.to_path_buf();
    for (id, path) in projects {
        let pb = PathBuf::from(path);
        if pb.is_dir() {
            let _ = spawn_project_watcher(root_owned.clone(), id, pb);
        }
    }
    spawn_zone_discovery_watchers(root_owned, home, cfg)
}

fn run_startup_pipeline(city_root: &Path) -> Result<(), String> {
    let home = dirs::home_dir().ok_or_else(|| "无法解析用户主目录".to_string())?;
    let cfg = ensure_auto_rules_file(city_root)?;
    let conn = db::open_city_db(city_root)?;
    let _ = reconcile_renamed_projects(&conn, &home, &cfg);
    let _ = discover_projects_by_rules(&conn, city_root, &home, &cfg);
    drop(conn);

    reload_all_watchers(city_root)?;

    let root_owned = city_root.to_path_buf();
    std::thread::Builder::new()
        .name("kc-project-scan".into())
        .spawn(move || {
            if let Ok(c) = db::open_city_db(&root_owned) {
                if let Ok(mut stmt) = c.prepare("SELECT id FROM projects") {
                    if let Ok(ids) = stmt.query_map([], |r| r.get::<_, String>(0)) {
                        for id in ids.filter_map(|x| x.ok()) {
                            let _ = scan_project_folder(&c, &root_owned, &id, false);
                        }
                    }
                }
            }
        })
        .ok();
    Ok(())
}

/// 应用启动 / 绑定存档根后：个人数据区发现 + 监控 + 增量扫
pub fn ensure_startup(root: &Path) -> Result<(), String> {
    let key = root
        .canonicalize()
        .unwrap_or_else(|_| root.to_path_buf())
        .to_string_lossy()
        .to_string();
    {
        let mut g = STARTUP_STARTED
            .lock()
            .map_err(|_| "内部锁错误".to_string())?;
        if !g.insert(key) {
            return Ok(());
        }
    }
    run_startup_pipeline(root)
}
