//! Tauri IPC：前端通过 invoke 调用， Rust 侧直连本地 FS + SQLite

use std::fs;
use std::path::PathBuf;

use rusqlite::params;
use serde::Serialize;
use tauri::State;

use crate::{db, deepseek, ingest, maintenance, personal_data_scan, photo_index, project_watch, state, zip_pack, zhulong_memory};
use state::AppState;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildingDto {
    pub id: String,
    pub district_id: String,
    pub district_name: String,
    pub title: String,
    pub material_id: String,
    pub starlight: f64,
    pub initial_heat: f64,
    pub building_level: i64,
    pub tags: Vec<String>,
    pub snippet: Option<String>,
    pub pos_x: f64,
    pub pos_z: f64,
    pub created_at: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EdgeDto {
    pub id: String,
    pub from_building: String,
    pub to_building: String,
    pub edge_type: String,
    pub is_golden: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFileHitDto {
    pub path: String,
    pub display_title: String,
    pub project_id: String,
    pub snippet: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchAssistDto {
    pub expanded: Vec<String>,
    pub zhulong_hint: String,
    pub hits: Vec<BuildingDto>,
    pub project_hits: Vec<ProjectFileHitDto>,
}

fn root_required(state: &AppState) -> Result<PathBuf, String> {
    state.get_root().ok_or_else(|| "请先选择 KnowledgeCity 根目录".to_string())
}

/// 默认路径：~/KnowledgeCity（若不存在则返回字符串仍可由前端创建）
#[tauri::command]
pub fn suggest_city_root() -> Result<String, String> {
    let home = dirs::home_dir().ok_or_else(|| "无法解析用户主目录".to_string())?;
    Ok(home.join("KnowledgeCity").to_string_lossy().to_string())
}

#[tauri::command]
pub fn get_city_root(state: State<AppState>) -> Option<String> {
    state.get_root().map(|p| p.to_string_lossy().to_string())
}

fn map_bind_io_err(e: std::io::Error) -> String {
    use std::io::ErrorKind;
    match e.kind() {
        ErrorKind::ReadOnlyFilesystem => {
            "所选目录位于只读卷（例如 .app 包内、只读磁盘镜像、部分网络盘），无法写入。请在「访达」里选本机可写位置并新建文件夹（推荐：用户文件夹下的 KnowledgeCity，如文稿/桌面下自建空文件夹后再选它）。".to_string()
        }
        ErrorKind::PermissionDenied => format!("没有写入权限：{e}"),
        _ => format!("目录创建或初始化失败：{e}"),
    }
}

#[tauri::command]
pub fn set_city_root(state: State<AppState>, path: String) -> Result<(), String> {
    let pb = PathBuf::from(path.trim());
    std::fs::create_dir_all(&pb).map_err(map_bind_io_err)?;
    state.set_root(pb)?;
    let root = root_required(&*state)?;
    state::ensure_layout(&root)?;
    db::open_city_db(&root)?;
    // 切换存档后重建文件监控（避免仍监听旧盘路径）
    photo_index::cold_reload_watchers(&root)?;
    personal_data_scan::ensure_startup_scan(&root)?;
    project_watch::ensure_startup(&root)?;
    Ok(())
}

#[tauri::command]
pub fn import_paths(state: State<AppState>, paths: Vec<String>) -> Result<Vec<String>, String> {
    let root = root_required(&*state)?;
    let mut ids = Vec::new();
    for p in paths {
        let pb = PathBuf::from(p);
        let id = ingest::import_file_at(&root, &pb)?;
        ids.push(id);
    }
    if !ids.is_empty() {
        let conn = db::open_city_db(&root)?;
        let n = ids.len() as f64;
        let _ = zhulong_memory::add_growth_xp(&conn, 3.0 * n, "文件入库");
    }
    Ok(ids)
}

#[tauri::command]
pub fn list_buildings(state: State<AppState>) -> Result<Vec<BuildingDto>, String> {
    let root = root_required(&*state)?;
    let conn = db::open_city_db(&root)?;
    let mut stmt = conn
        .prepare(
            r#"SELECT id, district_id, district_name, title, material_id,
        starlight, initial_heat, COALESCE(building_level, 3), tags, snippet, pos_x, pos_z, created_at
        FROM buildings ORDER BY created_at DESC"#,
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            let tags_str: String = r.get(8)?;
            let tags: Vec<String> =
                serde_json::from_str(&tags_str).unwrap_or_else(|_| Vec::new());
            Ok(BuildingDto {
                id: r.get(0)?,
                district_id: r.get(1)?,
                district_name: r.get(2)?,
                title: r.get(3)?,
                material_id: r.get(4)?,
                starlight: r.get(5)?,
                initial_heat: r.get(6)?,
                building_level: r.get(7)?,
                tags,
                snippet: r.get(9)?,
                pos_x: r.get(10)?,
                pos_z: r.get(11)?,
                created_at: r.get(12)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

#[tauri::command]
pub fn list_edges(state: State<AppState>) -> Result<Vec<EdgeDto>, String> {
    let root = root_required(&*state)?;
    let conn = db::open_city_db(&root)?;
    let mut stmt = conn
        .prepare(
            "SELECT id, from_building, to_building, edge_type, is_golden FROM edges ORDER BY created_at DESC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(EdgeDto {
                id: r.get(0)?,
                from_building: r.get(1)?,
                to_building: r.get(2)?,
                edge_type: r.get(3)?,
                is_golden: r.get::<_, i64>(4)? != 0,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

#[tauri::command]
pub fn add_citation_edge(state: State<AppState>, from_id: String, to_id: String) -> Result<(), String> {
    let root = root_required(&*state)?;
    let conn = db::open_city_db(&root)?;
    let eid = uuid::Uuid::new_v4().to_string();
    let now = chrono::Utc::now().timestamp();
    conn.execute(
        r#"INSERT INTO edges(id, from_building, to_building, edge_type, is_golden, created_at)
      VALUES (?1, ?2, ?3, 'manual_citation', 1, ?4)"#,
        params![eid, from_id, to_id, now],
    )
    .map_err(|e| e.to_string())?;
    conn.execute(
        "UPDATE buildings SET starlight = starlight + 1.0 WHERE id = ?1",
        params![to_id],
    )
    .map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO star_events(building_id, delta, reason, created_at) VALUES (?1, 1.0, 'citation', ?2)",
        params![to_id, now],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

fn expand_query(raw: &str) -> Vec<String> {
    let t = raw.trim();
    if t.is_empty() {
        return Vec::new();
    }
    let mut bag = Vec::new();
    bag.push(t.to_string());
    let lower = t.to_lowercase();
    let syn: &[(&str, &[&str])] = &[
        ("transformer", &["注意力", "attention"]),
        ("笔记", &["备忘录", "draft"]),
        ("pdf", &["文书"]),
    ];
    for (k, vals) in syn {
        if lower.contains(k) {
            for v in *vals {
                bag.push((*v).to_string());
            }
        }
    }
    for part in t.split(|c: char| matches!(c, ' ' | ',' | '，' | '、')) {
        if part.len() > 1 {
            bag.push(part.to_string());
        }
    }
    bag.sort();
    bag.dedup();
    bag
}

fn fts_clause(expanded: &[String]) -> Option<String> {
    let parts: Vec<String> = expanded
        .iter()
        .filter_map(|s| {
            let cleaned: String = s
                .chars()
                .filter(|c| !matches!(c, '"' | '\'' | '*' | ':' | '(' | ')' | '{'))
                .collect();
            let t = cleaned.trim();
            if t.is_empty() {
                None
            } else {
                Some(format!("\"{}\"", t.replace('"', " ")))
            }
        })
        .collect();
    if parts.is_empty() {
        return None;
    }
    Some(parts.join(" OR "))
}

/// 按文件名 / 标题 / 摘要 / 标签模糊匹配（FTS 无命中时的回退）
fn search_buildings_by_metadata(
    conn: &rusqlite::Connection,
    query: &str,
    expanded: &[String],
) -> Result<Vec<BuildingDto>, rusqlite::Error> {
    let needles: Vec<String> = {
        let mut v: Vec<String> = expanded
            .iter()
            .map(|s| s.trim().to_lowercase())
            .filter(|s| !s.is_empty())
            .collect();
        let raw = query.trim().to_lowercase();
        if !raw.is_empty() && !v.iter().any(|n| n == &raw) {
            v.insert(0, raw);
        }
        v
    };
    if needles.is_empty() {
        return Ok(Vec::new());
    }

    let mut clauses = Vec::new();
    let mut params: Vec<String> = Vec::new();
    for n in &needles {
        let pat = format!("%{n}%");
        clauses.push(
            "(lower(title) LIKE ? OR lower(COALESCE(source_filename,'')) LIKE ? \
             OR lower(COALESCE(snippet,'')) LIKE ? OR lower(tags) LIKE ?)",
        );
        params.push(pat.clone());
        params.push(pat.clone());
        params.push(pat.clone());
        params.push(pat);
    }
    let where_sql = clauses.join(" OR ");
    let sql = format!(
        r#"SELECT id, district_id, district_name, title, material_id,
          starlight, initial_heat, COALESCE(building_level, 3), tags, snippet, pos_x, pos_z, created_at
          FROM buildings WHERE {where_sql}
          ORDER BY created_at DESC LIMIT 80"#
    );

    let mut stmt = conn.prepare(&sql)?;
    let p: Vec<&dyn rusqlite::ToSql> = params.iter().map(|s| s as &dyn rusqlite::ToSql).collect();
    let rows = stmt.query_map(p.as_slice(), |r| {
        let tags_str: String = r.get(8)?;
        let tags: Vec<String> = serde_json::from_str(&tags_str).unwrap_or_else(|_| Vec::new());
        Ok(BuildingDto {
            id: r.get(0)?,
            district_id: r.get(1)?,
            district_name: r.get(2)?,
            title: r.get(3)?,
            material_id: r.get(4)?,
            starlight: r.get(5)?,
            initial_heat: r.get(6)?,
            building_level: r.get(7)?,
            tags,
            snippet: r.get(9)?,
            pos_x: r.get(10)?,
            pos_z: r.get(11)?,
            created_at: r.get(12)?,
        })
    })?;
    let mut hits = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for row in rows {
        if let Ok(b) = row {
            if seen.insert(b.id.clone()) {
                hits.push(b);
            }
        }
    }
    Ok(hits)
}

fn fetch_building_dto(conn: &rusqlite::Connection, bid: &str) -> Option<BuildingDto> {
    let mut stmt = conn
        .prepare(
            r#"SELECT id, district_id, district_name, title, material_id,
          starlight, initial_heat, COALESCE(building_level, 3), tags, snippet, pos_x, pos_z, created_at
          FROM buildings WHERE id = ?1"#,
        )
        .ok()?;
    stmt.query_row(params![bid], |r| {
        let tags_str: String = r.get(8)?;
        let tags: Vec<String> = serde_json::from_str(&tags_str).unwrap_or_else(|_| Vec::new());
        Ok(BuildingDto {
            id: r.get(0)?,
            district_id: r.get(1)?,
            district_name: r.get(2)?,
            title: r.get(3)?,
            material_id: r.get(4)?,
            starlight: r.get(5)?,
            initial_heat: r.get(6)?,
            building_level: r.get(7)?,
            tags,
            snippet: r.get(9)?,
            pos_x: r.get(10)?,
            pos_z: r.get(11)?,
            created_at: r.get(12)?,
        })
    })
    .ok()
}

#[tauri::command]
pub fn search_assist(state: State<AppState>, query: String) -> Result<SearchAssistDto, String> {
    let root = root_required(&*state)?;
    let conn = db::open_city_db(&root)?;
    if !query.trim().is_empty() {
        let _ = zhulong_memory::log_search_query(&conn, &query);
    }
    let expanded = expand_query(&query);
    let q_trim = query.trim();

    if q_trim.is_empty() {
        return Ok(SearchAssistDto {
            expanded,
            zhulong_hint: "小烛龙：给我一个词，我会并联联想。".into(),
            hits: vec![],
            project_hits: vec![],
        });
    }

    let mut hits = Vec::new();
    let mut used_fallback = false;

    if let Some(clause) = fts_clause(&expanded) {
        let sql = format!(
            "SELECT DISTINCT building_id FROM chunk_fts WHERE chunk_fts MATCH '{clause}' ORDER BY rank LIMIT 80"
        );
        if let Ok(mut stmt) = conn.prepare(&sql) {
            if let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) {
                for bid in rows.filter_map(|x| x.ok()) {
                    if let Some(b) = fetch_building_dto(&conn, &bid) {
                        hits.push(b);
                    }
                }
            }
        }
    }

    if hits.is_empty() {
        used_fallback = true;
        hits = search_buildings_by_metadata(&conn, q_trim, &expanded).map_err(|e| e.to_string())?;
    }

    let project_hits: Vec<ProjectFileHitDto> = project_watch::search_project_files(&conn, q_trim, 40)?
        .into_iter()
        .map(|f| ProjectFileHitDto {
            path: f.path,
            display_title: f.display_title,
            project_id: f.project_id,
            snippet: f.snippet,
        })
        .collect();

    let zhulong_hint = if hits.is_empty() && project_hits.is_empty() {
        "小烛龙：未命中。可搜事项名（如「客户项目」「合同」）或文件名；PDF/Word 正文尚未抽取。".into()
    } else if hits.is_empty() && !project_hits.is_empty() {
        format!(
            "小烛龙：在事项文件夹里找到 {} 个相关文件（不复制原件，仅登记路径）。",
            project_hits.len()
        )
    } else if used_fallback {
        format!(
            "小烛龙：正文索引无匹配，已按文件名/标题找到 {} 座建筑{}。",
            hits.len(),
            if project_hits.is_empty() {
                String::new()
            } else {
                format!("；事项文件 {} 个", project_hits.len())
            }
        )
    } else if expanded.len() > 1 {
        format!(
            "小烛龙：正文命中 {} 条{}；并联了 {}。",
            hits.len(),
            if project_hits.is_empty() {
                String::new()
            } else {
                format!("，事项文件 {} 个", project_hits.len())
            },
            expanded.iter().take(6).cloned().collect::<Vec<_>>().join(" · ")
        )
    } else {
        format!(
            "小烛龙：正文命中 {} 条{}。",
            hits.len(),
            if project_hits.is_empty() {
                String::new()
            } else {
                format!("，事项文件 {} 个", project_hits.len())
            }
        )
    };

    if !hits.is_empty() || !project_hits.is_empty() {
        let _ = zhulong_memory::add_growth_xp(&conn, 1.0, "检索命中");
    }

    Ok(SearchAssistDto {
        expanded,
        zhulong_hint,
        hits,
        project_hits,
    })
}

#[tauri::command]
pub fn run_maintenance_now(state: State<AppState>) -> Result<String, String> {
    maintenance_inner(&state)
}

pub(crate) fn maintenance_inner(state: &AppState) -> Result<String, String> {
    let root = root_required(state)?;
    zhulong_memory::ensure_zhulong_layout(&root)?;
    let conn = db::open_city_db(&root)?;
    let n = maintenance::decay_starlight(&conn).map_err(|e| e.to_string())?;
    let mem = zhulong_memory::run_memory_maintenance(&root, &conn)?;
    let detail = format!("星光衰减完成，影响行约 {n}（乘法因子 exp(-0.03)）；{mem}");
    maintenance::log_maintenance(&conn, &detail).map_err(|e| e.to_string())?;
    Ok(detail)
}

#[tauri::command]
pub fn export_city_zip(state: State<AppState>, dest_path: String) -> Result<(), String> {
    let root = root_required(&*state)?;
    let zip_path = PathBuf::from(dest_path.trim());
    zip_pack::export_zip(&root, &zip_path)?;
    Ok(())
}

#[tauri::command]
pub fn get_building_detail(state: State<AppState>, id: String) -> Result<serde_json::Value, String> {
    let root = root_required(&*state)?;
    let dir = root.join("buildings").join(&id);
    let meta_raw = fs::read_to_string(dir.join("meta.json")).map_err(|e| e.to_string())?;
    let meta: serde_json::Value =
        serde_json::from_str(&meta_raw).map_err(|e| e.to_string())?;
    let note = fs::read_to_string(dir.join("note.md")).unwrap_or_default();
    let original_path = resolve_building_blob_path(&root, &id, &meta)?;
    Ok(serde_json::json!({
        "meta": meta,
        "note": note,
        "originalPath": original_path,
    }))
}

/// 返回 blob 绝对路径（供前端 convertFileSrc / 系统打开）；无文件则为 null
fn resolve_building_blob_path(
    root: &std::path::Path,
    building_id: &str,
    meta: &serde_json::Value,
) -> Result<Option<String>, String> {
    let rel = match meta.get("blob_rel_path").and_then(|v| v.as_str()) {
        Some(s) if !s.is_empty() => s,
        _ => return Ok(None),
    };
    let root_canon = root.canonicalize().map_err(|e| format!("存档根无效: {e}"))?;
    let dir = root_canon.join("buildings").join(building_id);
    let path = dir.join(rel);
    let path = match path.canonicalize() {
        Ok(p) => p,
        Err(_) => return Ok(None),
    };
    let prefix = root_canon.join("buildings");
    let prefix = prefix.canonicalize().map_err(|e| e.to_string())?;
    if !path.starts_with(&prefix) {
        return Err("路径越权".into());
    }
    Ok(Some(path.to_string_lossy().to_string()))
}

/// 将路径移入系统回收站（文件不存在则跳过）
fn move_to_system_trash(path: &std::path::Path) -> Result<(), String> {
    if !path.exists() {
        return Ok(());
    }
    trash::delete(path).map_err(|e| format!("移入回收站失败: {e}"))
}

/// 删除建筑前，将 blob 原件或 note.md 移入回收站
fn trash_building_primary_file(root: &std::path::Path, id: &str) -> Result<(), String> {
    let dir = root.join("buildings").join(id);
    if !dir.exists() {
        return Ok(());
    }
    let meta_path = dir.join("meta.json");
    if meta_path.exists() {
        if let Ok(meta_raw) = fs::read_to_string(&meta_path) {
            if let Ok(meta) = serde_json::from_str::<serde_json::Value>(&meta_raw) {
                if let Ok(Some(blob_path)) = resolve_building_blob_path(root, id, &meta) {
                    return move_to_system_trash(std::path::Path::new(&blob_path));
                }
            }
        }
    }
    move_to_system_trash(&dir.join("note.md"))
}

/// 用系统默认应用打开该建筑的 blob 原件（PDF / 电子书等）
#[tauri::command]
pub fn open_building_blob(state: State<AppState>, id: String) -> Result<(), String> {
    let root = root_required(&*state)?;
    let dir = root.join("buildings").join(&id);
    let meta_raw = fs::read_to_string(dir.join("meta.json")).map_err(|e| e.to_string())?;
    let meta: serde_json::Value =
        serde_json::from_str(&meta_raw).map_err(|e| e.to_string())?;
    let Some(p) = resolve_building_blob_path(&root, &id, &meta)? else {
        return Err("该建筑没有可打开的原始文件".into());
    };
    open_path_with_system(&p)
}

/// 打开已登记的事项文件夹内原件（系统默认应用）
#[tauri::command]
pub fn open_project_file(state: State<AppState>, path: String) -> Result<(), String> {
    let root = root_required(&*state)?;
    let conn = db::open_city_db(&root)?;
    let p = path.trim();
    let exists: bool = conn
        .query_row(
            "SELECT 1 FROM project_files WHERE path = ?1",
            params![p],
            |_| Ok(true),
        )
        .unwrap_or(false);
    if !exists {
        return Err("该路径未在事项文件夹中登记".into());
    }
    open_path_with_system(p)
}

fn open_path_with_system(path: &str) -> Result<(), String> {
    let pb = std::path::Path::new(path);
    if !pb.is_file() {
        return Err("不是可打开的普通文件".into());
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(pb)
            .status()
            .map_err(|e| format!("打开失败: {e}"))?;
        return Ok(());
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", ""])
            .arg(pb)
            .status()
            .map_err(|e| format!("打开失败: {e}"))?;
        return Ok(());
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        std::process::Command::new("xdg-open")
            .arg(pb)
            .status()
            .map_err(|e| format!("打开失败: {e}"))?;
        return Ok(());
    }
}

#[tauri::command]
pub fn delete_building(state: State<AppState>, id: String) -> Result<(), String> {
    let root = root_required(&*state)?;
    trash_building_primary_file(&root, &id)?;
    let conn = db::open_city_db(&root)?;
    conn.execute("DELETE FROM chunk_fts WHERE building_id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM chunks WHERE building_id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM embeddings WHERE building_id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    conn.execute(
        "DELETE FROM edges WHERE from_building = ?1 OR to_building = ?1",
        params![id],
    )
    .map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM buildings WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    let dir = root.join("buildings").join(&id);
    if dir.exists() {
        fs::remove_dir_all(&dir).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// 将已登记的事项文件移入系统回收站
#[tauri::command]
pub fn delete_project_file_to_trash(state: State<AppState>, path: String) -> Result<(), String> {
    let root = root_required(&*state)?;
    let conn = db::open_city_db(&root)?;
    let pb = PathBuf::from(path.trim());
    project_watch::delete_project_file_to_trash(&conn, &pb)
}

/// 将事项文件夹整体移入系统回收站
#[tauri::command]
pub fn delete_project_to_trash(state: State<AppState>, project_id: String) -> Result<(), String> {
    let root = root_required(&*state)?;
    let conn = db::open_city_db(&root)?;
    project_watch::delete_project_folder_to_trash(&conn, project_id.trim())
}

#[tauri::command]
pub fn create_note_building(state: State<AppState>, title: String, md_body: String) -> Result<String, String> {
    let root = root_required(&*state)?;
    state::ensure_layout(&root)?;
    let conn = db::open_city_db(&root)?;
    let filename = format!("{}.md", title.trim().replace('/', "_"));
    let snippet_for_class: String = md_body.chars().take(500).collect();
    let (district_id, district_name, material_id) =
        crate::dispatch::classify_file(&filename, &snippet_for_class);
    let building_level = crate::dispatch::building_level(md_body.len() as u64);
    let slot = db::next_slot(&conn, district_id).map_err(|e| e.to_string())?;
    let (ax, az) = crate::dispatch::district_anchor(district_id);
    let (ox, oz) = crate::dispatch::slot_offset(slot);
    let pos_x = ax + ox;
    let pos_z = az + oz;

    let id = uuid::Uuid::new_v4().to_string();
    let building_dir = root.join("buildings").join(&id);
    fs::create_dir_all(building_dir.join("blob")).map_err(|e| e.to_string())?;
    fs::write(building_dir.join("note.md"), &md_body).map_err(|e| e.to_string())?;

    let meta = serde_json::json!({
      "id": id,
      "title": title,
      "district_id": district_id,
      "district_name": district_name,
      "material_id": material_id,
      "building_level": building_level,
      "initial_heat": 0.9_f64,
      "starlight": 0.0_f64,
      "tags": ["笔记", district_name],
      "blob_rel_path": null,
      "position": [pos_x, pos_z],
      "created_at": chrono::Utc::now().to_rfc3339(),
    });
    fs::write(
        building_dir.join("meta.json"),
        serde_json::to_string_pretty(&meta).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;

    let now = chrono::Utc::now().timestamp();
    let tags_json = serde_json::to_string(&vec!["笔记".to_string(), district_name.to_string()])
        .map_err(|e| e.to_string())?;
    let snippet: String = md_body.chars().take(180).collect();

    conn.execute(
        r#"INSERT INTO buildings (
      id, district_id, district_name, title, material_id,
      starlight, initial_heat, building_level, tags, source_filename, snippet, note_preview,
      blob_rel_path, pos_x, pos_z, created_at, last_open_at
    ) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17)"#,
        params![
            id,
            district_id,
            district_name,
            title,
            material_id,
            0.0_f64,
            0.9_f64,
            building_level,
            tags_json,
            filename,
            snippet.clone(),
            snippet.clone(),
            Option::<String>::None,
            pos_x as f64,
            pos_z as f64,
            now,
            Option::<i64>::None,
        ],
    )
    .map_err(|e| e.to_string())?;

    conn.execute(
        "INSERT INTO chunks(building_id, ord, body) VALUES (?1, 0, ?2)",
        params![id, md_body],
    )
    .map_err(|e| e.to_string())?;
    let chunk_rowid = conn.last_insert_rowid();
    conn.execute(
        "INSERT INTO chunk_fts(rowid, building_id, body) VALUES (?1, ?2, ?3)",
        params![chunk_rowid, id, md_body],
    )
    .map_err(|e| e.to_string())?;

    conn.execute(
        "INSERT OR IGNORE INTO embeddings(building_id, dim, vec) VALUES (?1, 0, X'')",
        params![id],
    )
    .map_err(|e| e.to_string())?;

    let _ = zhulong_memory::add_growth_xp(&conn, 3.0, "新建笔记");

    Ok(id)
}

/// 判断是否为「纯笔记」建筑（无 blob 原件，可改标题与 Markdown）
fn is_note_building_meta(meta: &serde_json::Value) -> bool {
    let has_blob = meta
        .get("blob_rel_path")
        .and_then(|v| v.as_str())
        .map(|s| !s.is_empty())
        .unwrap_or(false);
    !has_blob
}

/// 将笔记正文同步到 chunks + FTS（先删后插，与 ingest 一致）
fn replace_note_chunks(conn: &rusqlite::Connection, id: &str, md_body: &str) -> Result<(), String> {
    conn.execute("DELETE FROM chunk_fts WHERE building_id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM chunks WHERE building_id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO chunks(building_id, ord, body) VALUES (?1, 0, ?2)",
        params![id, md_body],
    )
    .map_err(|e| e.to_string())?;
    let chunk_rowid = conn.last_insert_rowid();
    conn.execute(
        "INSERT INTO chunk_fts(rowid, building_id, body) VALUES (?1, ?2, ?3)",
        params![chunk_rowid, id, md_body],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// 修改已创建的笔记建筑（标题 + Markdown 正文）
#[tauri::command]
pub fn update_note_building(
    state: State<AppState>,
    id: String,
    title: String,
    md_body: String,
) -> Result<(), String> {
    let root = root_required(&*state)?;
    let title = title.trim().to_string();
    if title.is_empty() {
        return Err("标题不能为空".into());
    }
    let building_dir = root.join("buildings").join(&id);
    if !building_dir.is_dir() {
        return Err("建筑不存在".into());
    }
    let meta_path = building_dir.join("meta.json");
    let meta_raw = fs::read_to_string(&meta_path).map_err(|e| e.to_string())?;
    let mut meta: serde_json::Value =
        serde_json::from_str(&meta_raw).map_err(|e| e.to_string())?;
    if !is_note_building_meta(&meta) {
        return Err("仅笔记建筑可编辑；导入的文件请重新导入或新建笔记".into());
    }

    fs::write(building_dir.join("note.md"), &md_body).map_err(|e| e.to_string())?;

    let building_level = crate::dispatch::building_level(md_body.len() as u64);
    if let Some(obj) = meta.as_object_mut() {
        obj.insert("title".into(), serde_json::Value::String(title.clone()));
        obj.insert(
            "building_level".into(),
            serde_json::Value::Number(building_level.into()),
        );
    }
    fs::write(
        &meta_path,
        serde_json::to_string_pretty(&meta).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;

    let filename = format!("{}.md", title.replace('/', "_"));
    let snippet: String = md_body.chars().take(180).collect();
    let conn = db::open_city_db(&root)?;
    let blob_rel: Option<String> = conn
        .query_row(
            "SELECT blob_rel_path FROM buildings WHERE id = ?1",
            params![id],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    if blob_rel.as_ref().is_some_and(|s| !s.is_empty()) {
        return Err("仅笔记建筑可编辑".into());
    }

    conn.execute(
        r#"UPDATE buildings SET
      title = ?2,
      source_filename = ?3,
      snippet = ?4,
      note_preview = ?5,
      building_level = ?6
      WHERE id = ?1"#,
        params![id, title, filename, snippet, snippet, building_level],
    )
    .map_err(|e| e.to_string())?;

    replace_note_chunks(&conn, &id, &md_body)?;
    Ok(())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexStatsDto {
    pub indexed_photo_count: i64,
    pub watch_root_count: i64,
    pub personal_file_count: i64,
    pub personal_zone_count: i64,
}

/// 盘外已登记照片条数 + 启用的监控目录数（不复制原件，仅元数据）
#[tauri::command]
pub fn get_index_stats(state: State<AppState>) -> Result<IndexStatsDto, String> {
    let root = root_required(&*state)?;
    let conn = db::open_city_db(&root)?;
    let (indexed_photo_count, watch_root_count) = photo_index::index_stats(&conn)?;
    let (personal_file_count, personal_zone_count) = personal_data_scan::personal_scan_stats(&conn)?;
    Ok(IndexStatsDto {
        indexed_photo_count,
        watch_root_count,
        personal_file_count,
        personal_zone_count,
    })
}

/// 把一整块照片盘（任意盘符下的文件夹）加入监控：立即起 FSEvents/inotify，并在后台递归登记扩展名
#[tauri::command]
pub fn add_watch_root(state: State<AppState>, path: String) -> Result<(), String> {
    let root = root_required(&*state)?;
    photo_index::add_watch_root_pipeline(&root, PathBuf::from(path.trim()).as_path())
}

#[tauri::command]
pub fn remove_watch_root(state: State<AppState>, path: String) -> Result<(), String> {
    let root = root_required(&*state)?;
    let conn = db::open_city_db(&root)?;
    photo_index::disable_watch_root(&conn, path.trim())?;
    drop(conn);
    photo_index::cold_reload_watchers(&root)
}

#[tauri::command]
pub fn list_watch_roots_cmd(state: State<AppState>) -> Result<Vec<String>, String> {
    let root = root_required(&*state)?;
    let conn = db::open_city_db(&root)?;
    photo_index::list_watch_roots(&conn)
}

/// 对指定目录再跑一遍全量扫描（拷盘中断后可手动补扫）
#[tauri::command]
pub fn scan_indexed_directory(state: State<AppState>, path: String) -> Result<u64, String> {
    let root = root_required(&*state)?;
    photo_index::scan_directory_recursive(&root, PathBuf::from(path.trim()).as_path())
}

/// 手动触发 macOS 个人数据区全量重扫
#[tauri::command]
pub fn rescan_personal_data(state: State<AppState>) -> Result<personal_data_scan::PersonalScanReportDto, String> {
    let root = root_required(&*state)?;
    let report = personal_data_scan::run_personal_scan(&root, true)?;
    Ok(report.into())
}

#[tauri::command]
pub fn register_project_folder(
    state: State<AppState>,
    path: String,
    title: String,
    status: Option<String>,
    tags: Option<Vec<String>>,
) -> Result<String, String> {
    let root = root_required(&*state)?;
    let conn = db::open_city_db(&root)?;
    let st = status.unwrap_or_else(|| "active".into());
    let tg = tags.unwrap_or_default();
    let id = project_watch::register_project_folder(
        &conn,
        &root,
        PathBuf::from(path.trim()).as_path(),
        title.trim(),
        &st,
        &tg,
        "manual",
        None,
    )?;
    drop(conn);
    project_watch::reload_all_watchers(&root)?;
    Ok(id)
}

#[tauri::command]
pub fn list_projects_cmd(state: State<AppState>) -> Result<Vec<project_watch::ProjectDto>, String> {
    let root = root_required(&*state)?;
    let conn = db::open_city_db(&root)?;
    project_watch::list_projects(&conn)
}

#[tauri::command]
pub fn list_project_files_cmd(
    state: State<AppState>,
    project_id: String,
    limit: Option<i64>,
) -> Result<Vec<project_watch::ProjectFileDto>, String> {
    let root = root_required(&*state)?;
    let conn = db::open_city_db(&root)?;
    project_watch::list_project_files(&conn, project_id.trim(), limit.unwrap_or(50))
}

#[tauri::command]
pub fn update_project_status_cmd(
    state: State<AppState>,
    project_id: String,
    status: String,
) -> Result<(), String> {
    let root = root_required(&*state)?;
    let conn = db::open_city_db(&root)?;
    project_watch::update_project_status(&conn, project_id.trim(), status.trim())
}

#[tauri::command]
pub fn rescan_project_cmd(state: State<AppState>, project_id: String) -> Result<u64, String> {
    let root = root_required(&*state)?;
    let conn = db::open_city_db(&root)?;
    project_watch::scan_project_folder(&conn, &root, project_id.trim(), true)
}

#[tauri::command]
pub fn get_project_stats_cmd(state: State<AppState>) -> Result<project_watch::ProjectStatsDto, String> {
    let root = root_required(&*state)?;
    let conn = db::open_city_db(&root)?;
    project_watch::project_stats(&conn)
}

/// 烛龙对话：调用 DeepSeek（需环境变量 DEEPSEEK_API_KEY；可选 DEEPSEEK_MODEL）
#[tauri::command]
pub async fn deepseek_zhulong_chat(
    persona_json: String,
    turns: Vec<deepseek::LlmTurn>,
    runtime_context_json: Option<String>,
    memory_snapshot_json: Option<String>,
) -> Result<String, String> {
    deepseek::chat_zhulong(
        &persona_json,
        runtime_context_json.as_deref(),
        memory_snapshot_json.as_deref(),
        &turns,
    )
    .await
}

#[tauri::command]
pub fn zhulong_load_snapshot(state: State<AppState>) -> Result<zhulong_memory::ZhulongSnapshotDto, String> {
    let root = root_required(&*state)?;
    zhulong_memory::ensure_zhulong_layout(&root)?;
    let conn = db::open_city_db(&root)?;
    zhulong_memory::load_snapshot(&root, &conn)
}

#[tauri::command]
pub fn zhulong_append_message(
    state: State<AppState>,
    role: String,
    content: String,
) -> Result<(), String> {
    let root = root_required(&*state)?;
    let conn = db::open_city_db(&root)?;
    zhulong_memory::append_message(&conn, &role, &content)
}

#[tauri::command]
pub fn zhulong_search_messages(
    state: State<AppState>,
    query: String,
    limit: Option<i64>,
) -> Result<Vec<String>, String> {
    let root = root_required(&*state)?;
    let conn = db::open_city_db(&root)?;
    zhulong_memory::search_messages(&conn, &query, limit.unwrap_or(5))
}

#[tauri::command]
pub fn zhulong_apply_memory_ops(
    state: State<AppState>,
    ops: Vec<zhulong_memory::MemoryOpDto>,
) -> Result<(), String> {
    let root = root_required(&*state)?;
    zhulong_memory::apply_memory_ops(&root, &ops)
}

#[tauri::command]
pub fn zhulong_add_growth_xp(
    state: State<AppState>,
    delta: f64,
    reason: String,
) -> Result<zhulong_memory::GrowthResultDto, String> {
    let root = root_required(&*state)?;
    let conn = db::open_city_db(&root)?;
    zhulong_memory::add_growth_xp(&conn, delta, &reason)
}

#[tauri::command]
pub fn zhulong_load_persona(state: State<AppState>) -> Result<String, String> {
    let root = root_required(&*state)?;
    zhulong_memory::load_persona_json(&root)
}

#[tauri::command]
pub fn zhulong_save_persona(state: State<AppState>, persona_json: String) -> Result<(), String> {
    let root = root_required(&*state)?;
    zhulong_memory::save_persona_json(&root, &persona_json)?;
    zhulong_memory::sync_persona_to_user_memory(&root, &persona_json)?;
    Ok(())
}

#[tauri::command]
pub fn zhulong_grant_daily_login(state: State<AppState>) -> Result<Option<zhulong_memory::GrowthResultDto>, String> {
    let root = root_required(&*state)?;
    let conn = db::open_city_db(&root)?;
    zhulong_memory::grant_daily_login_xp(&conn)
}
