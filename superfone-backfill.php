<?php
declare(strict_types=1);

/**
 * One-time Superfone log backfill into Firestore.
 *
 * Web usage:
 *   /pipeline/superfone-backfill.php?token=YOUR_BACKFILL_TOKEN
 *   /pipeline/superfone-backfill.php?token=YOUR_BACKFILL_TOKEN&limit=500&cursor=...
 *   /pipeline/superfone-backfill.php?token=YOUR_BACKFILL_TOKEN&dryRun=1
 *
 * CLI usage:
 *   php superfone-backfill.php --limit=500
 *   php superfone-backfill.php --limit=500 --cursor=...
 *   php superfone-backfill.php --dryRun=1
 */

header("Content-Type: application/json; charset=utf-8");
date_default_timezone_set("Asia/Kolkata");
@set_time_limit(0);
@ignore_user_abort(true);

const STORAGE_DIR = __DIR__ . "/superfone-data";
const SERVER_CONFIG_FILE = __DIR__ . "/superfone-config.php";
const MAX_LIMIT = 5000;
const DEFAULT_LIMIT = 500;
const MAX_ERROR_DETAILS = 20;

$googleCloudHelper = __DIR__ . "/google-cloud.php";
if (is_file($googleCloudHelper)) {
    require_once $googleCloudHelper;
}

function backfill_is_cli(): bool
{
    return PHP_SAPI === "cli";
}

function backfill_respond(int $status, array $payload): void
{
    if (!headers_sent()) {
        http_response_code($status);
    }
    echo json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
    exit;
}

function backfill_nullable_string($value): ?string
{
    if (is_string($value)) {
        $trimmed = trim($value);
        return $trimmed === "" ? null : $trimmed;
    }
    if (is_int($value) || is_float($value) || is_bool($value)) {
        $trimmed = trim((string) $value);
        return $trimmed === "" ? null : $trimmed;
    }
    return null;
}

function backfill_normalize_boolean($value): bool
{
    $normalized = strtolower((string) (backfill_nullable_string($value) ?? ""));
    return $normalized === "1" || $normalized === "true" || $normalized === "yes" || $normalized === "on";
}

function backfill_clamp_limit($value): int
{
    $normalized = backfill_nullable_string($value);
    if ($normalized === null || !is_numeric($normalized)) {
        return DEFAULT_LIMIT;
    }
    $parsed = (int) $normalized;
    if ($parsed < 1) {
        return DEFAULT_LIMIT;
    }
    return min(MAX_LIMIT, $parsed);
}

function backfill_cli_params(): array
{
    global $argv;
    $params = [];
    foreach (array_slice($argv ?? [], 1) as $arg) {
        if (strpos($arg, "--") !== 0) {
            continue;
        }
        $pair = substr($arg, 2);
        if ($pair === "") {
            continue;
        }
        $segments = explode("=", $pair, 2);
        $params[$segments[0]] = $segments[1] ?? "1";
    }
    return $params;
}

function backfill_params(): array
{
    return backfill_is_cli() ? backfill_cli_params() : $_GET;
}

function backfill_config_value(string $key, $default = null)
{
    if (function_exists("pipeline_config_value")) {
        return pipeline_config_value($key, $default);
    }
    return $default;
}

function backfill_require_auth(array $params): void
{
    if (backfill_is_cli()) {
        return;
    }

    $expectedToken = backfill_nullable_string(backfill_config_value("SUPERFONE_BACKFILL_TOKEN"));
    if ($expectedToken === null) {
        backfill_respond(503, [
            "ok" => false,
            "error" => "Backfill token is not configured. Set SUPERFONE_BACKFILL_TOKEN in superfone-config.php or run this script via CLI."
        ]);
    }

    $providedToken = backfill_nullable_string($params["token"] ?? null);
    if ($providedToken === null || !hash_equals($expectedToken, $providedToken)) {
        backfill_respond(401, [
            "ok" => false,
            "error" => "Invalid or missing token."
        ]);
    }
}

