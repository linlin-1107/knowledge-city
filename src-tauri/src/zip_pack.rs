//! 导出 ZIP：打包 KnowledgeCity 根目录（含 buildings 与 .city）

use std::fs::File;
use std::io::{Read, Write};
use std::path::Path;

use walkdir::WalkDir;
use zip::write::{FileOptions, ZipWriter};
use zip::CompressionMethod;

fn add_dir_to_zip(
    zip: &mut ZipWriter<File>,
    root: &Path,
    prefix: &str,
) -> Result<(), String> {
    for entry in WalkDir::new(root).into_iter().filter_map(|e| e.ok()) {
        let path = entry.path();
        let rel = path.strip_prefix(root).map_err(|e| e.to_string())?;
        let name = if prefix.is_empty() {
            rel.to_string_lossy().to_string()
        } else {
            format!("{prefix}/{}", rel.to_string_lossy())
        };
        if path.is_dir() {
            continue;
        }
        let opts = FileOptions::<()>::default().compression_method(CompressionMethod::Deflated);
        zip.start_file(name, opts).map_err(|e| e.to_string())?;
        let mut f = File::open(path).map_err(|e| e.to_string())?;
        let mut buf = Vec::new();
        f.read_to_end(&mut buf).map_err(|e| e.to_string())?;
        zip.write_all(&buf).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// 将整个城市目录写入 zip（路径为绝对目标 zip）
pub fn export_zip(city_root: &Path, zip_target: &Path) -> Result<(), String> {
    if zip_target.exists() {
        std::fs::remove_file(zip_target).map_err(|e| e.to_string())?;
    }
    let file = File::create(zip_target).map_err(|e| e.to_string())?;
    let mut zip = ZipWriter::new(file);
    let base_name = city_root
        .file_name()
        .unwrap_or_default()
        .to_string_lossy();
    add_dir_to_zip(&mut zip, city_root, base_name.as_ref())?;
    zip.finish().map_err(|e| e.to_string())?;
    Ok(())
}
