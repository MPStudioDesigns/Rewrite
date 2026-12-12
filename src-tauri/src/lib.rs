mod db;
mod models;
mod runtime;
mod scanner;
mod system;

use db::{AppSettings, Database, RevisionRecord, SongRecord};
use models::{
    cancel_download, delete_installed_model, download_model_stream, import_local_gguf,
    inspect_huggingface_repo, list_models_with_status, verify_installed_model, HfRepoInspection,
    ModelCatalogEntry, ModelDownloadState,
};
use runtime::{
    install_llama_runtime, probe_external_server, AiRewriteRequest, AiRewriteResponse,
    RuntimeManager, RuntimeStatus,
};
use scanner::{sanitize_lyrics_native, SanitizeReport};
use std::sync::Arc;
use system::{detect_system_capabilities, resolve_app_data_dir, SystemCapabilities};
use tauri::menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};
use tauri::{AppHandle, Emitter, RunEvent, State};

struct AppState {
    db: Database,
    downloads: Arc<ModelDownloadState>,
    runtime: Arc<RuntimeManager>,
}

#[tauri::command]
fn get_system_capabilities() -> SystemCapabilities {
    detect_system_capabilities()
}

#[tauri::command]
fn list_songs(state: State<'_, AppState>) -> Result<Vec<SongRecord>, String> {
    state.db.list_songs()
}

#[tauri::command]
fn save_song(state: State<'_, AppState>, song: SongRecord) -> Result<SongRecord, String> {
    state.db.save_song(song)
}

#[tauri::command]
fn delete_song(state: State<'_, AppState>, song_id: String) -> Result<(), String> {
    state.db.delete_song(&song_id)
}

#[tauri::command]
fn list_revisions(state: State<'_, AppState>, song_id: String) -> Result<Vec<RevisionRecord>, String> {
    state.db.list_revisions(&song_id)
}

#[tauri::command]
fn add_revision(
    state: State<'_, AppState>,
    song_id: String,
    label: String,
    lyrics: String,
    ai_risk_score: f64,
    model_used: String,
) -> Result<RevisionRecord, String> {
    state
        .db
        .add_revision(&song_id, &label, &lyrics, ai_risk_score, &model_used)
}

#[tauri::command]
fn load_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    state.db.load_settings()
}

#[tauri::command]
fn save_settings(state: State<'_, AppState>, settings: AppSettings) -> Result<(), String> {
    state.db.save_settings(&settings)
}

#[tauri::command]
fn sanitize_lyrics(
    text: String,
    strip_style_tags: bool,
    normalize_smart_punctuation: bool,
) -> SanitizeReport {
    sanitize_lyrics_native(&text, strip_style_tags, normalize_smart_punctuation)
}

#[tauri::command]
fn list_models() -> Vec<ModelCatalogEntry> {
    list_models_with_status()
}

#[tauri::command]
async fn inspect_hf_repo(repo_id: String) -> Result<HfRepoInspection, String> {
    inspect_huggingface_repo(&repo_id).await
}

