// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(target_os = "linux")]
    keep_text_sharp();

    app_lib::run();
}

/// WebKitGTK's accelerated compositor softens text inside scrolling layers on
/// some Linux desktops, so turn it off, before Tauri creates the webview.
/// Not on older engines: 2.50, which the AppImage carries, then takes about
/// 85 ms to draw each letter, and a held key runs on for seconds.
#[cfg(target_os = "linux")]
fn keep_text_sharp() {
    extern "C" {
        // From libwebkit2gtk, which wry already links.
        fn webkit_get_major_version() -> std::ffi::c_uint;
        fn webkit_get_minor_version() -> std::ffi::c_uint;
    }
    // SAFETY: both take nothing and return a constant of the loaded library.
    let version = unsafe { (webkit_get_major_version(), webkit_get_minor_version()) };
    if version >= (2, 54) && std::env::var_os("WEBKIT_DISABLE_COMPOSITING_MODE").is_none() {
        std::env::set_var("WEBKIT_DISABLE_COMPOSITING_MODE", "1");
    }
}
