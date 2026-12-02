![Metascope logo](src-tauri/icons/64x64.png)

# Metascope

A local-first desktop inspector for image metadata. Read EXIF, camera, GPS,
IPTC, XMP, and file properties without changing the original image.

[Features](#features) · [Formats](#supported-formats) ·
[Build](#build-from-source) ·
[Privacy](#privacy) · [MIT License](LICENSE)

Metascope is an open-source desktop utility for photographers, archivists, and
anyone who needs to inspect what is actually stored in an image file. It uses
ExifTool for metadata extraction and presents the results in a compact,
searchable interface.

All inspection and export work happens on the device. Metascope does not have
accounts, analytics, telemetry, or an image-upload service.

## Features

- Inspect general file properties, EXIF, camera, GPS/location, IPTC, XMP,
  software, and other metadata.
- Detect the file type from its contents with ExifTool instead of trusting the
  filename extension.
- Search tags, expand long values, and copy individual values or complete
  metadata sections.
- Inspect GPS coordinates, altitude, timestamp, direction, and positioning
  information when those tags are present.
- Require an explicit confirmation before opening GPS coordinates in
  OpenStreetMap.
- Analyze multiple images in a batch with per-file status, sorting, filtering,
  and detailed row inspection.
- Export one or more records to local JSON or CSV files.
- Open images with a file picker or drag and drop.
- Keep a short recent-file list on the device for convenient reopening.
- Use an embedded JPEG preview when the selected format cannot be displayed
  directly by the system webview.

Metascope reports the metadata in the selected file. It does not infer a
camera, date, location, or other value that is absent from the file.

## Supported formats

ExifTool determines the actual format from the file content. The extension
filter is only a convenience; a renamed or unsupported file is still checked
and reported accurately.

| Category | Formats |
| --- | --- |
| Standard images | JPEG / JPG, PNG, HEIC / HEIF, WebP, TIFF / TIF, GIF, AVIF, BMP |
| Camera RAW | DNG, CR2, CR3, NEF, ARW, ORF, RW2 |

Metadata varies by format, camera, and how the image was exported. A supported
format does not imply that every metadata group or tag will be present.

## GPS and location data

GPS data is optional metadata, not something every image contains. A camera or
phone may have had location tagging disabled, and editing, exporting, or
sharing through a messaging or social-media service may remove location tags.
Screenshots and downloaded copies commonly have no GPS coordinates.

When coordinates are present, Metascope displays the original GPS tags and
parses latitude and longitude for the map action. Missing coordinates are
never estimated. The application shows the coordinates first and opens
OpenStreetMap only after the user explicitly confirms; that action sends the
coordinates to the map provider. No map request is made automatically.

## Privacy

- Image inspection is read-only; original files are never modified.
- Image contents and extracted metadata are processed locally.
- No accounts, uploads, analytics, or telemetry are included.
- ExifTool is started as a local process with the selected path passed as a
  separate argument; no shell command is constructed from image data.
- Recent-file names and paths are stored in local application storage to
  support reopening. Image contents and extracted metadata are not saved there.
- JSON and CSV exports are written only after the user chooses a destination.
- Once per day, the app requests the latest public release version from the
  GitHub API. The request contains no image or metadata; GitHub receives the
  normal connection details for the request.
- GPS coordinates are sent to OpenStreetMap only after the user explicitly
  confirms opening the map.

ExifTool output is bounded, and metadata extraction runs outside the UI thread.
Batch work uses a small number of workers so one failed image does not stop the
remaining files.

## Requirements

- Node.js 20.19+ or 22.12+, with npm
- Rust stable and Cargo
- Tauri 2 platform prerequisites for the target operating system

On Windows, install the Microsoft C++ Build Tools, a Windows SDK, and the
WebView2 runtime. For macOS or Linux, follow the current
[Tauri v2 platform prerequisites](https://v2.tauri.app/start/prerequisites/).

Install ExifTool locally on each platform. The application uses
`EXIFTOOL_PATH` when configured, then checks bundled resources when supplied,
and finally `PATH`. To point it to a custom installation:

```powershell
$env:EXIFTOOL_PATH = "C:\Tools\ExifTool\exiftool.exe"
```

The application can inspect and export images without an internet connection.
Checking for updates and opening a map are network-dependent actions.

## Build from source

Clone the repository, install the JavaScript dependencies, and start the
Tauri development application:

```sh
npm install
npm run tauri dev
```

Create a platform bundle with:

```sh
npm run tauri build
```

The Windows app build and other platform bundles require their corresponding
Tauri toolchains. The repository excludes installer-specific assets and
prebuilt installers.

ExifTool is a separate local dependency on every platform. Install it from
[exiftool.org](https://exiftool.org/), or set `EXIFTOOL_PATH` to its executable.
Metascope checks `EXIFTOOL_PATH`, bundled resources when supplied, and then
`PATH`.

### Checks

Run the frontend build and linter:

```sh
npm run build
npm run lint
```

## Architecture

```text
React + TypeScript UI
        │ Tauri command invocation
        ▼
Rust desktop commands ───► local ExifTool process
        │
        ├── metadata records and GPS parsing
        ├── local JSON / CSV exports
        └── explicitly requested external map opening
```

The UI is split into reusable inspector, metadata-section, batch, recent-file,
sidebar, title-bar, and first-start privacy-notice components. Rust owns file validation,
ExifTool process management, metadata parsing, export writing, and the
allow-listed map action.

The desktop window opens at 1100 × 750 logical pixels, has a 900 × 600 minimum,
is resizable, and does not expose maximize or fullscreen controls.

## Contributing

Contributions and bug reports are welcome. Please include the operating
system, relevant steps to reproduce, and the ExifTool version for metadata
issues. Avoid attaching personal photographs or unredacted GPS metadata to
public issues.

Before opening a change, run the checks above.

## Author and license

Created and maintained by **Nexi499**.

Metascope is distributed under the MIT License. See [`LICENSE`](LICENSE) for
the complete license text. ExifTool is a separately licensed local dependency
and is not covered by Metascope's MIT license.
