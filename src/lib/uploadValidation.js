// Shared validation for file upload API routes.

// Construction docs, drawings, models, and archives used across the app.
const ALLOWED_EXTENSIONS = new Set([
  "pdf", "dwg", "dxf", "rvt", "skp", "step", "stp", "iges", "igs",
  "doc", "docx", "xls", "xlsx", "csv", "txt",
  "png", "jpg", "jpeg", "gif", "webp", "bmp", "tiff",
  "zip", "7z",
]);

const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024 * 1024; // 20GB, matches nginx client_max_body_size

// Strips directory separators and traversal sequences so a crafted
// filename (e.g. "../../other-client/x.pdf") can't escape the intended
// storage prefix.
export function sanitizeFilename(name) {
  const base = String(name || "upload")
    .replace(/^.*[\\/]/, "") // drop any path component
    .replace(/\.\.+/g, ".") // collapse traversal sequences
    .replace(/[^\w.\-]+/g, "_")
    .slice(0, 200);
  return base || "upload";
}

export function getExtension(name) {
  const m = /\.([a-zA-Z0-9]+)$/.exec(String(name || ""));
  return m ? m[1].toLowerCase() : "";
}

// Returns an error message string, or null if the file passes validation.
export function validateUpload(file) {
  if (!file || typeof file === "string") return "No file provided";

  const ext = getExtension(file.name);
  if (!ext || !ALLOWED_EXTENSIONS.has(ext)) {
    return `File type ".${ext || "unknown"}" is not allowed`;
  }

  const size = typeof file.size === "number" ? file.size : 0;
  if (size > MAX_FILE_SIZE_BYTES) {
    return "File exceeds maximum allowed size";
  }

  return null;
}
