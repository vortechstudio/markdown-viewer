use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::State;
use walkdir::WalkDir;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;

use crate::models::workspace::Workspace;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResult {
    pub name: String,
    pub path: String,
    pub line_number: usize,
    pub excerpt: String,
}

#[tauri::command]
pub fn set_workspace(path: String, workspace: State<'_, Workspace>) -> Result<String, String> {
    let root = PathBuf::from(path)
        .canonicalize()
        .map_err(|e| format!("Impossible d'ouvrir le dossier : {e}"))?;

    if !root.is_dir() {
        return Err("Le chemin sélectionné n'est pas un dossier.".into());
    }

    let mut current = workspace.root.lock().map_err(|e| e.to_string())?;

    *current = Some(root.clone());

    Ok(root.to_string_lossy().to_string())
}

#[tauri::command]
pub fn list_entries(workspace: State<'_, Workspace>) -> Result<Vec<FileEntry>, String> {
    let current = workspace.root.lock().map_err(|e| e.to_string())?;

    let root = current
        .as_ref()
        .ok_or("Aucun dossier de documentation ouvert.")?;

    let mut entries = Vec::new();

    for entry in WalkDir::new(root)
        .min_depth(1)
        .follow_links(false)
        .into_iter()
        .filter_map(Result::ok)
    {
        let path = entry.path();

        let is_dir = entry.file_type().is_dir();

        // On ignore les fichiers qui ne sont pas du Markdown.
        if !is_dir && !is_markdown(path) {
            continue;
        }

        let relative = path.strip_prefix(root).map_err(|e| e.to_string())?;

        entries.push(FileEntry {
            name: entry.file_name().to_string_lossy().to_string(),
            path: relative.to_string_lossy().replace('\\', "/"),
            is_dir,
        });
    }

    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    Ok(entries)
}

#[tauri::command]
pub fn read_markdown(path: String, workspace: State<'_, Workspace>) -> Result<String, String> {
    let current = workspace.root.lock().map_err(|e| e.to_string())?;

    let root = current
        .as_ref()
        .ok_or("Aucun dossier de documentation ouvert.")?;

    let requested = Path::new(&path);

    if requested.is_absolute() {
        return Err("Un chemin relatif est attendu.".into());
    }

    let target = root
        .join(requested)
        .canonicalize()
        .map_err(|e| format!("Impossible de lire le fichier : {e}"))?;

    if !target.starts_with(root) {
        return Err("Accès refusé : fichier hors du dossier de travail.".into());
    }

    if !target.is_file() || !is_markdown(&target) {
        return Err("Le fichier demandé n'est pas un document Markdown.".into());
    }

    fs::read_to_string(target).map_err(|e| format!("Erreur de lecture : {e}"))
}

fn is_markdown(path: &Path) -> bool {
    matches!(
        path.extension()
            .and_then(|ext| ext.to_str())
            .map(|ext| ext.to_ascii_lowercase())
            .as_deref(),
        Some("md" | "markdown")
    )
}
#[tauri::command]
pub fn write_markdown(
    path: String,
    content: String,
    workspace: State<'_, Workspace>,
) -> Result<(), String> {
    let current = workspace.root.lock().map_err(|e| e.to_string())?;

    let root = current
        .as_ref()
        .ok_or("Aucun dossier de documentation ouvert.")?;

    let requested = Path::new(&path);

    if requested.is_absolute() {
        return Err("Un chemin relatif est attendu.".into());
    }

    let target = root
        .join(requested)
        .canonicalize()
        .map_err(|e| format!("Impossible d'accéder au fichier : {e}"))?;

    if !target.starts_with(root) {
        return Err("Accès refusé : fichier hors du dossier de travail.".into());
    }

    if !target.is_file() || !is_markdown(&target) {
        return Err("Le fichier demandé n'est pas un document Markdown.".into());
    }

    fs::write(&target, content).map_err(|e| format!("Erreur d'écriture : {e}"))?;

    Ok(())
}