function backfill_require_firestore_ready(bool $dryRun): void
{
    if (!function_exists("pipeline_superfone_upsert_firestore")) {
        backfill_respond(500, [
            "ok" => false,
            "error" => "google-cloud.php is missing the Firestore upsert helper."
        ]);
    }

    if ($dryRun) {
        return;
    }

    if (!function_exists("pipeline_google_service_account") || !is_array(pipeline_google_service_account())) {
        backfill_respond(503, [
            "ok" => false,
            "error" => "Google service account is not configured. Add GOOGLE_SERVICE_ACCOUNT_JSON_PATH or GOOGLE_SERVICE_ACCOUNT_JSON in superfone-config.php."
        ]);
    }
}

function backfill_log_date(string $path): ?string
{
    if (preg_match('/events-(\d{4}-\d{2}-\d{2})\.jsonl$/', basename($path), $matches) !== 1) {
        return null;
    }
    return $matches[1];
}

function backfill_list_files(?string $fromDate, ?string $toDate): array
{
    $files = glob(STORAGE_DIR . "/events-*.jsonl");
    if (!is_array($files)) {
        return [];
    }

    sort($files, SORT_STRING);
    return array_values(array_filter($files, static function (string $path) use ($fromDate, $toDate): bool {
        $logDate = backfill_log_date($path);
        if ($logDate === null) {
            return false;
        }
        if ($fromDate !== null && $logDate < $fromDate) {
            return false;
        }
        if ($toDate !== null && $logDate > $toDate) {
            return false;
        }
        return true;
    }));
}

function backfill_parse_cursor(?string $cursor): ?array
{
    $raw = backfill_nullable_string($cursor);
    if ($raw === null) {
        return null;
    }

    $normalized = strtr($raw, "-_", "+/");
    $padding = strlen($normalized) % 4;
    if ($padding > 0) {
        $normalized .= str_repeat("=", 4 - $padding);
    }

    $decoded = json_decode(base64_decode($normalized, true) ?: "", true);
    if (!is_array($decoded)) {
        return null;
    }

    $file = backfill_nullable_string($decoded["file"] ?? null);
    $line = isset($decoded["line"]) && is_numeric((string) $decoded["line"]) ? (int) $decoded["line"] : 0;
    if ($file === null || $line < 1) {
        return null;
    }

    return ["file" => $file, "line" => $line];
}

