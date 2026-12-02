#![cfg_attr(
    all(not(debug_assertions), target_os = "windows"),
    windows_subsystem = "windows"
)]

use base64::{engine::general_purpose::STANDARD, Engine};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::{
    env, fs,
    io::{self, Read},
    path::{Path, PathBuf},
    process::{Command, Output, Stdio},
    thread,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager};

const MAX_METADATA_OUTPUT: usize = 32 * 1024 * 1024;
const MAX_ERROR_OUTPUT: usize = 64 * 1024;
const EXIFTOOL_TIMEOUT: Duration = Duration::from_secs(120);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MetadataTag {
    key: String,
    group: String,
    name: String,
    value: Value,
    section: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct GpsInfo {
    latitude: Option<String>,
    longitude: Option<String>,
    latitude_decimal: Option<f64>,
    longitude_decimal: Option<f64>,
    altitude: Option<String>,
    timestamp: Option<String>,
    direction: Option<String>,
    positioning_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MetadataRecord {
    path: String,
    file_name: String,
    format: String,
    file_size: u64,
    modified: String,
    width: Option<u32>,
    height: Option<u32>,
    color_space: Option<String>,
    camera_model: Option<String>,
    date_taken: Option<String>,
    gps: GpsInfo,
    tags: Vec<MetadataTag>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExportRequest {
    path: String,
    format: String,
    records: Vec<MetadataRecord>,
}

#[tauri::command]
async fn inspect_image(app: AppHandle, path: String) -> Result<MetadataRecord, String> {
    tauri::async_runtime::spawn_blocking(move || inspect_image_sync(&app, &path))
        .await
        .map_err(|error| format!("Metadata worker failed: {error}"))?
}

fn inspect_image_sync(app: &AppHandle, source: &str) -> Result<MetadataRecord, String> {
    let path = PathBuf::from(source);
    let metadata =
        fs::metadata(&path).map_err(|error| format!("Cannot read image file: {error}"))?;
    if !metadata.is_file() {
        return Err("The selected path is not a regular file.".to_string());
    }

    let executable = resolve_exiftool(app)?;
    let output = run_exiftool(&executable, &["-json", "-G1", "-a", "-s", "--"], &path)?;
    if !output.status.success() {
        return Err(exiftool_error(&output));
    }

    let documents: Value = serde_json::from_slice(&output.stdout)
        .map_err(|error| format!("ExifTool returned invalid metadata JSON: {error}"))?;
    let document = documents
        .as_array()
        .and_then(|items| items.first())
        .and_then(Value::as_object)
        .ok_or_else(|| "ExifTool did not return metadata for this file.".to_string())?;

    let format = find_value(document, "FileType")
        .map(value_as_string)
        .ok_or_else(|| "Could not determine the image's actual file format.".to_string())?;
    if !is_supported_format(&format) {
        return Err(format!("Unsupported image format detected: {format}."));
    }

    let tags = document
        .iter()
        .map(|(raw_key, value)| make_tag(raw_key, value.clone()))
        .collect::<Vec<_>>();
    let gps = build_gps(&tags);
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("Image")
        .to_string();
    let modified = metadata
        .modified()
        .map(DateTime::<Utc>::from)
        .map(|date| date.to_rfc3339())
        .unwrap_or_default();
    let width = find_tag(&tags, &["ImageWidth", "ExifImageWidth", "SourceImageWidth"])
        .and_then(tag_value)
        .and_then(value_as_u32);
    let height = find_tag(
        &tags,
        &["ImageHeight", "ExifImageHeight", "SourceImageHeight"],
    )
    .and_then(tag_value)
    .and_then(value_as_u32);
    let color_space = find_tag(&tags, &["ColorSpace"])
        .and_then(tag_value)
        .map(value_as_string);
    let camera_model = find_tag(&tags, &["Model"])
        .and_then(tag_value)
        .map(value_as_string);
    let date_taken = find_tag(&tags, &["DateTimeOriginal", "CreateDate", "DateCreated"])
        .and_then(tag_value)
        .map(value_as_string);

    app.asset_protocol_scope()
        .allow_file(&path)
        .map_err(|error| format!("Could not enable the image preview: {error}"))?;

    Ok(MetadataRecord {
        path: path.to_string_lossy().to_string(),
        file_name,
        format: normalize_format(&format),
        file_size: metadata.len(),
        modified,
        width,
        height,
        color_space,
        camera_model,
        date_taken,
        gps,
        tags,
    })
}

#[tauri::command]
async fn image_preview(app: AppHandle, path: String) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || image_preview_sync(&app, &path))
        .await
        .map_err(|error| format!("Preview worker failed: {error}"))?
}

fn image_preview_sync(app: &AppHandle, source: &str) -> Result<Option<String>, String> {
    let path = PathBuf::from(source);
    let metadata =
        fs::metadata(&path).map_err(|error| format!("Cannot read image file: {error}"))?;
    if !metadata.is_file() {
        return Err("The selected path is not a regular file.".to_string());
    }
    let executable = resolve_exiftool(app)?;
    for tag in ["-PreviewImage", "-JpgFromRaw", "-ThumbnailImage"] {
        let output = run_exiftool(&executable, &["-b", tag, "--"], &path)?;
        if !output.status.success() {
            continue;
        }
        let Some(mime) = preview_mime(&output.stdout) else {
            continue;
        };
        if output.stdout.len() > 12 * 1024 * 1024 {
            return Err("The embedded preview is larger than 12 MB.".to_string());
        }
        return Ok(Some(format!(
            "data:{mime};base64,{}",
            STANDARD.encode(output.stdout)
        )));
    }
    Ok(None)
}

#[tauri::command]
async fn export_metadata(request: ExportRequest) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || export_metadata_sync(request))
        .await
        .map_err(|error| format!("Export worker failed: {error}"))?
}

