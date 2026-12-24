// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Embed the large offline assets in the executable only. Expanding this
    // macro in the desktop library also serializes them into its rlib metadata.
    stvorhy_lib::run_with_context(tauri::generate_context!())
}
