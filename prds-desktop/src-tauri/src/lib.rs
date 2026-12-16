fn decode_base64(input: &str) -> Result<Vec<u8>, String> {
    const TABLE: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = Vec::new();
    let mut buf = 0u32;
    let mut bits = 0;
    for &b in input.as_bytes() {
        if b == b'=' || b.is_ascii_whitespace() {
            continue;
        }
        let val = match TABLE.iter().position(|&x| x == b) {
            Some(idx) => idx as u32,
            None => return Err("Invalid base64 character".to_string()),
        };
        buf = (buf << 6) | val;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((buf >> bits) as u8);
        }
    }
    Ok(out)
}

const ALLOWED_EXPORT_EXTENSIONS: &[&str] = &["xlsx", "xls", "csv", "pdf", "json", "txt"];

fn sanitize_export_filename(filename: &str) -> Result<String, String> {
    let trimmed = filename.trim();
    if trimmed.is_empty() {
        return Err("Export filename cannot be empty".to_string());
    }

    let file_name = std::path::Path::new(trimmed)
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| "Invalid export filename".to_string())?;

    if file_name.contains("..") || file_name.contains('/') || file_name.contains('\\') {
        return Err("Path traversal in export filename is not allowed".to_string());
    }

    let ext = std::path::Path::new(file_name)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    if !ALLOWED_EXPORT_EXTENSIONS.contains(&ext.as_str()) {
        return Err(format!("Unsupported export file extension: .{}", ext));
    }

    Ok(file_name.to_string())
}

fn get_user_home_dir() -> std::path::PathBuf {
    std::env::var("USERPROFILE")
        .or_else(|_| std::env::var("HOME"))
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir())
}

fn allowed_export_roots() -> Vec<std::path::PathBuf> {
    let home = get_user_home_dir();
    vec![
        home.join("Downloads"),
        home.join("Documents"),
        home.join("Desktop"),
    ]
}

fn normalize_path_resolving_existing_ancestor(path: &std::path::Path) -> Result<std::path::PathBuf, String> {
    if path
        .components()
        .any(|c| matches!(c, std::path::Component::ParentDir))
    {
        return Err("Parent directory traversal is not allowed".to_string());
    }
    if path.exists() {
        return std::fs::canonicalize(path)
            .map_err(|e| format!("Failed to resolve path {}: {}", path.display(), e));
    }
    let mut existing_ancestor = path.to_path_buf();
    let mut tail: Vec<std::ffi::OsString> = Vec::new();
    while !existing_ancestor.exists() {
        let name = existing_ancestor
            .file_name()
            .ok_or_else(|| format!("Invalid export directory path: {}", path.display()))?;
        tail.push(name.to_os_string());
        if !existing_ancestor.pop() {
            return Err(format!("No existing root ancestor for path: {}", path.display()));
        }
    }
    let mut resolved = std::fs::canonicalize(&existing_ancestor)
        .map_err(|e| format!("Failed to resolve ancestor {}: {}", existing_ancestor.display(), e))?;
    for seg in tail.into_iter().rev() {
        resolved.push(seg);
    }
    Ok(resolved)
}

fn is_path_within_allowed_roots(candidate: &std::path::Path) -> Result<bool, String> {
    let resolved_candidate = normalize_path_resolving_existing_ancestor(candidate)?;
    for root in allowed_export_roots() {
        if let Ok(resolved_root) = std::fs::canonicalize(&root) {
            if resolved_candidate.starts_with(&resolved_root) {
                return Ok(true);
            }
        }
        if resolved_candidate.starts_with(&root) {
            return Ok(true);
        }
    }
    Ok(false)
}

fn validate_export_filepath(file_path: &str) -> Result<std::path::PathBuf, String> {
    let path = std::path::Path::new(file_path.trim());
    if !path.exists() || !path.is_file() {
        return Err(format!("Export file not found: {}", file_path));
    }

    for component in path.components() {
        if matches!(component, std::path::Component::ParentDir) {
            return Err("Parent directory traversal is not allowed".to_string());
        }
    }

    let canonical_path = std::fs::canonicalize(path)
        .map_err(|e| format!("Failed to resolve export file path: {}", e))?;

    if !is_path_within_allowed_roots(&canonical_path)? {
        return Err("Export file path is outside allowed user export folders".to_string());
    }

    let ext = canonical_path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    if !ALLOWED_EXPORT_EXTENSIONS.contains(&ext.as_str()) {
        return Err(format!("Refusing to open non-export file type: .{}", ext));
    }

    Ok(canonical_path)
}