fn export_metadata_sync(request: ExportRequest) -> Result<(), String> {
    if request.records.is_empty() {
        return Err("There is no metadata to export.".to_string());
    }
    let destination = PathBuf::from(&request.path);
    if request.format != "json" && request.format != "csv" {
        return Err("Unsupported export format.".to_string());
    }
    if destination.exists() {
        let output_path = fs::canonicalize(&destination)
            .map_err(|error| format!("Cannot resolve export destination: {error}"))?;
        for record in &request.records {
            if let Ok(input_path) = fs::canonicalize(&record.path) {
                if output_path == input_path {
                    return Err(
                        "Export destination cannot overwrite an inspected image.".to_string()
                    );
                }
            }
        }
    }
    let contents = if request.format == "json" {
        serde_json::to_string_pretty(&request.records)
            .map_err(|error| format!("Could not serialize metadata: {error}"))?
    } else {
        metadata_csv(&request.records)
    };
    fs::write(&destination, contents)
        .map_err(|error| format!("Could not write metadata export: {error}"))
}

fn metadata_csv(records: &[MetadataRecord]) -> String {
    let mut output = String::from("Filename,Format,Group,Tag,Value\r\n");
    for record in records {
        for tag in &record.tags {
            let value = value_as_string(&tag.value);
            let row = [
                record.file_name.as_str(),
                record.format.as_str(),
                tag.group.as_str(),
                tag.name.as_str(),
                value.as_str(),
            ];
            output.push_str(
                &row.iter()
                    .map(|value| csv_field(value))
                    .collect::<Vec<_>>()
                    .join(","),
            );
            output.push_str("\r\n");
        }
    }
    output
}

fn csv_field(value: &str) -> String {
    format!("\"{}\"", value.replace('"', "\"\""))
}

#[tauri::command]
async fn open_external_map(latitude: f64, longitude: f64) -> Result<(), String> {
    if !latitude.is_finite()
        || !longitude.is_finite()
        || !(-90.0..=90.0).contains(&latitude)
        || !(-180.0..=180.0).contains(&longitude)
    {
        return Err("The GPS coordinates are outside valid latitude/longitude bounds.".to_string());
    }
    let url = format!(
        "https://www.openstreetmap.org/?mlat={latitude}&mlon={longitude}#map=15/{latitude}/{longitude}"
    );
    tauri_plugin_opener::open_url(url, None::<&str>)
        .map_err(|error| format!("Could not open the map in your browser: {error}"))
}

