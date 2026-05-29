//! SQLite 初始化与查询助手（土 / 火 / 金占位）

use rusqlite::{params, Connection};

/// 确保 `.city/sqlite/main.db` 存在并完成表结构迁移
pub fn open_city_db(root: &std::path::Path) -> Result<Connection, String> {
    let db_path = root.join(".city/sqlite/main.db");
    if let Some(parent) = db_path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let conn = Connection::open(db_path).map_err(|e| e.to_string())?;
    // 大量盘外索引写入时降低锁竞争（仍单连接为主，事件回调会另开短连接）
    conn.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;")
        .map_err(|e| e.to_string())?;
    conn.execute_batch(
        r#"
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS buildings (
  id TEXT PRIMARY KEY,
  district_id TEXT NOT NULL,
  district_name TEXT NOT NULL,
  title TEXT NOT NULL,
  material_id TEXT NOT NULL,
  starlight REAL NOT NULL DEFAULT 0,
  initial_heat REAL NOT NULL DEFAULT 0,
  building_level INTEGER NOT NULL DEFAULT 3,
  tags TEXT NOT NULL DEFAULT '[]',
  source_filename TEXT,
  snippet TEXT,
  note_preview TEXT,
  blob_rel_path TEXT,
  pos_x REAL NOT NULL DEFAULT 0,
  pos_z REAL NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  last_open_at INTEGER
);

CREATE TABLE IF NOT EXISTS edges (
  id TEXT PRIMARY KEY,
  from_building TEXT NOT NULL,
  to_building TEXT NOT NULL,
  edge_type TEXT NOT NULL,
  is_golden INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(from_building) REFERENCES buildings(id) ON DELETE CASCADE,
  FOREIGN KEY(to_building) REFERENCES buildings(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS star_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  building_id TEXT NOT NULL,
  delta REAL NOT NULL,
  reason TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(building_id) REFERENCES buildings(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS maintenance_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_at INTEGER NOT NULL,
  detail TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS district_slots (
  district_id TEXT PRIMARY KEY,
  next_slot INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS chunks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  building_id TEXT NOT NULL,
  ord INTEGER NOT NULL,
  body TEXT NOT NULL,
  FOREIGN KEY(building_id) REFERENCES buildings(id) ON DELETE CASCADE
);

CREATE VIRTUAL TABLE IF NOT EXISTS chunk_fts USING fts5(
  building_id UNINDEXED,
  body,
  tokenize = 'unicode61'
);

CREATE TABLE IF NOT EXISTS embeddings (
  building_id TEXT PRIMARY KEY,
  dim INTEGER NOT NULL DEFAULT 0,
  vec BLOB NOT NULL,
  FOREIGN KEY(building_id) REFERENCES buildings(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS task_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  payload TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
"#,
    )
    .map_err(|e| e.to_string())?;

    migrate_buildings_schema(&conn)?;
    migrate_index_watch_schema(&conn)?;
    migrate_personal_scan_schema(&conn)?;
    migrate_project_watch_schema(&conn)?;
    crate::zhulong_memory::migrate_zhulong_schema(&conn)?;

    Ok(conn)
}

/// 盘外照片索引 + 监控根目录（第二步 / 小白场景：整盘登记不复制原件）
fn migrate_index_watch_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
CREATE TABLE IF NOT EXISTS indexed_assets (
  path TEXT PRIMARY KEY,
  filename TEXT NOT NULL,
  ext TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  modified_at INTEGER NOT NULL,
  idx_kind TEXT NOT NULL DEFAULT 'image',
  scanned_at INTEGER NOT NULL,
  extra_json TEXT
);

CREATE TABLE IF NOT EXISTS watch_roots (
  path TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_indexed_assets_ext ON indexed_assets(ext);
CREATE INDEX IF NOT EXISTS idx_indexed_assets_scanned ON indexed_assets(scanned_at);
"#,
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// macOS 个人数据区索引（Desktop / Documents 等；不复制原件，仅元数据）
fn migrate_personal_scan_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
CREATE TABLE IF NOT EXISTS personal_files (
  path TEXT PRIMARY KEY,
  zone_id TEXT NOT NULL,
  filename TEXT NOT NULL,
  ext TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  modified_at INTEGER NOT NULL,
  scanned_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS personal_scan_zones (
  zone_id TEXT PRIMARY KEY,
  zone_path TEXT NOT NULL,
  full_scan_done INTEGER NOT NULL DEFAULT 0,
  last_scan_at INTEGER NOT NULL DEFAULT 0,
  indexed_count INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_personal_files_zone ON personal_files(zone_id);
CREATE INDEX IF NOT EXISTS idx_personal_files_modified ON personal_files(modified_at);
"#,
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// 事项/项目文件夹监控（只登记元数据，不复制原件）
fn migrate_project_watch_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  folder_path TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  tags_json TEXT NOT NULL DEFAULT '[]',
  match_pattern TEXT,
  discovered_by TEXT NOT NULL DEFAULT 'manual',
  file_count INTEGER NOT NULL DEFAULT 0,
  last_activity_at INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS project_files (
  path TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  filename TEXT NOT NULL,
  display_title TEXT NOT NULL,
  ext TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  modified_at INTEGER NOT NULL,
  scanned_at INTEGER NOT NULL,
  snippet TEXT NOT NULL,
  FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_project_files_project ON project_files(project_id);
CREATE INDEX IF NOT EXISTS idx_project_files_modified ON project_files(modified_at);
CREATE INDEX IF NOT EXISTS idx_projects_status ON projects(status);
"#,
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// 旧库补列：建筑体量（规则按文件大小 1–5）
fn migrate_buildings_schema(conn: &Connection) -> Result<(), String> {
    let n: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM pragma_table_info('buildings') WHERE name = 'building_level'",
            [],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    if n == 0 {
        conn.execute(
            "ALTER TABLE buildings ADD COLUMN building_level INTEGER NOT NULL DEFAULT 3",
            [],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// 取下一块地块序号并写回
pub fn next_slot(conn: &Connection, district_id: &str) -> Result<i64, rusqlite::Error> {
    conn.execute(
        "INSERT INTO district_slots(district_id, next_slot) VALUES (?1, 0)
         ON CONFLICT(district_id) DO NOTHING",
        params![district_id],
    )?;
    let cur: i64 = conn.query_row(
        "SELECT next_slot FROM district_slots WHERE district_id = ?1",
        params![district_id],
        |r| r.get(0),
    )?;
    conn.execute(
        "UPDATE district_slots SET next_slot = next_slot + 1 WHERE district_id = ?1",
        params![district_id],
    )?;
    Ok(cur)
}