function backfill_make_cursor(string $file, int $line): string
{
    $payload = json_encode(["file" => $file, "line" => $line], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    return rtrim(strtr(base64_encode($payload ?: "{}"), "+/", "-_"), "=");
}

function backfill_cursor_has_passed(?array $cursor, string $file, int $line): bool
{
    if ($cursor === null) {
        return true;
    }
    if ($file > $cursor["file"]) {
        return true;
    }
    if ($file < $cursor["file"]) {
        return false;
    }
    return $line > $cursor["line"];
}

function backfill_event_timestamp(array $record): ?string
{
    $meta = isset($record["meta"]) && is_array($record["meta"]) ? $record["meta"] : [];
    $normalized = isset($record["normalized"]) && is_array($record["normalized"]) ? $record["normalized"] : [];
    return backfill_nullable_string($meta["received_at"] ?? null)
        ?? backfill_nullable_string($normalized["cdr_start"] ?? null);
}

function backfill_append_error(array &$errors, array $entry): void
{
    if (count($errors) >= MAX_ERROR_DETAILS) {
        return;
    }
    $errors[] = $entry;
}

$params = backfill_params();
backfill_require_auth($params);

$dryRun = backfill_normalize_boolean($params["dryRun"] ?? false);
$limit = backfill_clamp_limit($params["limit"] ?? null);
$fromDate = backfill_nullable_string($params["fromDate"] ?? null);
$toDate = backfill_nullable_string($params["toDate"] ?? null);
$cursor = backfill_parse_cursor(backfill_nullable_string($params["cursor"] ?? null));

backfill_require_firestore_ready($dryRun);

if (!is_dir(STORAGE_DIR)) {
    backfill_respond(404, [
        "ok" => false,
        "error" => "superfone-data directory not found.",
        "storageDir" => STORAGE_DIR
    ]);
}

$files = backfill_list_files($fromDate, $toDate);
if ($files === []) {
    backfill_respond(200, [
        "ok" => true,
        "dryRun" => $dryRun,
        "limit" => $limit,
        "cursor" => $cursor,
        "count" => 0,
        "files" => [],
        "message" => "No Superfone log files matched the requested date range."
    ]);
}

$summary = [
    "ok" => true,
    "dryRun" => $dryRun,
    "limit" => $limit,
    "cursor" => $cursor,
    "nextCursor" => null,
    "hasMore" => false,
    "storageDir" => STORAGE_DIR,
    "filesScanned" => 0,
    "linesScanned" => 0,
    "recordsSeen" => 0,
    "recordsProcessed" => 0,
    "recordsUpserted" => 0,
    "recordsFailed" => 0,
    "recordsSkippedInvalid" => 0,
    "firstEventAt" => null,
    "lastEventAt" => null,
    "errors" => [],
];

foreach ($files as $path) {
    $summary["filesScanned"]++;
    $fileName = basename($path);
    $handle = @fopen($path, "rb");
    if ($handle === false) {
        $summary["recordsFailed"]++;
        backfill_append_error($summary["errors"], [
            "file" => $fileName,
            "line" => 0,
            "error" => "Failed to open log file."
        ]);
        continue;
    }

    $lineNumber = 0;
    $reachedBatchLimit = false;
    while (($line = fgets($handle)) !== false) {
        $lineNumber++;
        $summary["linesScanned"]++;

        if (!backfill_cursor_has_passed($cursor, $fileName, $lineNumber)) {
            continue;
        }

        $trimmed = trim($line);
        if ($trimmed === "") {
            continue;
        }

        $summary["recordsSeen"]++;
        $decoded = json_decode($trimmed, true);
        if (!is_array($decoded) || !isset($decoded["normalized"]) || !is_array($decoded["normalized"])) {
            $summary["recordsSkippedInvalid"]++;
            backfill_append_error($summary["errors"], [
                "file" => $fileName,
                "line" => $lineNumber,
                "error" => "Invalid log row. Expected a record with a normalized payload."
            ]);
            continue;
        }

        $eventTimestamp = backfill_event_timestamp($decoded);
        if ($summary["firstEventAt"] === null) {
            $summary["firstEventAt"] = $eventTimestamp;
        }
        $summary["lastEventAt"] = $eventTimestamp ?? $summary["lastEventAt"];
        $summary["recordsProcessed"]++;

        if ($dryRun) {
            $summary["recordsUpserted"]++;
        } else {
            $result = pipeline_superfone_upsert_firestore($decoded);
            if (!is_array($result) || empty($result["ok"])) {
                $summary["recordsFailed"]++;
                backfill_append_error($summary["errors"], [
                    "file" => $fileName,
                    "line" => $lineNumber,
                    "error" => is_array($result) ? ($result["error"] ?? "Firestore upsert failed.") : "Firestore upsert failed.",
                    "details" => is_array($result) ? ($result["body"] ?? null) : null
                ]);
            } else {
                $summary["recordsUpserted"]++;
            }
        }

        if ($summary["recordsProcessed"] >= $limit) {
            $summary["hasMore"] = true;
            $summary["nextCursor"] = backfill_make_cursor($fileName, $lineNumber);
            $reachedBatchLimit = true;
            break;
        }
    }

    fclose($handle);
    if ($reachedBatchLimit) {
        break;
    }
}

$summary["files"] = array_map("basename", $files);
$summary["message"] = $summary["recordsProcessed"] === 0
    ? "No backfill records were processed."
    : ($dryRun ? "Dry run completed." : "Backfill batch completed.");

backfill_respond(200, $summary);