#[tauri::command]
async fn open_source_repository() -> Result<(), String> {
    tauri_plugin_opener::open_url("https://github.com/nexi449/Metascope", None::<&str>)
        .map_err(|error| format!("Could not open the project repository: {error}"))
}

#[tauri::command]
async fn open_latest_release() -> Result<(), String> {
    tauri_plugin_opener::open_url(
        "https://github.com/nexi449/Metascope/releases/latest",
        None::<&str>,
    )
    .map_err(|error| format!("Could not open the latest release page: {error}"))
}

fn resolve_exiftool(app: &AppHandle) -> Result<PathBuf, String> {
    if let Some(configured) = env::var_os("EXIFTOOL_PATH") {
        let candidate = PathBuf::from(configured);
        if candidate.is_file() {
            return Ok(candidate);
        }
    }

    let mut candidates = Vec::new();
    if let Ok(resource_dir) = app.path().resource_dir() {
        candidates.push(resource_dir.join("exiftool.exe"));
        candidates.push(resource_dir.join("exiftool"));
        candidates.push(resource_dir.join("binaries").join("exiftool.exe"));
    }
    if let Ok(executable) = env::current_exe() {
        if let Some(directory) = executable.parent() {
            candidates.push(directory.join("exiftool.exe"));
            candidates.push(directory.join("exiftool"));
        }
    }
    for candidate in candidates {
        if candidate.is_file() {
            return Ok(candidate);
        }
    }

    #[cfg(windows)]
    let names = ["exiftool.exe", "exiftool"];
    #[cfg(not(windows))]
    let names = ["exiftool"];
    for name in names {
        if let Ok(output) = run_exiftool(Path::new(name), &["-ver"], Path::new("")) {
            if output.status.success() {
                return Ok(PathBuf::from(name));
            }
        }
    }

    Err("ExifTool was not found. Install ExifTool or set EXIFTOOL_PATH to its executable, then check again.".to_string())
}

fn run_exiftool(executable: &Path, args: &[&str], file: &Path) -> Result<Output, String> {
    let mut command = Command::new(executable);
    command.args(args);
    if args.iter().any(|arg| *arg == "--") {
        command.arg(file);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("Could not start ExifTool: {error}"))?;
    let stdout = child.stdout.take().expect("stdout is piped");
    let stderr = child.stderr.take().expect("stderr is piped");
    let stdout_task = thread::spawn(move || read_capped(stdout, MAX_METADATA_OUTPUT));
    let stderr_task = thread::spawn(move || read_capped(stderr, MAX_ERROR_OUTPUT));
    let started = Instant::now();

    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if started.elapsed() < EXIFTOOL_TIMEOUT => {
                thread::sleep(Duration::from_millis(40));
            }
            Ok(None) => {
                let _ = child.kill();
                let _ = child.wait();
                let _ = stdout_task.join();
                let _ = stderr_task.join();
                return Err("ExifTool exceeded the 120 second processing limit.".to_string());
            }
            Err(error) => {
                let _ = child.kill();
                let _ = child.wait();
                let _ = stdout_task.join();
                let _ = stderr_task.join();
                return Err(format!("Could not wait for ExifTool: {error}"));
            }
        }
    };
    let (stdout, output_too_large) = stdout_task
        .join()
        .map_err(|_| "ExifTool output reader failed.".to_string())?
        .map_err(|error| format!("Could not read ExifTool output: {error}"))?;
    let (stderr, _) = stderr_task
        .join()
        .map_err(|_| "ExifTool error reader failed.".to_string())?
        .map_err(|error| format!("Could not read ExifTool errors: {error}"))?;
    if output_too_large {
        return Err(
            "ExifTool returned more than 32 MB of metadata; the file was not loaded.".to_string(),
        );
    }
    Ok(Output {
        status,
        stdout,
        stderr,
    })
}

