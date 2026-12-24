use tauri::Manager;
use tauri_plugin_sql::{Migration, MigrationKind};

mod drive_oauth;
mod mcp;
mod open_file;
mod scope;
mod secrets;
// Consumed by the next backup-engine slice; kept compiled now so its HTTP
// contract is tested before project traversal starts depending on it.
#[allow(dead_code)]
mod drive_client;

/// Schema migrations applied to the local SQLite database on startup. Keep
/// each migration immutable once shipped — edits to a previously released
/// version would desync existing users. Append new migrations with higher
/// version numbers instead.
fn sql_migrations() -> Vec<Migration> {
    vec![
    Migration {
      version: 1,
      description: "initial schema: projects, scenes, elements, characters, locations, beat board, workspaces",
      sql: include_str!("../migrations/0001_initial.sql"),
      kind: MigrationKind::Up,
    },
    Migration {
      version: 2,
      description: "vault support: projects.vault_path column",
      sql: include_str!("../migrations/0002_vault.sql"),
      kind: MigrationKind::Up,
    },
    Migration {
      version: 3,
      description: "vault backlinks index: note_links table",
      sql: include_str!("../migrations/0003_note_links.sql"),
      kind: MigrationKind::Up,
    },
    Migration {
      version: 4,
      description: "vault tags index: note_tags table",
      sql: include_str!("../migrations/0004_note_tags.sql"),
      kind: MigrationKind::Up,
    },
    Migration {
      version: 5,
      description: "AI provider BYO-key settings: ai_providers table (keys in OS keychain)",
      sql: include_str!("../migrations/0005_ai_providers.sql"),
      kind: MigrationKind::Up,
    },
    Migration {
      version: 6,
      description: "vault-as-knowledge: note_embeddings index for RAG retrieval",
      sql: include_str!("../migrations/0006_note_embeddings.sql"),
      kind: MigrationKind::Up,
    },
    Migration {
      version: 7,
      description: "vault-as-knowledge: project_knowledge scope mapping",
      sql: include_str!("../migrations/0007_project_knowledge.sql"),
      kind: MigrationKind::Up,
    },
    Migration {
      version: 8,
      description: "drop screenplay-only script_elements.character_id (always NULL, unused)",
      sql: include_str!("../migrations/0008_drop_element_character_id.sql"),
      kind: MigrationKind::Up,
    },
    Migration {
      version: 9,
      description: "sync foundation: deleted_at tombstones + updated_at on beat-board tables",
      sql: include_str!("../migrations/0009_sync.sql"),
      kind: MigrationKind::Up,
    },
    Migration {
      version: 10,
      description: "sync_state: per-project desktop sync engine state",
      sql: include_str!("../migrations/0010_sync_state.sql"),
      kind: MigrationKind::Up,
    },
    Migration {
      version: 11,
      description: "sync_outbox: incremental-push change log (only changed rows sync)",
      sql: include_str!("../migrations/0011_sync_outbox.sql"),
      kind: MigrationKind::Up,
    },
    Migration {
      version: 12,
      description: "vault_manifest: per-file content-hash base for path-keyed vault file sync",
      sql: include_str!("../migrations/0012_vault_sync.sql"),
      kind: MigrationKind::Up,
    },
    Migration {
      version: 13,
      description: "vault backup perf: manifest mtime/size fast-path + sync_state.notice",
      sql: include_str!("../migrations/0013_vault_backup_perf.sql"),
      kind: MigrationKind::Up,
    },
    Migration {
      version: 14,
      description: "beat-board drawing layer: one row per shape",
      sql: include_str!("../migrations/0014_drawings.sql"),
      kind: MigrationKind::Up,
    },
    Migration {
      version: 15,
      description: "org-owned projects held locally: projects.org_id",
      sql: include_str!("../migrations/0015_project_org.sql"),
      kind: MigrationKind::Up,
    },
    Migration {
      version: 16,
      description: "undo journal for destructive agent tool calls",
      sql: include_str!("../migrations/0016_agent_undo.sql"),
      kind: MigrationKind::Up,
    },
    Migration {
      version: 17,
      description: "google drive backup mappings and run state",
      sql: include_str!("../migrations/0017_drive_backup.sql"),
      kind: MigrationKind::Up,
    },
    Migration {
      version: 18,
      description: "explicit per-project Google Drive backup selection",
      sql: include_str!("../migrations/0018_drive_selection.sql"),
      kind: MigrationKind::Up,
    },
    Migration {
      version: 19,
      description: "project-owned TTRPG stat block schemas",
      sql: include_str!("../migrations/0019_ttrpg_stat_schemas.sql"),
      kind: MigrationKind::Up,
    },
    Migration {
      version: 20,
      description: "desktop project comments",
      sql: include_str!("../migrations/0020_local_comments.sql"),
      kind: MigrationKind::Up,
    },
    Migration {
      version: 21,
      description: "30-day recovery window for projects in removed personal workspaces",
      sql: include_str!("../migrations/0021_workspace_project_retention.sql"),
      kind: MigrationKind::Up,
    },
    Migration {
      version: 22,
      description: "desktop hosted comment sync",
      sql: include_str!("../migrations/0022_local_comment_sync.sql"),
      kind: MigrationKind::Up,
    },
    Migration {
      version: 23,
      description: "project-level document metadata",
      sql: include_str!("../migrations/0023_project_metadata.sql"),
      kind: MigrationKind::Up,
    },
    Migration {
      version: 24,
      description: "renumber elements that share a line position",
      sql: include_str!("../migrations/0024_unique_element_positions.sql"),
      kind: MigrationKind::Up,
    },
    Migration {
      version: 25,
      description: "renumber scenes that share a position",
      sql: include_str!("../migrations/0025_unique_scene_positions.sql"),
      kind: MigrationKind::Up,
    },
  ]
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // The native menu bar is intentionally omitted: the OS chrome doesn't
    // honour the in-app theme, and Inkwell's custom titlebar already
    // exposes the important actions. Keyboard shortcuts (Ctrl+N, etc.)
    // are re-registered on the JS side by `DesktopMenuBridge`.
    tauri::Builder::default()
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:inkwell.db", sql_migrations())
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .manage(open_file::PendingOpenFile::default())
        .manage(mcp::Bridge::default())
        .manage(drive_client::DriveSession::default())
        .invoke_handler(tauri::generate_handler![
            secrets::secret_set,
            secrets::secret_get,
            secrets::secret_delete,
            drive_oauth::google_drive_status,
            drive_oauth::google_drive_connect,
            drive_oauth::google_drive_disconnect,
            drive_client::google_drive_create_folder,
            drive_client::google_drive_file_exists,
            drive_client::google_drive_upsert_file,
            open_file::consume_pending_open_file,
            scope::allow_fs_dir,
            mcp::mcp_reply,
        ])
        .setup(|app| {
            // Paid platform certificates are not required for Tauri's cryptographic
            // update signatures. Keep update checks off on macOS, however, until the
            // app itself can be Developer ID signed and notarized.
            #[cfg(any(windows, target_os = "linux"))]
            app.handle()
                .plugin(tauri_plugin_updater::Builder::new().build())?;

            // Make sure the window advertises the bundle icon on platforms that
            // look at the window's own icon (most Linux WMs, Windows taskbar).
            // Without this the taskbar often falls back to a generic icon in
            // dev mode where no .desktop file is installed.
            if let Some(icon) = app.default_window_icon().cloned() {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.set_icon(icon);
                }
            }

            // Windows + Linux deliver a double-clicked file as a CLI arg on
            // launch. macOS uses RunEvent::Opened (handled below) once the
            // event loop is running, so this scan is a no-op there.
            if let Some(path) = open_file::detect_open_file_arg(std::env::args()) {
                open_file::record_pending(&app.handle(), path);
            }

            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            // The MCP bridge is an extra: if it can't bind or can't record its
            // handshake, the writer's app still opens. Say so on stderr rather
            // than failing the launch.
            match mcp::start(&app.handle()) {
                Ok(port) => log::info!("MCP bridge listening on 127.0.0.1:{port}"),
                Err(err) => eprintln!("MCP bridge unavailable: {err}"),
            }

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|_app_handle, _event| {
            // RunEvent::Opened fires on macOS / iOS when the user double-clicks
            // an associated file for an already-running app. The variant is
            // gated by Tauri behind those targets, so we only build the match
            // arm there. Windows + Linux receive the path via CLI args and
            // the setup() scan above is enough.
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            if let tauri::RunEvent::Opened { urls } = _event {
                for url in urls {
                    if let Ok(path) = url.to_file_path() {
                        if let Some(s) = path.to_str() {
                            open_file::record_pending(_app_handle, s.to_string());
                        }
                    }
                }
            }
        });
}
