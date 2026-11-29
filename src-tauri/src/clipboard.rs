/// System clipboard. The editor cannot use `document.execCommand("paste")`
/// after a native menu event: that call is no longer a user paste gesture,
/// so WebKit drops it and nothing is inserted.

pub fn read_text() -> String {
    let Ok(mut clipboard) = arboard::Clipboard::new() else {
        return String::new();
    };
    clipboard.get_text().unwrap_or_default()
}

pub fn write_text(text: &str) -> Result<(), String> {
    let mut clipboard = arboard::Clipboard::new().map_err(|err| err.to_string())?;
    clipboard.set_text(text).map_err(|err| err.to_string())?;
    Ok(())
}

/// Save the clipboard image beside the document and return its relative path.
pub fn save_clipboard_image(document_path: &str) -> Result<String, String> {
    if document_path.trim().is_empty() {
        return Err("Save the document before pasting an image.".into());
    }
    let mut clipboard = arboard::Clipboard::new().map_err(|err| err.to_string())?;
    let image = clipboard
        .get_image()
        .map_err(|_| "The clipboard has no image.".to_string())?;
    let width = u32::try_from(image.width).map_err(|_| "The clipboard image is too large.".to_string())?;
    let height = u32::try_from(image.height).map_err(|_| "The clipboard image is too large.".to_string())?;
    let buffer = image::RgbaImage::from_raw(width, height, image.bytes.into_owned())
        .ok_or_else(|| "The clipboard image is incomplete.".to_string())?;
    let doc = std::path::Path::new(document_path);
    let dir = doc
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .ok_or_else(|| "Save the document before pasting an image.".to_string())?
        .join("images");
    std::fs::create_dir_all(&dir).map_err(|err| format!("Could not create {}: {err}", dir.display()))?;
    let millis = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or(0);
    let name = format!("paste-{millis}.png");
    let path = dir.join(&name);
    buffer
        .save(&path)
        .map_err(|err| format!("Could not save {}: {err}", path.display()))?;
    Ok(format!("images/{name}"))
}