fn read_capped(mut reader: impl Read, max_bytes: usize) -> io::Result<(Vec<u8>, bool)> {
    let mut output = Vec::with_capacity(max_bytes.min(16 * 1024));
    let mut exceeded = false;
    let mut buffer = [0; 8192];
    loop {
        let count = reader.read(&mut buffer)?;
        if count == 0 {
            break;
        }
        let remaining = max_bytes.saturating_sub(output.len());
        let retained = count.min(remaining);
        output.extend_from_slice(&buffer[..retained]);
        exceeded |= retained < count;
    }
    Ok((output, exceeded))
}

fn exiftool_error(output: &Output) -> String {
    let detail = String::from_utf8_lossy(&output.stderr).trim().to_string();
    if detail.is_empty() {
        "ExifTool could not read this image.".to_string()
    } else {
        format!("ExifTool could not read this image: {detail}")
    }
}

fn preview_mime(data: &[u8]) -> Option<&'static str> {
    if data.starts_with(&[0xff, 0xd8, 0xff]) {
        Some("image/jpeg")
    } else if data.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("image/png")
    } else if data.starts_with(b"GIF8") {
        Some("image/gif")
    } else if data.starts_with(b"BM") {
        Some("image/bmp")
    } else if data.starts_with(b"II*\0") || data.starts_with(b"MM\0*") {
        Some("image/tiff")
    } else if data.len() >= 12 && &data[0..4] == b"RIFF" && &data[8..12] == b"WEBP" {
        Some("image/webp")
    } else if data.len() >= 12 && &data[4..8] == b"ftyp" {
        Some("image/avif")
    } else {
        None
    }
}

fn is_supported_format(format: &str) -> bool {
    matches!(
        format.to_ascii_uppercase().as_str(),
        "JPEG"
            | "JPG"
            | "PNG"
            | "HEIC"
            | "HEIF"
            | "HIF"
            | "WEBP"
            | "TIFF"
            | "TIF"
            | "GIF"
            | "AVIF"
            | "BMP"
            | "DNG"
            | "CR2"
            | "CR3"
            | "NEF"
            | "ARW"
            | "ORF"
            | "RW2"
    )
}

fn normalize_format(format: &str) -> String {
    match format.to_ascii_uppercase().as_str() {
        "JPG" => "JPEG".to_string(),
        "TIF" => "TIFF".to_string(),
        value => value.to_string(),
    }
}

fn make_tag(raw_key: &str, value: Value) -> MetadataTag {
    let (group, name) = if let Some(rest) = raw_key.strip_prefix('[') {
        if let Some((group, name)) = rest.split_once(']') {
            (group.to_string(), name.to_string())
        } else {
            ("".to_string(), raw_key.to_string())
        }
    } else if let Some((group, name)) = raw_key.split_once(':') {
        (group.to_string(), name.to_string())
    } else {
        ("".to_string(), raw_key.to_string())
    };
    let base_name = base_tag_name(&name);
    let section = section_for_tag(&group, base_name);
    let key = if group.is_empty() {
        name.clone()
    } else {
        format!("{group}:{name}")
    };
    MetadataTag {
        key,
        group,
        name,
        value,
        section: section.to_string(),
    }
}

fn base_tag_name(name: &str) -> &str {
    if let Some((base, suffix)) = name.rsplit_once(':') {
        if !suffix.is_empty() && suffix.chars().all(|character| character.is_ascii_digit()) {
            return base;
        }
    }
    name
}