#[tauri::command]
async fn download_model(
    app: AppHandle,
    state: State<'_, AppState>,
    model_id: String,
) -> Result<ModelCatalogEntry, String> {
    download_model_stream(app, state.downloads.clone(), model_id, None).await
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct CustomHfDownloadArgs {
    model_id: String,
    repo_id: String,
    filename: String,
    download_url: String,
    license: String,
    quantization: String,
    size_bytes: u64,
    sha256: String,
    license_approved: bool,
}

#[tauri::command]
async fn download_custom_hf_model(
    app: AppHandle,
    state: State<'_, AppState>,
    args: CustomHfDownloadArgs,
) -> Result<ModelCatalogEntry, String> {
    download_model_stream(
        app,
        state.downloads.clone(),
        args.model_id,
        Some((
            args.repo_id,
            args.filename,
            args.download_url,
            args.license,
            args.quantization,
            args.size_bytes,
            args.sha256,
            args.license_approved,
        )),
    )
    .await
}

#[tauri::command]
fn cancel_model_download(state: State<'_, AppState>, model_id: String) {
    cancel_download(&state.downloads, &model_id);
}

#[tauri::command]
fn verify_model_integrity(model_id: String) -> Result<bool, String> {
    verify_installed_model(&model_id)
}

#[tauri::command]
fn import_local_model(path: String) -> Result<ModelCatalogEntry, String> {
    import_local_gguf(&path)
}

#[tauri::command]
fn delete_model(state: State<'_, AppState>, model_id: String) -> Result<(), String> {
    if state
        .runtime
        .status()
        .active_model_id
        .as_deref()
        == Some(model_id.as_str())
    {
        state.runtime.stop();
    }
    delete_installed_model(&model_id)
}

#[tauri::command]
fn get_runtime_status(state: State<'_, AppState>) -> RuntimeStatus {
    state.runtime.status()
}

#[tauri::command]
async fn install_runtime(app: AppHandle) -> Result<RuntimeStatus, String> {
    install_llama_runtime(app).await
}

#[tauri::command]
async fn start_runtime(
    state: State<'_, AppState>,
    model_id: String,
    gpu_layers: i32,
    ctx_size: u32,
) -> Result<RuntimeStatus, String> {
    state
        .runtime
        .start_with_model(&model_id, gpu_layers, ctx_size)
        .await
}

#[tauri::command]
fn stop_runtime(state: State<'_, AppState>) -> RuntimeStatus {
    state.runtime.stop();
    state.runtime.status()
}

#[tauri::command]
async fn run_ai_rewrite(
    app: AppHandle,
    state: State<'_, AppState>,
    request: AiRewriteRequest,
) -> Result<AiRewriteResponse, String> {
    state.runtime.run_rewrite_stream(app, request).await
}

#[tauri::command]
fn cancel_ai_rewrite(state: State<'_, AppState>) {
    state.runtime.cancel_active_generation();
}

#[tauri::command]
async fn test_external_ai_server(base_url: String) -> Result<Vec<String>, String> {
    probe_external_server(&base_url).await
}

fn build_native_menu(app: &tauri::App) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    let app_submenu = SubmenuBuilder::new(app, "Rewrite")
        .item(&PredefinedMenuItem::about(app, Some("About Rewrite"), None)?)
        .separator()
        .item(
            &MenuItemBuilder::with_id("open-settings", "Settings…")
                .accelerator("CmdOrCtrl+,")
                .build(app)?,
        )
        .separator()
        .item(&PredefinedMenuItem::hide(app, None)?)
        .item(&PredefinedMenuItem::hide_others(app, None)?)
        .item(&PredefinedMenuItem::show_all(app, None)?)
        .separator()
        .item(&PredefinedMenuItem::quit(app, None)?)
        .build()?;

    let file_submenu = SubmenuBuilder::new(app, "File")
        .item(
            &MenuItemBuilder::with_id("new-song", "New Song Sheet")
                .accelerator("CmdOrCtrl+N")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("import-lyrics", "Import Lyric File…")
                .accelerator("CmdOrCtrl+O")
                .build(app)?,
        )
        .separator()
        .item(
            &MenuItemBuilder::with_id("save-snapshot", "Save Revision Snapshot")
                .accelerator("CmdOrCtrl+S")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("export-lyrics", "Export & Audit Report…")
                .accelerator("CmdOrCtrl+E")
                .build(app)?,
        )
        .build()?;

    let edit_submenu = SubmenuBuilder::new(app, "Edit")
        .item(&PredefinedMenuItem::undo(app, None)?)
        .item(&PredefinedMenuItem::redo(app, None)?)
        .separator()
        .item(&PredefinedMenuItem::cut(app, None)?)
        .item(&PredefinedMenuItem::copy(app, None)?)
        .item(&PredefinedMenuItem::paste(app, None)?)
        .item(&PredefinedMenuItem::select_all(app, None)?)
        .build()?;

    let studio_submenu = SubmenuBuilder::new(app, "Studio")
        .item(
            &MenuItemBuilder::with_id("run-scrub", "Run AI Lyric Scrub")
                .accelerator("CmdOrCtrl+Enter")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("clean-artifacts", "Scrub Watermarks & Artifacts")
                .accelerator("CmdOrCtrl+Shift+F")
                .build(app)?,
        )
        .separator()
        .item(
            &MenuItemBuilder::with_id("view-workbench", "Lyric Workbench")
                .accelerator("CmdOrCtrl+1")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("view-diff", "Side-by-Side Diff Studio")
                .accelerator("CmdOrCtrl+2")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("view-vault", "Approved AI Model Vault")
                .accelerator("CmdOrCtrl+3")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("command-palette", "Command Palette…")
                .accelerator("CmdOrCtrl+K")
                .build(app)?,
        )
        .build()?;

    let window_submenu = SubmenuBuilder::new(app, "Window")
        .item(&PredefinedMenuItem::minimize(app, None)?)
        .item(&PredefinedMenuItem::maximize(app, None)?)
        .separator()
        .item(&PredefinedMenuItem::close_window(app, None)?)
        .build()?;

    MenuBuilder::new(app)
        .item(&app_submenu)
        .item(&file_submenu)
        .item(&edit_submenu)
        .item(&studio_submenu)
        .item(&window_submenu)
        .build()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let db_path = resolve_app_data_dir().join("rewrite_studio.sqlite");
    let database = Database::open(&db_path).expect("Failed opening Rewrite Studio SQLite database");
    let runtime_mgr = Arc::new(RuntimeManager::default());
    let runtime_for_exit = runtime_mgr.clone();

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::init())
        .manage(AppState {
            db: database,
            downloads: Arc::new(ModelDownloadState::default()),
            runtime: runtime_mgr,
        })
        .setup(|app| {
            if let Ok(menu) = build_native_menu(app) {
                let _ = app.set_menu(menu);
            }
            app.on_menu_event(|app_handle, event| {
                let _ = app_handle.emit("menu-action", event.id().as_ref());
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_system_capabilities,
            list_songs,
            save_song,
            delete_song,
            list_revisions,
            add_revision,
            load_settings,
            save_settings,
            sanitize_lyrics,
            list_models,
            inspect_hf_repo,
            download_model,
            download_custom_hf_model,
            cancel_model_download,
            verify_model_integrity,
            import_local_model,
            delete_model,
            get_runtime_status,
            install_runtime,
            start_runtime,
            stop_runtime,
            run_ai_rewrite,
            cancel_ai_rewrite,
            test_external_ai_server,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Rewrite Studio");

    app.run(move |_app_handle, event| {
        if matches!(event, RunEvent::Exit | RunEvent::ExitRequested { .. }) {
            runtime_for_exit.stop();
        }
    });
}
