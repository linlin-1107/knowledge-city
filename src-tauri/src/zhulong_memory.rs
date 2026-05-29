//! 小烛龙 Hermes 式记忆：USER/CITY 有界条目 + 成长档案 + 会话 FTS

use std::path::{Path, PathBuf};

use chrono::Utc;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

pub const USER_CHAR_LIMIT: usize = 1375;
pub const CITY_CHAR_LIMIT: usize = 2200;

const STAGE_THRESHOLDS: [f64; 4] = [0.0, 30.0, 120.0, 300.0];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MemoryTarget {
    User,
    City,
}

impl MemoryTarget {
    fn file_name(self) -> &'static str {
        match self {
            MemoryTarget::User => "USER.md",
            MemoryTarget::City => "CITY.md",
        }
    }

    fn char_limit(self) -> usize {
        match self {
            MemoryTarget::User => USER_CHAR_LIMIT,
            MemoryTarget::City => CITY_CHAR_LIMIT,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryOpDto {
    pub target: String,
    pub action: String,
    pub content: Option<String>,
    pub old_text: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ZhulongProfileDto {
    pub xp: f64,
    pub stage: i32,
    pub stage_label: String,
    pub stage_progress: f64,
    pub next_threshold: Option<f64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryUsageDto {
    pub user_chars: usize,
    pub user_limit: usize,
    pub city_chars: usize,
    pub city_limit: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ZhulongSnapshotDto {
    pub user_entries: Vec<String>,
    pub city_entries: Vec<String>,
    pub persona_json: String,
    pub profile: ZhulongProfileDto,
    pub memory_usage: MemoryUsageDto,
    pub memory_block: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GrowthResultDto {
    pub xp: f64,
    pub stage: i32,
    pub stage_label: String,
    pub leveled_up: bool,
    pub previous_stage: i32,
}

pub fn zhulong_dir(root: &Path) -> PathBuf {
    root.join(".city/zhulong")
}

pub fn ensure_zhulong_layout(root: &Path) -> Result<(), String> {
    std::fs::create_dir_all(zhulong_dir(root)).map_err(|e| e.to_string())?;
    Ok(())
}

/// 打开库后迁移烛龙表
pub fn migrate_zhulong_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        r#"
CREATE TABLE IF NOT EXISTS zhulong_profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  xp REAL NOT NULL DEFAULT 0,
  stage INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  last_daily_xp_day TEXT
);

CREATE TABLE IF NOT EXISTS zhulong_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE VIRTUAL TABLE IF NOT EXISTS zhulong_messages_fts USING fts5(
  content,
  tokenize = 'unicode61'
);

CREATE TABLE IF NOT EXISTS zhulong_search_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  query TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
"#,
    )
    .map_err(|e| e.to_string())?;

    let n: i64 = conn
        .query_row("SELECT COUNT(*) FROM zhulong_profile WHERE id = 1", [], |r| {
            r.get(0)
        })
        .map_err(|e| e.to_string())?;
    if n == 0 {
        let now = Utc::now().timestamp();
        conn.execute(
            "INSERT INTO zhulong_profile(id, xp, stage, updated_at) VALUES (1, 0, 0, ?1)",
            params![now],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

pub fn parse_entries(raw: &str) -> Vec<String> {
    raw.split('§')
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .collect()
}

pub fn serialize_entries(entries: &[String]) -> String {
    if entries.is_empty() {
        return String::new();
    }
    entries
        .iter()
        .map(|e| format!("§{}", e.trim()))
        .collect()
}

fn read_memory_file(root: &Path, target: MemoryTarget) -> Result<Vec<String>, String> {
    let path = zhulong_dir(root).join(target.file_name());
    if !path.exists() {
        return Ok(Vec::new());
    }
    let raw = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    Ok(parse_entries(&raw))
}

fn write_memory_file(root: &Path, target: MemoryTarget, entries: &[String]) -> Result<(), String> {
    ensure_zhulong_layout(root)?;
    let path = zhulong_dir(root).join(target.file_name());
    let body = serialize_entries(entries);
    std::fs::write(&path, body).map_err(|e| e.to_string())
}

fn total_chars(entries: &[String]) -> usize {
    serialize_entries(entries).len()
}

/// 拒绝注入与零宽字符
pub fn entry_is_safe(text: &str) -> bool {
    let t = text.trim();
    if t.is_empty() || t.len() > 400 {
        return false;
    }
    let lower = t.to_lowercase();
    let bad = [
        "ignore previous",
        "ignore all previous",
        "system prompt",
        "你现在是",
        "忘记之前",
        "disregard",
    ];
    if bad.iter().any(|p| lower.contains(p)) {
        return false;
    }
    if t.chars().any(|c| {
        matches!(
            c,
            '\u{200b}' | '\u{200c}' | '\u{200d}' | '\u{feff}' | '\u{2060}'
        )
    }) {
        return false;
    }
    true
}

pub fn stage_from_xp(xp: f64) -> i32 {
    if xp >= STAGE_THRESHOLDS[3] {
        3
    } else if xp >= STAGE_THRESHOLDS[2] {
        2
    } else if xp >= STAGE_THRESHOLDS[1] {
        1
    } else {
        0
    }
}

pub fn stage_label(stage: i32) -> &'static str {
    match stage {
        1 => "灵烛",
        2 => "明烛",
        3 => "烛照",
        _ => "幼烛",
    }
}

fn stage_progress(xp: f64, stage: i32) -> (f64, Option<f64>) {
    let idx = stage as usize;
    if idx >= STAGE_THRESHOLDS.len() - 1 {
        return (1.0, None);
    }
    let lo = STAGE_THRESHOLDS[idx];
    let hi = STAGE_THRESHOLDS[idx + 1];
    let p = if hi > lo {
        ((xp - lo) / (hi - lo)).clamp(0.0, 1.0)
    } else {
        1.0
    };
    (p, Some(hi))
}

fn default_persona_json() -> String {
    r#"{"nickname":"主人","paletteId":"aurora","radius":"soft","density":"airy","motion":"full","dragonVoice":"warm"}"#.to_string()
}

pub fn persona_path(root: &Path) -> PathBuf {
    zhulong_dir(root).join("persona.json")
}

pub fn load_persona_json(root: &Path) -> Result<String, String> {
    ensure_zhulong_layout(root)?;
    let path = persona_path(root);
    if path.exists() {
        let raw = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
        if !raw.trim().is_empty() {
            return Ok(raw);
        }
    }
    let def = default_persona_json();
    std::fs::write(&path, &def).map_err(|e| e.to_string())?;
    Ok(def)
}

pub fn save_persona_json(root: &Path, persona_json: &str) -> Result<(), String> {
    ensure_zhulong_layout(root)?;
    std::fs::write(persona_path(root), persona_json).map_err(|e| e.to_string())
}

fn seed_memory_from_persona(root: &Path, persona_json: &str) -> Result<(), String> {
    let mut user = read_memory_file(root, MemoryTarget::User)?;
    if !user.is_empty() {
        return Ok(());
    }
    let persona: serde_json::Value =
        serde_json::from_str(persona_json).unwrap_or(serde_json::json!({}));
    let nick = persona
        .get("nickname")
        .and_then(|v| v.as_str())
        .unwrap_or("主人");
    user.push(format!("称呼：{nick}"));
    let palette = persona
        .get("paletteId")
        .and_then(|v| v.as_str())
        .unwrap_or("aurora");
    user.push(format!(
        "界面偏好：调色盘 {palette}，密度 {}，语气 {}",
        persona
            .get("density")
            .and_then(|v| v.as_str())
            .unwrap_or("airy"),
        persona
            .get("dragonVoice")
            .and_then(|v| v.as_str())
            .unwrap_or("warm")
    ));
    write_memory_file(root, MemoryTarget::User, &user)?;
    Ok(())
}

pub fn load_profile(conn: &Connection) -> Result<ZhulongProfileDto, String> {
    let (xp, stage): (f64, i32) = conn
        .query_row(
            "SELECT xp, stage FROM zhulong_profile WHERE id = 1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|e| e.to_string())?;
    let computed = stage_from_xp(xp);
    if computed != stage {
        let now = Utc::now().timestamp();
        conn.execute(
            "UPDATE zhulong_profile SET stage = ?1, updated_at = ?2 WHERE id = 1",
            params![computed, now],
        )
        .map_err(|e| e.to_string())?;
    }
    let (progress, next) = stage_progress(xp, computed);
    Ok(ZhulongProfileDto {
        xp,
        stage: computed,
        stage_label: stage_label(computed).to_string(),
        stage_progress: progress,
        next_threshold: next,
    })
}

pub fn format_memory_block(
    user_entries: &[String],
    city_entries: &[String],
    profile: &ZhulongProfileDto,
) -> String {
    let user_body = serialize_entries(user_entries);
    let city_body = serialize_entries(city_entries);
    let user_pct = if USER_CHAR_LIMIT > 0 {
        (user_body.len() * 100) / USER_CHAR_LIMIT
    } else {
        0
    };
    let city_pct = if CITY_CHAR_LIMIT > 0 {
        (city_body.len() * 100) / CITY_CHAR_LIMIT
    } else {
        0
    };
    format!(
        "════════════════ 用户偏好（USER）[{}% — {}/{} 字] ════════════════\n{}\n\
════════════════ 烛龙笔记（CITY）[{}% — {}/{} 字] ════════════════\n{}\n\
════════════════ 成长：{}（stage {}，经验 {:.1}）════════════════",
        user_pct,
        user_body.len(),
        USER_CHAR_LIMIT,
        if user_body.is_empty() {
            "（暂无）".to_string()
        } else {
            user_body
        },
        city_pct,
        city_body.len(),
        CITY_CHAR_LIMIT,
        if city_body.is_empty() {
            "（暂无）".to_string()
        } else {
            city_body
        },
        profile.stage_label,
        profile.stage,
        profile.xp
    )
}

pub fn load_snapshot(root: &Path, conn: &Connection) -> Result<ZhulongSnapshotDto, String> {
    ensure_zhulong_layout(root)?;
    migrate_zhulong_schema(conn)?;
    let persona_json = load_persona_json(root)?;
    seed_memory_from_persona(root, &persona_json)?;
    let user_entries = read_memory_file(root, MemoryTarget::User)?;
    let city_entries = read_memory_file(root, MemoryTarget::City)?;
    let profile = load_profile(conn)?;
    let memory_usage = MemoryUsageDto {
        user_chars: total_chars(&user_entries),
        user_limit: USER_CHAR_LIMIT,
        city_chars: total_chars(&city_entries),
        city_limit: CITY_CHAR_LIMIT,
    };
    let memory_block = format_memory_block(&user_entries, &city_entries, &profile);
    Ok(ZhulongSnapshotDto {
        user_entries,
        city_entries,
        persona_json,
        profile,
        memory_usage,
        memory_block,
    })
}

fn parse_target(s: &str) -> Result<MemoryTarget, String> {
    match s.to_lowercase().as_str() {
        "user" => Ok(MemoryTarget::User),
        "city" => Ok(MemoryTarget::City),
        _ => Err(format!("未知记忆目标: {s}")),
    }
}

pub fn apply_memory_op(root: &Path, op: &MemoryOpDto) -> Result<Vec<String>, String> {
    let target = parse_target(&op.target)?;
    let mut entries = read_memory_file(root, target)?;
    let limit = target.char_limit();

    match op.action.to_lowercase().as_str() {
        "add" => {
            let content = op
                .content
                .as_ref()
                .ok_or_else(|| "add 需要 content".to_string())?
                .trim()
                .to_string();
            if !entry_is_safe(&content) {
                return Err("该条记忆未通过安全校验".to_string());
            }
            if entries.iter().any(|e| e == &content) {
                return Ok(entries);
            }
            let trial = {
                let mut t = entries.clone();
                t.push(content);
                t
            };
            if total_chars(&trial) > limit {
                return Err(format!(
                    "记忆已达上限（{}/{} 字），请先合并或删除旧条目",
                    total_chars(&entries),
                    limit
                ));
            }
            entries.push(
                op.content
                    .clone()
                    .unwrap_or_default()
                    .trim()
                    .to_string(),
            );
        }
        "replace" => {
            let old = op
                .old_text
                .as_ref()
                .ok_or_else(|| "replace 需要 oldText".to_string())?
                .trim();
            let new = op
                .content
                .as_ref()
                .ok_or_else(|| "replace 需要 content".to_string())?
                .trim();
            if !entry_is_safe(new) {
                return Err("该条记忆未通过安全校验".to_string());
            }
            let matches: Vec<usize> = entries
                .iter()
                .enumerate()
                .filter(|(_, e)| e.contains(old))
                .map(|(i, _)| i)
                .collect();
            if matches.is_empty() {
                // 无匹配时改为追加（便于首次写入界面偏好等）
                let new = op
                    .content
                    .as_ref()
                    .ok_or_else(|| "replace 需要 content".to_string())?
                    .trim()
                    .to_string();
                if !entry_is_safe(&new) {
                    return Err("该条记忆未通过安全校验".to_string());
                }
                let trial = {
                    let mut t = entries.clone();
                    t.push(new.clone());
                    t
                };
                if total_chars(&trial) > limit {
                    return Err("记忆已达上限，无法追加".to_string());
                }
                entries.push(new);
                write_memory_file(root, target, &entries)?;
                return Ok(entries);
            }
            if matches.len() > 1 {
                return Err("匹配到多条记忆，请提供更具体的 oldText".to_string());
            }
            let mut trial = entries.clone();
            trial[matches[0]] = new.to_string();
            if total_chars(&trial) > limit {
                return Err("替换后会超出记忆上限".to_string());
            }
            entries[matches[0]] = new.to_string();
        }
        "remove" => {
            let old = op
                .old_text
                .as_ref()
                .ok_or_else(|| "remove 需要 oldText".to_string())?
                .trim();
            let matches: Vec<usize> = entries
                .iter()
                .enumerate()
                .filter(|(_, e)| e.contains(old))
                .map(|(i, _)| i)
                .collect();
            if matches.len() != 1 {
                return Err("请提供能唯一匹配一条记忆的 oldText".to_string());
            }
            entries.remove(matches[0]);
        }
        _ => return Err(format!("未知 action: {}", op.action)),
    }

    write_memory_file(root, target, &entries)?;
    Ok(entries)
}

pub fn apply_memory_ops(root: &Path, ops: &[MemoryOpDto]) -> Result<(), String> {
    for op in ops {
        let _ = apply_memory_op(root, op)?;
    }
    Ok(())
}

pub fn append_message(conn: &Connection, role: &str, content: &str) -> Result<(), String> {
    let now = Utc::now().timestamp();
    conn.execute(
        "INSERT INTO zhulong_messages(role, content, created_at) VALUES (?1, ?2, ?3)",
        params![role, content, now],
    )
    .map_err(|e| e.to_string())?;
    let id = conn.last_insert_rowid();
    conn.execute(
        "INSERT INTO zhulong_messages_fts(rowid, content) VALUES (?1, ?2)",
        params![id, content],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn search_messages(conn: &Connection, query: &str, limit: i64) -> Result<Vec<String>, String> {
    let q = query.trim();
    if q.is_empty() {
        return Ok(Vec::new());
    }
    let mut stmt = conn
        .prepare(
            "SELECT m.content FROM zhulong_messages_fts fts
             JOIN zhulong_messages m ON m.id = fts.rowid
             WHERE fts MATCH ?1
             LIMIT ?2",
        )
        .map_err(|e| e.to_string())?;
    let fts_q = format!("\"{}\"", q.replace('"', ""));
    let rows = stmt
        .query_map(params![fts_q, limit], |r| r.get::<_, String>(0))
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

pub fn log_search_query(conn: &Connection, query: &str) -> Result<(), String> {
    let q = query.trim();
    if q.is_empty() {
        return Ok(());
    }
    let now = Utc::now().timestamp();
    conn.execute(
        "INSERT INTO zhulong_search_log(query, created_at) VALUES (?1, ?2)",
        params![q, now],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn add_growth_xp(conn: &Connection, delta: f64, reason: &str) -> Result<GrowthResultDto, String> {
    if delta <= 0.0 {
        return load_profile(conn).map(|p| GrowthResultDto {
            xp: p.xp,
            stage: p.stage,
            stage_label: p.stage_label,
            leveled_up: false,
            previous_stage: p.stage,
        });
    }
    let (prev_xp, prev_stage): (f64, i32) = conn
        .query_row(
            "SELECT xp, stage FROM zhulong_profile WHERE id = 1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(|e| e.to_string())?;
    let new_xp = prev_xp + delta;
    let new_stage = stage_from_xp(new_xp);
    let now = Utc::now().timestamp();
    conn.execute(
        "UPDATE zhulong_profile SET xp = ?1, stage = ?2, updated_at = ?3 WHERE id = 1",
        params![new_xp, new_stage, now],
    )
    .map_err(|e| e.to_string())?;
    if new_stage > prev_stage {
        let detail = format!(
            "烛龙成长：{} → {}（+{delta:.1} XP，{reason}）",
            stage_label(prev_stage),
            stage_label(new_stage)
        );
        let _ = conn.execute(
            "INSERT INTO maintenance_log(run_at, detail) VALUES (?1, ?2)",
            params![now, detail],
        );
    }
    Ok(GrowthResultDto {
        xp: new_xp,
        stage: new_stage,
        stage_label: stage_label(new_stage).to_string(),
        leveled_up: new_stage > prev_stage,
        previous_stage: prev_stage,
    })
}

/// 每日首次启动 +2 XP（同日仅一次）
pub fn grant_daily_login_xp(conn: &Connection) -> Result<Option<GrowthResultDto>, String> {
    let today = Utc::now().format("%Y-%m-%d").to_string();
    let last: Option<String> = conn
        .query_row(
            "SELECT last_daily_xp_day FROM zhulong_profile WHERE id = 1",
            [],
            |r| r.get(0),
        )
        .ok();
    if last.as_deref() == Some(today.as_str()) {
        return Ok(None);
    }
    conn.execute(
        "UPDATE zhulong_profile SET last_daily_xp_day = ?1 WHERE id = 1",
        params![today],
    )
    .map_err(|e| e.to_string())?;
    let g = add_growth_xp(conn, 2.0, "每日首次打开")?;
    Ok(Some(g))
}

/// 子时维护：合并过长记忆、写入地貌/检索摘要
pub fn run_memory_maintenance(root: &Path, conn: &Connection) -> Result<String, String> {
    let mut notes = Vec::new();

    // 合并 USER：若超限则保留较短的前半
    for target in [MemoryTarget::User, MemoryTarget::City] {
        let mut entries = read_memory_file(root, target)?;
        let limit = target.char_limit();
        while total_chars(&entries) > limit && entries.len() > 1 {
            entries.remove(0);
        }
        if total_chars(&entries) > limit && entries.len() == 1 {
            let cap = limit.saturating_sub(2);
            entries[0] = entries[0].chars().take(cap).collect();
        }
        write_memory_file(root, target, &entries)?;
    }

    // 主导地貌
    let mut district_counts: Vec<(String, i64)> = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT district_name, COUNT(*) AS c FROM buildings GROUP BY district_name ORDER BY c DESC LIMIT 1",
            )
            .map_err(|e| e.to_string())?;
        let mut rows = stmt.query([]).map_err(|e| e.to_string())?;
        if let Some(row) = rows.next().map_err(|e| e.to_string())? {
            let name: String = row.get(0).map_err(|e| e.to_string())?;
            let c: i64 = row.get(1).map_err(|e| e.to_string())?;
            if c > 0 {
                district_counts.push((name, c));
            }
        }
    }
    if let Some((name, _)) = district_counts.first() {
        let line = format!("资料以{name}地貌为主");
        if entry_is_safe(&line) {
            let mut city = read_memory_file(root, MemoryTarget::City)?;
            city.retain(|e| !e.starts_with("资料以") && !e.starts_with("地貌："));
            write_memory_file(root, MemoryTarget::City, &city)?;
            let op = MemoryOpDto {
                target: "city".to_string(),
                action: "add".to_string(),
                content: Some(line.clone()),
                old_text: None,
            };
            let _ = apply_memory_op(root, &op);
            notes.push(line);
        }
    }

    // 近 7 天常搜
    let week_ago = Utc::now().timestamp() - 7 * 86400;
    let mut top_queries: Vec<(String, i64)> = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT query, COUNT(*) AS c FROM zhulong_search_log
                 WHERE created_at >= ?1 GROUP BY query ORDER BY c DESC LIMIT 3",
            )
            .map_err(|e| e.to_string())?;
        let mut rows = stmt
            .query(params![week_ago])
            .map_err(|e| e.to_string())?;
        while let Some(row) = rows.next().map_err(|e| e.to_string())? {
            let q: String = row.get(0).map_err(|e| e.to_string())?;
            let c: i64 = row.get(1).map_err(|e| e.to_string())?;
            top_queries.push((q, c));
        }
    }
    if !top_queries.is_empty() {
        let joined = top_queries
            .iter()
            .map(|(q, _)| q.as_str())
            .collect::<Vec<_>>()
            .join(" · ");
        let line = format!("常搜主题：{joined}");
        if entry_is_safe(&line) {
            let mut city = read_memory_file(root, MemoryTarget::City)?;
            city.retain(|e| !e.starts_with("常搜主题："));
            write_memory_file(root, MemoryTarget::City, &city)?;
            let op = MemoryOpDto {
                target: "city".to_string(),
                action: "add".to_string(),
                content: Some(line.clone()),
                old_text: None,
            };
            let _ = apply_memory_op(root, &op);
            notes.push(line);
        }
    }

    Ok(if notes.is_empty() {
        "记忆维护：已整理容量".to_string()
    } else {
        format!("记忆维护：{}", notes.join("；"))
    })
}

/// 将 Persona 字段同步为 USER 可读偏好条
pub fn sync_persona_to_user_memory(root: &Path, persona_json: &str) -> Result<(), String> {
    let persona: serde_json::Value =
        serde_json::from_str(persona_json).map_err(|e| e.to_string())?;
    let nick = persona
        .get("nickname")
        .and_then(|v| v.as_str())
        .unwrap_or("主人");
    let line = format!(
        "界面偏好：{} / {} / {} / 语气 {}",
        persona
            .get("paletteId")
            .and_then(|v| v.as_str())
            .unwrap_or("aurora"),
        persona
            .get("density")
            .and_then(|v| v.as_str())
            .unwrap_or("airy"),
        persona
            .get("radius")
            .and_then(|v| v.as_str())
            .unwrap_or("soft"),
        persona
            .get("dragonVoice")
            .and_then(|v| v.as_str())
            .unwrap_or("warm")
    );
    let nick_line = format!("称呼：{nick}");
    let mut user = read_memory_file(root, MemoryTarget::User)?;
    user.retain(|e| !e.starts_with("界面偏好：") && !e.starts_with("称呼："));
    user.insert(0, nick_line);
    if entry_is_safe(&line) {
        user.push(line);
    }
    write_memory_file(root, MemoryTarget::User, &user)?;
    Ok(())
}
