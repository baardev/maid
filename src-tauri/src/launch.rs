//! Command-line file to open. Used by the desktop launcher and "Open with".

use std::path::PathBuf;

/// First file argument after the program name.
///
/// Flags are ignored. A `file://` URI is accepted. `Ok(None)` means the app
/// was started with no file. `Err` means a path was given but is not a file.
pub fn from_args<I, S>(args: I) -> Result<Option<PathBuf>, String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    let mut args = args.into_iter();
    let _argv0 = args.next();
    let mut requested: Option<String> = None;
    for arg in args {
        let arg = arg.as_ref();
        if arg == "--" || arg.starts_with('-') {
            continue;
        }
        requested = Some(arg.to_string());
        break;
    }
    let Some(raw) = requested else {
        return Ok(None);
    };
    let path = normalize(&raw).ok_or_else(|| format!("Could not read the path {raw}"))?;
    if path.is_file() {
        Ok(Some(path))
    } else {
        Err(format!("Not a file: {}", path.display()))
    }
}

fn normalize(arg: &str) -> Option<PathBuf> {
    let decoded = if arg.starts_with("file:") {
        file_uri_path(arg)?
    } else {
        arg.to_string()
    };
    let path = PathBuf::from(&decoded);
    if path.is_absolute() {
        Some(path)
    } else {
        Some(std::env::current_dir().ok()?.join(path))
    }
}

fn file_uri_path(arg: &str) -> Option<String> {
    let rest = arg.strip_prefix("file:")?;
    let rest = if let Some(host_and_path) = rest.strip_prefix("//") {
        if let Some(path) = host_and_path.strip_prefix("localhost") {
            path
        } else if host_and_path.starts_with('/') {
            host_and_path
        } else {
            return None;
        }
    } else {
        rest
    };
    let path = percent_decode(rest);
    if path.is_empty() { None } else { Some(path) }
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(byte) = u8::from_str_radix(
                std::str::from_utf8(&bytes[i + 1..i + 3]).unwrap_or(""),
                16,
            ) {
                out.push(byte);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    use super::file_uri_path;

    #[test]
    fn decodes_a_local_file_uri() {
        assert_eq!(
            file_uri_path("file:///home/jw/My%20Book.md").as_deref(),
            Some("/home/jw/My Book.md")
        );
        assert_eq!(
            file_uri_path("file://localhost/home/jw/a.md").as_deref(),
            Some("/home/jw/a.md")
        );
    }
}
