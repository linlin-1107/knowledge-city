//! 跨线程保存 KnowledgeCity 根路径

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

#[derive(Clone)]
pub struct AppState {
    inner: Arc<Mutex<Option<PathBuf>>>,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            inner: Arc::new(Mutex::new(None)),
        }
    }
}

impl AppState {
    pub fn set_root(&self, root: PathBuf) -> Result<(), String> {
        let canon = root
            .canonicalize()
            .map_err(|e| format!("路径无效: {e}"))?;
        let mut g = self.inner.lock().map_err(|_| "锁 poison".to_string())?;
        *g = Some(canon);
        Ok(())
    }

    pub fn get_root(&self) -> Option<PathBuf> {
        self.inner.lock().ok().and_then(|g| g.clone())
    }

    pub fn jail_path(&self, rel: &str) -> Result<PathBuf, String> {
        let root = self
            .get_root()
            .ok_or_else(|| "尚未设置 KnowledgeCity 根目录".to_string())?;
        let cleaned = rel.trim_start_matches(['/', '\\']);
        let joined = root.join(cleaned);
        let joined_canon = joined.canonicalize().unwrap_or_else(|_| joined.clone());
        if !joined_canon.starts_with(&root) {
            return Err("路径越权".to_string());
        }
        Ok(joined_canon)
    }
}

pub fn ensure_layout(root: &Path) -> Result<(), String> {
    use std::io::ErrorKind;
    let map = |e: std::io::Error| -> String {
        match e.kind() {
            ErrorKind::ReadOnlyFilesystem => {
                "所选目录位于只读卷，无法创建 buildings 与 .city。请在「访达」中选本机可写位置（例如文稿或桌面下新建 KnowledgeCity 空文件夹后再绑定）。".to_string()
            }
            ErrorKind::PermissionDenied => format!("没有写入权限：{e}"),
            _ => e.to_string(),
        }
    };
    std::fs::create_dir_all(root.join("buildings")).map_err(map)?;
    std::fs::create_dir_all(root.join(".city/sqlite")).map_err(map)?;
    std::fs::create_dir_all(root.join(".city/zhulong")).map_err(map)?;
    Ok(())
}