#[tauri::command]
pub fn read_workspace_image(
    markdown_path: String,
    image_path: String,
    workspace: State<'_, Workspace>,
) -> Result<String, String> {
    let current = workspace.root.lock().map_err(|e| e.to_string())?;

    let root = current
        .as_ref()
        .ok_or("Aucun dossier de documentation ouvert.")?;

    // Vérification du document Markdown de référence.
    let markdown_requested = Path::new(&markdown_path);

    if markdown_requested.is_absolute() {
        return Err("Un chemin relatif est attendu pour le document Markdown.".into());
    }

    let markdown_target = root
        .join(markdown_requested)
        .canonicalize()
        .map_err(|e| format!("Impossible d'accéder au document Markdown : {e}"))?;

    if !markdown_target.starts_with(root)
        || !markdown_target.is_file()
        || !is_markdown(&markdown_target)
    {
        return Err("Document Markdown invalide ou hors du workspace.".into());
    }

    // Vérification du chemin de l'image.
    if image_path.is_empty()
        || image_path.contains('\\')
        || image_path.contains(':')
        || image_path.starts_with("//")
    {
        return Err("Chemin d'image invalide.".into());
    }

    // Un chemin commençant par / est relatif à la racine du workspace.
    // Sinon, il est relatif au dossier du document Markdown.
    let mut requested = if image_path.starts_with('/') {
        root.clone()
    } else {
        markdown_target
            .parent()
            .ok_or("Impossible de déterminer le dossier du document.")?
            .to_path_buf()
    };

    for segment in image_path.trim_start_matches('/').split('/') {
        if segment.is_empty() || segment == "." {
            continue;
        }

        requested.push(segment);
    }

    let target = requested
        .canonicalize()
        .map_err(|e| format!("Impossible de lire l'image : {e}"))?;

    // Protection contre les chemins sortant du workspace, y compris les liens symboliques.
    if !target.starts_with(root) {
        return Err("Accès refusé : image hors du dossier de travail.".into());
    }

    if !target.is_file() {
        return Err("Le chemin demandé ne correspond pas à un fichier.".into());
    }

    // Détermination du type MIME.
    let mime = match target
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_ascii_lowercase())
        .as_deref()
    {
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        Some("svg") => "image/svg+xml",
        _ => return Err("Format d'image non pris en charge.".into()),
    };

    let bytes = fs::read(&target)
        .map_err(|e| format!("Erreur de lecture de l'image : {e}"))?;

    let encoded = STANDARD.encode(bytes);

    Ok(format!("data:{mime};base64,{encoded}"))
}
#[tauri::command]
pub fn search_markdown(
    query: String,
    workspace: State<'_, Workspace>,
) -> Result<Vec<SearchResult>, String> {
    const MAX_RESULTS: usize = 200;
    const MAX_EXCERPT_LENGTH: usize = 240;

    let query = query.trim().to_lowercase();

    if query.is_empty() {
        return Ok(Vec::new());
    }

    let current = workspace.root.lock().map_err(|e| e.to_string())?;

    let root = current
        .as_ref()
        .ok_or("Aucun dossier de documentation ouvert.")?;

    let mut results = Vec::new();

    for entry in WalkDir::new(root)
        .follow_links(false)
        .into_iter()
        .filter_map(Result::ok)
    {
        let path = entry.path();

        if !entry.file_type().is_file() || !is_markdown(path) {
            continue;
        }

        let content = match fs::read_to_string(path) {
            Ok(content) => content,
            Err(_) => continue,
        };

        for (index, line) in content.lines().enumerate() {
            if !line.to_lowercase().contains(&query) {
                continue;
            }

            let excerpt: String = line.chars()
                .take(MAX_EXCERPT_LENGTH)
                .collect();

            let excerpt = if line.chars().count() > MAX_EXCERPT_LENGTH {
                format!("{excerpt}…")
            } else {
                excerpt
            };

            let relative_path = path
                .strip_prefix(root)
                .map_err(|e| e.to_string())?;

            results.push(SearchResult {
                name: entry.file_name().to_string_lossy().to_string(),
                path: relative_path.to_string_lossy().replace('\\', "/"),
                line_number: index + 1,
                excerpt,
            });

            if results.len() >= MAX_RESULTS {
                return Ok(results);
            }
        }
    }

    Ok(results)
}

#[tauri::command]
pub fn resolve_workspace_file(
    markdown_path: String,
    resource_path: String,
    workspace: State<'_, Workspace>,
) -> Result<String, String> {
    let current = workspace.root.lock().map_err(|e| e.to_string())?;

    let root = current
        .as_ref()
        .ok_or("Aucun dossier de documentation ouvert.")?;

    let resource = Path::new(&resource_path);

    // Refuse les chemins absolus et les chemins Windows.
    if resource.is_absolute()
        || resource_path.contains('\\')
        || resource_path.contains(':')
    {
        return Err("Chemin de ressource invalide.".into());
    }

    // Résolution du dossier contenant le document Markdown.
    let markdown_file = root
        .join(&markdown_path)
        .canonicalize()
        .map_err(|e| format!("Document Markdown introuvable : {e}"))?;

    if !markdown_file.starts_with(root) || !markdown_file.is_file() {
        return Err("Document Markdown invalide.".into());
    }

    let parent = markdown_file
        .parent()
        .ok_or("Impossible de déterminer le dossier du document.")?;

    // Résolution de la ressource relativement au document courant.
    let target = parent
        .join(resource)
        .canonicalize()
        .map_err(|e| format!("Ressource introuvable : {e}"))?;

    // Vérification que la ressource reste dans le workspace.
    if !target.starts_with(root) {
        return Err("Accès refusé : ressource située hors du workspace.".into());
    }

    if !target.is_file() {
        return Err("La ressource demandée n'est pas un fichier.".into());
    }

    Ok(target.to_string_lossy().to_string())
}