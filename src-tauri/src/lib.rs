mod commands;
mod models;

use models::workspace::Workspace;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(Workspace::new())
        .invoke_handler(tauri::generate_handler![
            commands::filesystem::set_workspace,
            commands::filesystem::list_entries,
            commands::filesystem::read_markdown,
            commands::filesystem::write_markdown,
            commands::filesystem::read_workspace_image,
            commands::filesystem::search_markdown,
            commands::filesystem::resolve_workspace_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
