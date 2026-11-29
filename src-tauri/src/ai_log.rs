//! CSV log of AI calls.
//!
//! One row is appended for every call to a model, so a command that falls back
//! to the secondary model writes two rows. The log holds the prompt (the
//! instruction), the model, the token counts, and the cost in USD. It does not
//! hold the document text that was sent; `input_chars` records its length.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

/// Column names, in the order of the values written by [`append`].
pub const HEADER: &str =
    "timestamp_utc,command,model,query,status,error,input_chars,prompt_tokens,completion_tokens,cost_usd";

/// Token counts and cost that a service reports for one call.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Usage {
    pub prompt_tokens: Option<u64>,
    pub completion_tokens: Option<u64>,
    /// Cost in USD. OpenRouter reports it for each call. Local models cost `0`.
    pub cost: Option<f64>,
}

/// One call to one model.
pub struct Entry<'a> {
    /// Label of the AI command, such as `Improve Clarity` or `Custom`.
    pub command: &'a str,
    pub model: &'a str,
    /// The prompt sent with the text.
    pub query: &'a str,
    /// `None` when the call succeeded, otherwise the error message.
    pub error: Option<&'a str>,
    /// Length of the document text sent, in characters.
    pub input_chars: usize,
    pub usage: Option<&'a Usage>,
}

/// Quote a CSV field when it holds a comma, a quote, or a line break.
pub fn csv_field(value: &str) -> String {
    if value.contains([',', '"', '\n', '\r']) {
        format!("\"{}\"", value.replace('"', "\"\""))
    } else {
        value.to_string()
    }
}

/// The current time as `2026-11-29T14:46:12Z`.
pub fn timestamp_utc() -> String {
    let seconds = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs())
        .unwrap_or(0);
    format_utc(seconds)
}

/// Format seconds since 1970-01-01 as an ISO 8601 UTC time.
pub fn format_utc(seconds: u64) -> String {
    let days = (seconds / 86_400) as i64;
    let rest = seconds % 86_400;
    // Civil date from a day count (Howard Hinnant's algorithm).
    let shifted = days + 719_468;
    let era = shifted.div_euclid(146_097);
    let day_of_era = shifted.rem_euclid(146_097);
    let year_of_era =
        (day_of_era - day_of_era / 1_460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let month_index = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * month_index + 2) / 5 + 1;
    let month = if month_index < 10 { month_index + 3 } else { month_index - 9 };
    let year = year_of_era + era * 400 + i64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}Z",
        rest / 3_600,
        rest % 3_600 / 60,
        rest % 60
    )
}

/// One CSV line for `entry`, without the trailing newline.
pub fn row(entry: &Entry, timestamp: &str) -> String {
    let number = |value: Option<u64>| value.map(|n| n.to_string()).unwrap_or_default();
    let usage = entry.usage.cloned().unwrap_or_default();
    let cost = usage.cost.map(|cost| cost.to_string()).unwrap_or_default();
    [
        timestamp.to_string(),
        csv_field(entry.command),
        csv_field(entry.model),
        csv_field(entry.query),
        if entry.error.is_none() { "ok" } else { "error" }.to_string(),
        csv_field(entry.error.unwrap_or("")),
        entry.input_chars.to_string(),
        number(usage.prompt_tokens),
        number(usage.completion_tokens),
        cost,
    ]
    .join(",")
}

/// Append `entry` to the CSV file at `path`. The file and its folder are
/// created on first use, and the header row is written first.
///
/// # Errors
/// Returns the I/O error when the file cannot be created or written.
pub fn append(path: &Path, entry: &Entry) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let empty = fs::metadata(path).map(|meta| meta.len() == 0).unwrap_or(true);
    let mut file = OpenOptions::new().create(true).append(true).open(path)?;
    if empty {
        writeln!(file, "{HEADER}")?;
    }
    writeln!(file, "{}", row(entry, &timestamp_utc()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quotes_fields_that_need_it() {
        assert_eq!(csv_field("plain"), "plain");
        assert_eq!(csv_field("a,b"), "\"a,b\"");
        assert_eq!(csv_field("say \"hi\""), "\"say \"\"hi\"\"\"");
        assert_eq!(csv_field("two\nlines"), "\"two\nlines\"");
    }

    #[test]
    fn formats_utc_times() {
        assert_eq!(format_utc(0), "1970-01-01T00:00:00Z");
        assert_eq!(format_utc(951_782_400), "2000-02-29T00:00:00Z");
        assert_eq!(format_utc(1_709_251_199), "2024-02-29T23:59:59Z");
        assert_eq!(format_utc(1_795_114_854), "2026-11-19T19:00:54Z");
        assert_eq!(format_utc(4_102_444_799), "2099-12-31T23:59:59Z");
    }

    #[test]
    fn writes_a_row_with_usage() {
        let usage = Usage { prompt_tokens: Some(120), completion_tokens: Some(45), cost: Some(0.0001277694) };
        let entry = Entry {
            command: "Custom",
            model: "z-ai/glm-5.3-flash",
            query: "Rewrite, briefly",
            error: None,
            input_chars: 900,
            usage: Some(&usage),
        };
        assert_eq!(
            row(&entry, "2026-11-29T14:46:12Z"),
            "2026-11-29T14:46:12Z,Custom,z-ai/glm-5.3-flash,\"Rewrite, briefly\",ok,,900,120,45,0.0001277694"
        );
    }

    #[test]
    fn writes_a_failed_call_without_usage() {
        let entry = Entry {
            command: "Spell",
            model: "m",
            query: "q",
            error: Some("OpenRouter request failed: 402"),
            input_chars: 5,
            usage: None,
        };
        assert_eq!(
            row(&entry, "t"),
            "t,Spell,m,q,error,OpenRouter request failed: 402,5,,,"
        );
    }

    #[test]
    fn appends_with_one_header() {
        let dir = std::env::temp_dir().join(format!("maid-ai-log-{}", std::process::id()));
        let path = dir.join("nested").join("ai_log.csv");
        let entry = Entry { command: "c", model: "m", query: "q", error: None, input_chars: 1, usage: None };
        append(&path, &entry).unwrap();
        append(&path, &entry).unwrap();
        let text = fs::read_to_string(&path).unwrap();
        let lines: Vec<_> = text.lines().collect();
        assert_eq!(lines.len(), 3);
        assert_eq!(lines[0], HEADER);
        let _ = fs::remove_dir_all(&dir);
    }
}