fn resolve_export_directory(custom_folder: Option<&str>) -> Result<std::path::PathBuf, String> {
    let downloads_dir = get_user_home_dir().join("Downloads");

    let candidate = match custom_folder {
        Some(folder) if !folder.trim().is_empty() => {
            let trimmed = folder.trim();
            let p = std::path::Path::new(trimmed);
            if p.components().any(|c| matches!(c, std::path::Component::ParentDir)) {
                return Err("Parent directory traversal is not allowed in export folder".to_string());
            }
            if p.is_absolute() {
                p.to_path_buf()
            } else {
                let lower = trimmed.to_lowercase();
                if lower.starts_with("downloads\\") || lower.starts_with("downloads/") {
                    downloads_dir.join(&trimmed[10..])
                } else if lower == "downloads" {
                    downloads_dir.clone()
                } else {
                    downloads_dir.join(trimmed)
                }
            }
        }
        _ => downloads_dir.join("PRDS_Exports"),
    };

    if !is_path_within_allowed_roots(&candidate)? {
        return Err(
            "Custom export folder must stay inside Downloads, Documents, or Desktop".to_string(),
        );
    }

    Ok(candidate)
}

fn get_unique_filepath(target_dir: &std::path::Path, filename: &str) -> (std::path::PathBuf, String) {
    let path = std::path::Path::new(filename);
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or(filename);
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("");

    let base_root = match stem.rfind(" (") {
        Some(idx) if stem.ends_with(')') => {
            let num_part = &stem[idx + 2..stem.len() - 1];
            if num_part.chars().all(|c| c.is_ascii_digit()) {
                stem[..idx].trim()
            } else {
                stem
            }
        }
        _ => stem,
    };

    let ext_suffix = if ext.is_empty() {
        String::new()
    } else {
        format!(".{}", ext)
    };

    let initial_name = format!("{}{}", stem, ext_suffix);
    let initial_path = target_dir.join(&initial_name);
    if !initial_path.exists() {
        return (initial_path, initial_name);
    }

    let mut counter = 1;
    loop {
        let candidate_name = format!("{} ({}){}", base_root, counter, ext_suffix);
        let candidate_path = target_dir.join(&candidate_name);
        if !candidate_path.exists() {
            return (candidate_path, candidate_name);
        }
        counter += 1;
    }
}

#[tauri::command]
fn save_export_file(
    filename: String,
    base64_data: String,
    custom_folder: Option<String>,
) -> Result<String, String> {
    use std::io::Write;

    let safe_filename = sanitize_export_filename(&filename)?;
    let target_dir = resolve_export_directory(custom_folder.as_deref())?;

    std::fs::create_dir_all(&target_dir)
        .map_err(|e| format!("Failed to create export folder: {}", e))?;

    let canonical_dir = std::fs::canonicalize(&target_dir)
        .map_err(|e| format!("Failed to verify export folder: {}", e))?;
    if !is_path_within_allowed_roots(&canonical_dir)? {
        return Err("Refusing to write export outside allowed user folders".to_string());
    }

    let (file_path, _actual_name) = get_unique_filepath(&canonical_dir, &safe_filename);
    let bytes = decode_base64(&base64_data)?;

    let mut file = std::fs::File::create(&file_path)
        .map_err(|e| format!("Failed to create export file: {}", e))?;
    file.write_all(&bytes)
        .map_err(|e| format!("Failed to write export file: {}", e))?;

    Ok(file_path.to_string_lossy().to_string())
}