fn section_for_tag(group: &str, name: &str) -> &'static str {
    let group = group.to_ascii_lowercase();
    let name = name.to_ascii_lowercase();
    if group.contains("gps") || name.starts_with("gps") {
        return "GPS / Location";
    }
    if group.contains("iptc") || group == "photoshop" {
        return "IPTC";
    }
    if group.contains("xmp") {
        return "XMP";
    }
    if matches!(
        name.as_str(),
        "software" | "creator_tool" | "processingsoftware"
    ) {
        return "Software";
    }
    if matches!(
        name.as_str(),
        "make"
            | "model"
            | "lensmodel"
            | "lensmake"
            | "focallength"
            | "fnumber"
            | "iso"
            | "exposuretime"
            | "flash"
            | "shutterspeedvalue"
            | "aperturevalue"
            | "exposureprogram"
            | "meteringmode"
            | "whitebalance"
            | "bodyserialnumber"
            | "lensserialnumber"
    ) || group.contains("makernotes")
    {
        return "Camera";
    }
    if matches!(
        name.as_str(),
        "filetype"
            | "filetypeextension"
            | "filename"
            | "filesize"
            | "imagewidth"
            | "imageheight"
            | "exifimagewidth"
            | "exifimageheight"
            | "colorspace"
            | "mimetype"
            | "filemodifydate"
            | "modifydate"
    ) {
        return "General";
    }
    if group == "file" || group == "system" {
        return "File Information";
    }
    if group == "composite" {
        return "General";
    }
    if group.contains("ifd")
        || group.contains("exif")
        || group.contains("nikon")
        || group.contains("canon")
        || group.contains("sony")
        || group.contains("olympus")
        || group.contains("panasonic")
        || group.contains("pentax")
        || group.contains("fuji")
        || group.contains("minolta")
        || group.contains("maker")
    {
        return "EXIF";
    }
    if group.is_empty() {
        "Other Metadata"
    } else {
        "Other Metadata"
    }
}

fn build_gps(tags: &[MetadataTag]) -> GpsInfo {
    let latitude = find_tag(tags, &["GPSLatitude"]).and_then(tag_value);
    let longitude = find_tag(tags, &["GPSLongitude"]).and_then(tag_value);
    let latitude_reference = find_tag(tags, &["GPSLatitudeRef"]).and_then(tag_value);
    let longitude_reference = find_tag(tags, &["GPSLongitudeRef"]).and_then(tag_value);
    GpsInfo {
        latitude: latitude.map(value_as_string),
        longitude: longitude.map(value_as_string),
        latitude_decimal: latitude.and_then(|value| {
            coordinate_decimal(value, latitude_reference.map(value_as_string).as_deref())
        }),
        longitude_decimal: longitude.and_then(|value| {
            coordinate_decimal(value, longitude_reference.map(value_as_string).as_deref())
        }),
        altitude: find_tag(tags, &["GPSAltitude"])
            .and_then(tag_value)
            .map(value_as_string),
        timestamp: gps_timestamp(tags),
        direction: find_tag(tags, &["GPSImgDirection", "GPSDestBearing"])
            .and_then(tag_value)
            .map(value_as_string),
        positioning_error: find_tag(tags, &["GPSHPositioningError"])
            .and_then(tag_value)
            .map(value_as_string),
    }
}

fn gps_timestamp(tags: &[MetadataTag]) -> Option<String> {
    if let Some(timestamp) = find_tag(tags, &["GPSDateTime"]).and_then(tag_value) {
        return Some(value_as_string(timestamp));
    }
    let date = find_tag(tags, &["GPSDateStamp"])
        .and_then(tag_value)
        .map(value_as_string);
    let time = find_tag(tags, &["GPSTimeStamp"])
        .and_then(tag_value)
        .map(value_as_string);
    match (date, time) {
        (Some(date), Some(time)) => Some(format!("{date} {time}")),
        (Some(value), None) | (None, Some(value)) => Some(value),
        (None, None) => None,
    }
}

fn coordinate_decimal(value: &Value, reference: Option<&str>) -> Option<f64> {
    let text = value_as_string(value);
    let mut numbers = Vec::new();
    let mut current = String::new();
    for character in text.chars() {
        if character.is_ascii_digit()
            || character == '.'
            || (character == '-' && current.is_empty())
        {
            current.push(character);
        } else if !current.is_empty() {
            if let Ok(number) = current.parse::<f64>() {
                numbers.push(number);
            }
            current.clear();
        }
    }
    if !current.is_empty() {
        if let Ok(number) = current.parse::<f64>() {
            numbers.push(number);
        }
    }
    let first = *numbers.first()?;
    let magnitude = match numbers.as_slice() {
        [degrees] => degrees.abs(),
        [degrees, minutes] => degrees.abs() + minutes / 60.0,
        [degrees, minutes, seconds, ..] => degrees.abs() + minutes / 60.0 + seconds / 3600.0,
        _ => return None,
    };
    let reference = reference.unwrap_or_default().trim().to_ascii_uppercase();
    let direction = format!("{reference} {text}").to_ascii_uppercase();
    let negative = first.is_sign_negative()
        || matches!(reference.as_str(), "S" | "SOUTH" | "W" | "WEST")
        || direction
            .split(|character: char| !character.is_ascii_alphabetic())
            .any(|part| matches!(part, "S" | "SOUTH" | "W" | "WEST"));
    Some(if negative { -magnitude } else { magnitude })
}

