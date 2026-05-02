<?php
declare(strict_types=1);

header("Content-Type: application/json; charset=utf-8");
date_default_timezone_set("Asia/Kolkata");

const SERVER_CONFIG_FILE = __DIR__ . "/superfone-config.php";

require_once __DIR__ . "/google-cloud.php";

function respond_drive(int $status, array $payload): void
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}

if (strtoupper((string) ($_SERVER["REQUEST_METHOD"] ?? "GET")) !== "POST") {
    respond_drive(405, ["ok" => false, "error" => "Method not allowed. Use POST multipart/form-data."]);
}

$pipelineToken = trim((string) ($_SERVER["HTTP_X_PIPELINE_TOKEN"] ?? ""));
if ($pipelineToken === "") {
    respond_drive(401, ["ok" => false, "error" => "Missing Pipeline session token."]);
}

if (!isset($_FILES["file"]) || !is_array($_FILES["file"])) {
    respond_drive(422, ["ok" => false, "error" => "Missing uploaded file."]);
}

$file = $_FILES["file"];
if ((int) ($file["error"] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
    respond_drive(422, ["ok" => false, "error" => "Upload failed before reaching Drive proxy."]);
}

$folderPath = trim((string) ($_POST["folderPath"] ?? ""));
$notes = trim((string) ($_POST["notes"] ?? ""));
$result = pipeline_drive_upload_shared_file($file, $folderPath, $notes);
if (!$result["ok"]) {
    respond_drive(500, [
        "ok" => false,
        "error" => $result["error"] ?? "Drive upload failed.",
        "details" => $result["details"] ?? null,
    ]);
}

respond_drive(200, [
    "ok" => true,
    "file" => $result["file"] ?? null,
    "folderId" => $result["folderId"] ?? null,
    "visibility" => "view-only",
    "security" => "Requires current app session token header; not a hardened auth proxy yet.",
    "uploaded_at" => date("c"),
]);
