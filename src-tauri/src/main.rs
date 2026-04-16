#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs;
use tauri::Manager;

// ==========================================
// CLES DE CHIFFREMENT (Existantes)
// ==========================================
#[tauri::command]
fn save_private_key(id: String, key: String, app_handle: tauri::AppHandle) -> Result<(), String> {
    let mut path = app_handle.path().app_local_data_dir().map_err(|e| e.to_string())?;
    path.push("keys_v2");
    fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    path.push(format!("{}.key", id));
    fs::write(path, key).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn get_private_key(id: String, app_handle: tauri::AppHandle) -> Result<String, String> {
    let mut path = app_handle.path().app_local_data_dir().map_err(|e| e.to_string())?;
    path.push("keys_v2");
    path.push(format!("{}.key", id));
    fs::read_to_string(path).map_err(|_| "Clé privée introuvable.".to_string())
}

// ==========================================
// CLES DE SIGNATURE (Nouvelles)
// ==========================================
#[tauri::command]
fn save_signing_key(id: String, key: String, app_handle: tauri::AppHandle) -> Result<(), String> {
    let mut path = app_handle.path().app_local_data_dir().map_err(|e| e.to_string())?;
    path.push("keys_v2");
    fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    // On l'enregistre sous un nom différent pour ne pas écraser l'autre !
    path.push(format!("{}_signing.key", id));
    fs::write(path, key).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn get_signing_key(id: String, app_handle: tauri::AppHandle) -> Result<String, String> {
    let mut path = app_handle.path().app_local_data_dir().map_err(|e| e.to_string())?;
    path.push("keys_v2");
    path.push(format!("{}_signing.key", id));
    fs::read_to_string(path).map_err(|_| "Clé de signature introuvable.".to_string())
}

// ==========================================
// SESSION
// ==========================================
#[tauri::command]
fn check_active_session(app_handle: tauri::AppHandle) -> Result<Option<String>, String> {
    let mut path = app_handle.path().app_local_data_dir().map_err(|e| e.to_string())?;
    path.push("keys_v2");

    if !path.exists() { return Ok(None); }

    let entries = fs::read_dir(path).map_err(|e| e.to_string())?;
    for entry in entries {
        let entry = entry.map_err(|e| e.to_string())?;
        let name = entry.file_name().into_string().map_err(|_| "Erreur nom fichier")?;
        
        // CORRECTION ICI : On s'assure de lire le fichier ".key" mais PAS le "_signing.key" 
        // sinon il croira que ton ID est "AE-XXX_signing" !
        if name.ends_with(".key") && !name.ends_with("_signing.key") {
            return Ok(Some(name.replace(".key", "")));
        }
    }
    Ok(None)
}

fn main() {
    tauri::Builder::default()
        // On déclare TOUTES nos commandes ici pour que main.js puisse les appeler
        .invoke_handler(tauri::generate_handler![
            save_private_key, 
            get_private_key, 
            save_signing_key,    // <- Ajout
            get_signing_key,     // <- Ajout
            check_active_session
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}