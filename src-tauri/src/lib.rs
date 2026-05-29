use tauri::Manager;

mod commands;
mod db;
mod deepseek;
mod dispatch;
mod ingest;
mod maintenance;
mod personal_data_scan;
mod photo_index;
mod project_watch;
mod state;
mod zip_pack;
mod zhulong_memory;

/// 第六步：系统右键 / Automator 调用二进制时传入 `--kc-import` 及若干路径，启动即入库（不复制大文件外的「建筑」逻辑仍走 ingest）
fn parse_kc_cli_import_paths() -> Vec<std::path::PathBuf> {
    let mut args = std::env::args().skip(1);
    let mut out = Vec::new();
    while let Some(a) = args.next() {
        if a == "--kc-import" {
            for p in args {
                out.push(std::path::PathBuf::from(p));
            }
            break;
        }
    }
    out
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // 自 crate 根目录加载 .env（勿提交密钥文件）
    let env_path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(".env");
    let _ = dotenvy::from_path(env_path);

    let pending_cli_import = parse_kc_cli_import_paths();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(state::AppState::default())
        .setup(move |app| {
            if pending_cli_import.is_empty() {
                return Ok(());
            }
            let st: tauri::State<state::AppState> = app.state();
            if st.get_root().is_none() {
                let home = dirs::home_dir().ok_or_else(|| "无法解析用户主目录".to_string())?;
                let def = home.join("KnowledgeCity");
                std::fs::create_dir_all(&def).map_err(|e| e.to_string())?;
                st.set_root(def)?;
            }
            let root = st
                .get_root()
                .ok_or_else(|| "CLI 导入需要已绑定存档根".to_string())?;
            state::ensure_layout(&root)?;
            db::open_city_db(&root)?;
            photo_index::cold_reload_watchers(&root)?;
            personal_data_scan::ensure_startup_scan(&root)?;
            project_watch::ensure_startup(&root)?;
            for p in &pending_cli_import {
                if p.exists() {
                    let _ = ingest::import_file_at(&root, p);
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::suggest_city_root,
            commands::get_city_root,
            commands::set_city_root,
            commands::import_paths,
            commands::list_buildings,
            commands::list_edges,
            commands::add_citation_edge,
            commands::search_assist,
            commands::run_maintenance_now,
            commands::export_city_zip,
            commands::get_building_detail,
            commands::open_building_blob,
            commands::delete_building,
            commands::delete_project_file_to_trash,
            commands::delete_project_to_trash,
            commands::create_note_building,
            commands::update_note_building,
            commands::deepseek_zhulong_chat,
            commands::zhulong_load_snapshot,
            commands::zhulong_append_message,
            commands::zhulong_search_messages,
            commands::zhulong_apply_memory_ops,
            commands::zhulong_add_growth_xp,
            commands::zhulong_load_persona,
            commands::zhulong_save_persona,
            commands::zhulong_grant_daily_login,
            commands::get_index_stats,
            commands::add_watch_root,
            commands::remove_watch_root,
            commands::list_watch_roots_cmd,
            commands::scan_indexed_directory,
            commands::rescan_personal_data,
            commands::register_project_folder,
            commands::list_projects_cmd,
            commands::list_project_files_cmd,
            commands::update_project_status_cmd,
            commands::rescan_project_cmd,
            commands::get_project_stats_cmd,
            commands::open_project_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