fn find_value<'a>(document: &'a Map<String, Value>, name: &str) -> Option<&'a Value> {
    document.iter().find_map(|(key, value)| {
        let tag_name = key
            .split_once(']')
            .map(|(_, name)| name)
            .or_else(|| key.split_once(':').map(|(_, name)| name))
            .unwrap_or(key);
        (base_tag_name(tag_name) == name).then_some(value)
    })
}

fn find_tag<'a>(tags: &'a [MetadataTag], names: &[&str]) -> Option<&'a MetadataTag> {
    names
        .iter()
        .find_map(|name| tags.iter().find(|tag| base_tag_name(&tag.name) == *name))
}

fn tag_value(tag: &MetadataTag) -> Option<&Value> {
    Some(&tag.value)
}

fn value_as_string(value: &Value) -> String {
    match value {
        Value::String(value) => value.clone(),
        Value::Null => String::new(),
        _ => value.to_string(),
    }
}

fn value_as_u32(value: &Value) -> Option<u32> {
    value
        .as_u64()
        .and_then(|number| u32::try_from(number).ok())
        .or_else(|| value_as_string(value).parse::<u32>().ok())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            inspect_image,
            image_preview,
            export_metadata,
            open_external_map,
            open_source_repository,
            open_latest_release
        ])
        .run(tauri::generate_context!())
        .expect("error while running Metascope");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_colon_grouped_exiftool_json_keys() {
        let tag = make_tag("GPS:GPSLatitude", Value::String("51 deg 30' 26.4\"".into()));
        assert_eq!(tag.group, "GPS");
        assert_eq!(tag.name, "GPSLatitude");
        assert_eq!(tag.section, "GPS / Location");
        assert_eq!(tag.key, "GPS:GPSLatitude");
    }

    #[test]
    fn parses_coordinates_and_applies_hemisphere_reference() {
        let coordinate = coordinate_decimal(&Value::String("0 deg 7' 39\"".into()), Some("West"));
        assert!((coordinate.unwrap() + 0.1275).abs() < 1e-8);
    }

    #[test]
    fn combines_gps_date_and_time() {
        let tags = vec![
            make_tag("GPS:GPSDateStamp", Value::String("2026:12:02".into())),
            make_tag("GPS:GPSTimeStamp", Value::String("03:08:45".into())),
        ];
        assert_eq!(gps_timestamp(&tags).as_deref(), Some("2026:12:02 03:08:45"));
    }

    #[test]
    fn rejects_formats_using_detected_type_not_extension() {
        assert!(is_supported_format("JPEG"));
        assert!(is_supported_format("CR3"));
        assert!(!is_supported_format("PDF"));
    }

    #[test]
    fn csv_escapes_quotes() {
        assert_eq!(
            csv_field("value, with \"quotes\""),
            "\"value, with \"\"quotes\"\"\""
        );
    }

    #[test]
    fn caps_metadata_output_without_retaining_the_overflow() {
        let input = std::io::Cursor::new(vec![7; 10]);
        let (output, exceeded) = read_capped(input, 4).unwrap();
        assert_eq!(output, vec![7; 4]);
        assert!(exceeded);
    }

    #[test]
    fn recognizes_supported_embedded_preview_signatures() {
        assert_eq!(preview_mime(&[0xff, 0xd8, 0xff, 0]), Some("image/jpeg"));
        assert_eq!(preview_mime(b"plain text"), None);
    }
}