fn is_excel_or_spreadsheet_app_available(file_path: &str) -> bool {
    let ext = std::path::Path::new(file_path)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("");

    #[cfg(target_os = "windows")]
    {
        // 1. Check if excel.exe is registered in Windows App Paths
        if let Ok(output) = std::process::Command::new("reg")
            .args(["query", r"HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\excel.exe", "/ve"])
            .output()
        {
            if output.status.success() {
                let text = String::from_utf8_lossy(&output.stdout).to_lowercase();
                if text.contains(".exe") {
                    return true;
                }
            }
        }

        // 2. Check association via assoc <ext>
        let ext_with_dot = if ext.starts_with('.') {
            ext.to_string()
        } else {
            format!(".{}", ext)
        };

        if let Ok(output) = std::process::Command::new("cmd")
            .args(["/c", &format!("assoc {}", ext_with_dot)])
            .output()
        {
            if output.status.success() {
                let text = String::from_utf8_lossy(&output.stdout).to_lowercase();
                if text.contains("excel")
                    || text.contains("calc")
                    || text.contains("wps")
                    || text.contains("sheet")
                    || text.contains("planmaker")
                {
                    return true;
                }
            }
        }
    }

    false
}

#[tauri::command]
fn view_export_file(file_path: String, force_open_with: Option<bool>) -> Result<bool, String> {
    let validated_path = validate_export_filepath(&file_path)?;
    let validated_path_str = validated_path.to_string_lossy().to_string();

    let force_dialog = force_open_with.unwrap_or(false);

    #[cfg(target_os = "windows")]
    {
        if !force_dialog && is_excel_or_spreadsheet_app_available(&validated_path_str) {
            // Open directly via url.dll FileProtocolHandler (avoids cmd.exe shell parsing)
            let open_status = std::process::Command::new("rundll32.exe")
                .args(["url.dll,FileProtocolHandler", &validated_path_str])
                .status();

            match open_status {
                Ok(status) if status.success() => return Ok(true),
                _ => {
                    // Fall back to "Open with" dialog if direct open fails
                }
            }
        }

        // Launch Windows standard "How do you want to open this file?" dialog
        let spawn_result = std::process::Command::new("rundll32.exe")
            .args(["shell32.dll,OpenAs_RunDLL", &validated_path_str])
            .spawn();

        return spawn_result
            .map(|_| true)
            .map_err(|e| format!("Failed to open Open With dialog: {}", e));
    }

    #[cfg(not(target_os = "windows"))]
    {
        let status = std::process::Command::new("open")
            .arg(&validated_path_str)
            .status()
            .map_err(|e| format!("Failed to open file: {}", e))?;
        Ok(status.success())
    }
}

#[cfg(target_os = "windows")]
fn canonical_to_native_explorer_path(path: &std::path::Path) -> String {
    let raw = path.to_string_lossy();
    if let Some(unc) = raw.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{}", unc)
    } else if let Some(local) = raw.strip_prefix(r"\\?\") {
        local.to_string()
    } else {
        raw.into_owned()
    }
}

#[cfg(not(target_os = "windows"))]
fn canonical_to_native_explorer_path(path: &std::path::Path) -> String {
    path.to_string_lossy().into_owned()
}

#[tauri::command]
fn open_export_folder(custom_folder: Option<String>) -> Result<String, String> {
    let target_dir = resolve_export_directory(custom_folder.as_deref())?;

    std::fs::create_dir_all(&target_dir)
        .map_err(|e| format!("Failed to prepare export folder: {}", e))?;

    let canonical_dir = std::fs::canonicalize(&target_dir)
        .map_err(|e| format!("Failed to resolve export folder: {}", e))?;

    if !is_path_within_allowed_roots(&canonical_dir)? {
        return Err("Refusing to open folder outside allowed user export folders".to_string());
    }

    let native_path = canonical_to_native_explorer_path(&canonical_dir);

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer.exe")
            .arg(&native_path)
            .spawn()
            .map_err(|e| format!("Failed to open folder in File Explorer: {}", e))?;
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&native_path)
            .spawn()
            .map_err(|e| format!("Failed to open folder in Finder: {}", e))?;
    }

    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(&native_path)
            .spawn()
            .map_err(|e| format!("Failed to open folder in file manager: {}", e))?;
    }

    Ok(native_path)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    use tauri::Manager;

    let builder = tauri::Builder::default();

    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(
        |app, _argv, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        },
    ));

    builder
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_sql::Builder::default().build())
        .invoke_handler(tauri::generate_handler![
            save_export_file,
            view_export_file,
            open_export_folder
        ])
        .setup(|app| {
            #[cfg(any(windows, target_os = "linux"))]
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                app.deep_link().register_all()?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running PRDS desktop application");
}
