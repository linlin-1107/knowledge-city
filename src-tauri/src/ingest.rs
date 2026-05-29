//! 天部占位：PDF / 纯文本抽取写入 note.md

use sha2::{Digest, Sha256};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use crate::{db, dispatch, state};
use rusqlite::params;

/// 解析拖拽/对话框路径：解析符号链接后必须是「常规文件」（目录 / 软件包会在此被拒绝）
fn resolve_regular_file_path(src: &Path) -> Result<PathBuf, String> {
    let mut cur = src.to_path_buf();
    for _ in 0..40 {
        let meta = fs::symlink_metadata(&cur).map_err(|e| {
            format!(
                "无法访问来源「{}」：{e}（请确认文件仍在、已下载到本机，且本应用有权读取）",
                src.display()
            )
        })?;
        let ft = meta.file_type();
        if ft.is_symlink() {
            let link = fs::read_link(&cur).map_err(|e| format!("读取符号链接失败：{e}"))?;
            cur = if link.is_absolute() {
                link
            } else {
                cur.parent()
                    .unwrap_or_else(|| Path::new("/"))
                    .join(link)
            };
            continue;
        }
        if ft.is_dir() {
            return Err(format!(
                "「{}」是文件夹或 macOS 软件包（如 .pages / .key / .app）。当前仅支持单个常规文件；Pages 等请先导出为 PDF/Word，或拖入 zip/pdf。",
                src.display()
            ));
        }
        if !ft.is_file() {
            return Err(format!(
                "「{}」不是可导入的常规文件（可能是设备或管道）。",
                src.display()
            ));
        }
        return Ok(cur);
    }
    Err("符号链接嵌套过深，已放弃导入。".into())
}

/// 优先系统 copy；失败时用流复制（部分网络盘 / 云占位文件上更稳）
fn copy_bytes_to_blob(from: &Path, to: &Path) -> Result<u64, String> {
    match fs::copy(from, to) {
        Ok(n) => Ok(n),
        Err(e0) => {
            let mut r = fs::File::open(from)
                .map_err(|e| format!("复制失败: {e0}；尝试流式打开来源仍失败: {e}"))?;
            let mut w = fs::File::create(to)
                .map_err(|e| format!("复制失败: {e0}；无法创建目标 blob: {e}"))?;
            io::copy(&mut r, &mut w).map_err(|e| format!("流式复制失败: {e}（原错误: {e0}）"))
        }
    }
}

fn sha256_file(path: &Path) -> Result<String, String> {
    let bytes = fs::read(path).map_err(|e| e.to_string())?;
    let h = Sha256::digest(&bytes);
    Ok(hex::encode(h))
}

fn extract_note_body(src_path: &Path, ext_lower: &str) -> String {
    if matches!(
        ext_lower,
        "txt" | "md" | "csv" | "json" | "xml" | "html" | "htm"
    ) {
        return fs::read_to_string(src_path).unwrap_or_else(|_| {
            "（文本读取失败：编码可能非 UTF-8，后续可接入编码探测）".into()
        });
    }
    if ext_lower == "pdf" {
        return "（PDF 全文检索尚未接入；可在本应用内点击该建筑，在弹窗中直接预览 PDF，或使用「用系统应用打开原件」用预览 / Acrobat 阅读。）\n原始文件已保存在本目录 blob，字节完整。".into();
    }
    format!(
        "（暂未抽取正文，扩展名「.{ext_lower}」将来由天部管线接入 OCR / Whisper 等）\n原始文件已保存在本目录 blob。"
    )
}

/// 导入单个文件：写入 buildings/<id>/blob + meta.json + note.md，并索引 SQLite / FTS
pub fn import_file_at(city_root: &Path, src_path: &Path) -> Result<String, String> {
    state::ensure_layout(city_root)?;
    let conn = db::open_city_db(city_root)?;

    let filename = src_path
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or_else(|| "无效文件名".to_string())?
        .to_string();

    let ext = src_path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase();

    let id = uuid::Uuid::new_v4().to_string();
    let building_dir = city_root.join("buildings").join(&id);
    fs::create_dir_all(building_dir.join("blob")).map_err(|e| e.to_string())?;

    let blob_rel = format!("blob/original.{}", if ext.is_empty() { "bin" } else { &ext });
    let blob_abs = building_dir.join(&blob_rel);
    let real_src = resolve_regular_file_path(src_path)?;
    copy_bytes_to_blob(&real_src, &blob_abs)?;

    let file_size = fs::metadata(&blob_abs)
        .map(|m| m.len())
        .unwrap_or(0);

    let ingest_hash = sha256_file(&blob_abs)?;

    let note_body = extract_note_body(&blob_abs, ext.as_str());
    fs::write(building_dir.join("note.md"), &note_body).map_err(|e| e.to_string())?;

    let snippet_for_class: String = note_body.chars().take(500).collect();
    let (district_id, district_name, material_id) =
        dispatch::classify_file(&filename, &snippet_for_class);
    let building_level = dispatch::building_level(file_size);

    let slot = db::next_slot(&conn, district_id).map_err(|e| e.to_string())?;
    let (ax, az) = dispatch::district_anchor(district_id);
    let (ox, oz) = dispatch::slot_offset(slot);
    let pos_x = ax + ox;
    let pos_z = az + oz;

    let title = filename.clone();
    let snippet: String = note_body.chars().take(180).collect();

    let meta = serde_json::json!({
      "id": id,
      "title": title,
      "district_id": district_id,
      "district_name": district_name,
      "material_id": material_id,
      "building_level": building_level,
      "initial_heat": 0.7_f64,
      "starlight": 0.0_f64,
      "tags": [district_name.to_string(), ext.clone()],
      "ingest_hash": ingest_hash,
      "blob_rel_path": blob_rel,
      "position": [pos_x, pos_z],
      "created_at": chrono::Utc::now().to_rfc3339(),
    });
    fs::write(
        building_dir.join("meta.json"),
        serde_json::to_string_pretty(&meta).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;

    let now = chrono::Utc::now().timestamp();
    let tags_json = serde_json::to_string(&vec![district_name.to_string(), ext.clone()])
        .map_err(|e| e.to_string())?;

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
            0.7_f64,
            building_level,
            tags_json,
            filename,
            snippet.clone(),
            snippet.clone(),
            blob_rel,
            pos_x as f64,
            pos_z as f64,
            now,
            Option::<i64>::None,
        ],
    )
    .map_err(|e| e.to_string())?;

    conn.execute(
        "INSERT INTO chunks(building_id, ord, body) VALUES (?1, 0, ?2)",
        params![id, note_body],
    )
    .map_err(|e| e.to_string())?;
    let chunk_rowid = conn.last_insert_rowid();
    conn.execute(
        "INSERT INTO chunk_fts(rowid, building_id, body) VALUES (?1, ?2, ?3)",
        params![chunk_rowid, id, note_body],
    )
    .map_err(|e| e.to_string())?;

    conn.execute(
        "INSERT OR IGNORE INTO embeddings(building_id, dim, vec) VALUES (?1, 0, X'')",
        params![id],
    )
    .map_err(|e| e.to_string())?;

    Ok(id)
}
