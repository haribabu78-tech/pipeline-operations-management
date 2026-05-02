<?php

declare(strict_types=1);

/**
 * Superfone webhook receiver (GoDaddy cPanel friendly).
 *
 * Upload this file to:
 *   public_html/pipeline/superfone-webhook.php
 *
 * Then set Superfone webhook URL to:
 *   https://asquaregokarting.com/pipeline/superfone-webhook.php?token=asquaregokarting
 *
 * Frontend read modes:
 *   GET .../superfone-webhook.php?token=...&mode=recent_logins&limit=200
 *   GET .../superfone-webhook.php?token=...&mode=events&limit=200
 *
 * Interakt monitoring:
 *   GET .../superfone-webhook.php?token=...&mode=interakt_status&limit=200
 *   GET .../superfone-webhook.php?token=...&mode=interakt_status&format=html
 *
 * Interakt manual trigger:
 *   POST .../superfone-webhook.php?token=...&mode=interakt_manual
 *   body: {"phone":"<PHONE_NUMBER>"}
 *
 * Interakt toggle:
 *   POST .../superfone-webhook.php?token=...&mode=interakt_toggle
 *   body: {"enabled":true}
 *
 * Optional private config file for PHP runtime values:
 *   public_html/pipeline/superfone-config.php
 *   <?php return [
 *       "INTERAKT_API_KEY" => "your_interakt_key_here",
 *       "INTERAKT_TEMPLATE_HEADER_MEDIA_URL" => "https://example.com/header.jpg",
 *   ];
 */

header("Content-Type: application/json; charset=utf-8");
date_default_timezone_set("Asia/Kolkata");

// -----------------------------
// Configuration
// -----------------------------
const WEBHOOK_TOKEN = "asquaregokarting";
const STORAGE_DIR = __DIR__ . "/superfone-data";
const LAST_PAYLOAD_FILE = STORAGE_DIR . "/last-payload.json";
const DAILY_LOG_PREFIX = STORAGE_DIR . "/events-"; // + YYYY-MM-DD + .jsonl
const MAX_DAILY_LOG_BYTES = 5 * 1024 * 1024; // 5MB rotation threshold
const DEFAULT_RECENT_LOGINS_LIMIT = 100;
const DEFAULT_EVENTS_LIMIT = 200;
const MAX_QUERY_LIMIT = 5000;
const MAX_LOG_FILES_TO_SCAN = 14;
const DEFAULT_INTERAKT_STATUS_LIMIT = 200;
const DEFAULT_INTERAKT_LOG_LIMIT = 5000;

const INTERAKT_ENABLED = true;
const INTERAKT_API_URL = "https://api.interakt.ai/v1/public/message/";
const INTERAKT_API_KEY = ""; // Keep empty in code; set via server env INTERAKT_API_KEY or here on server only.
const INTERAKT_TEMPLATE_NAME = "superfone_greeting_template";
const INTERAKT_TEMPLATE_LANGUAGE = "en";
const INTERAKT_COUNTRY_CODE = "+91";
const INTERAKT_MIN_LOCAL_PHONE_DIGITS = 10;
const INTERAKT_TEMPLATE_BODY_VALUES = [];
const INTERAKT_TEMPLATE_HEADER_VALUES = [];
const INTERAKT_TEMPLATE_HEADER_MEDIA_URL = "";
const INTERAKT_TEMPLATE_BUTTON_VALUES = [];
const INTERAKT_ONLY_ON_PHONE_UPDATES = false;
const INTERAKT_DEDUP_SECONDS = 0;
const INTERAKT_MAX_STATE_ENTRIES = 5000;
const INTERAKT_REQUEST_TIMEOUT_SECONDS = 12;
const INTERAKT_STATE_FILE = STORAGE_DIR . "/interakt-state.json";
const INTERAKT_DISPATCH_LOG_FILE = STORAGE_DIR . "/interakt-dispatch.log";
const INTERAKT_CONTROL_FILE = STORAGE_DIR . "/interakt-control.json";
const SERVER_CONFIG_FILE = __DIR__ . "/superfone-config.php";
const FIRESTORE_ERROR_LOG_FILE = STORAGE_DIR . "/firestore-errors.log";

$googleCloudHelper = __DIR__ . "/google-cloud.php";
if (is_file($googleCloudHelper)) {
    require_once $googleCloudHelper;
}

const ALLOWED_UPDATED_KEYS = [
    "task_type",
    "task_status",
    "task_due_date",
    "first_name",
    "last_name",
    "labels",
    "phones",
    "lead_stage",
    "lead_group",
    "assignee_user",
    "source",
    "source_type",
];

// -----------------------------
// Helpers
// -----------------------------
function respond(int $status, array $payload): void
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}

function ensureDir(string $dir): void
{
    if (!is_dir($dir) && !mkdir($dir, 0755, true) && !is_dir($dir)) {
        respond(500, ["ok" => false, "error" => "Failed to create storage directory."]);
    }
}

function headersAll(): array
{
    if (function_exists("getallheaders")) {
        $headers = getallheaders();
        return is_array($headers) ? $headers : [];
    }

    $headers = [];
    foreach ($_SERVER as $name => $value) {
        if (strpos($name, "HTTP_") !== 0) {
            continue;
        }
        $headerName = str_replace(" ", "-", ucwords(strtolower(str_replace("_", " ", substr($name, 5)))));
        $headers[$headerName] = $value;
    }
    return $headers;
}

function headerValue(array $headers, string $name): ?string
{
    foreach ($headers as $key => $value) {
        if (strcasecmp($key, $name) === 0) {
            return is_string($value) ? trim($value) : null;
        }
    }
    return null;
}

function scalarToString($value): string
{
    if (is_string($value)) {
        return trim($value);
    }
    if (is_int($value) || is_float($value) || is_bool($value)) {
        return trim((string) $value);
    }
    return "";
}

function nullableString($value): ?string
{
    $text = scalarToString($value);
    return $text === "" ? null : $text;
}

function nullableInt($value): ?int
{
    if ($value === null || $value === "") {
        return null;
    }
    if (is_int($value)) {
        return $value;
    }
    if (is_numeric($value)) {
        return (int) $value;
    }
    return null;
}

function nullableIsoDate($value): ?string
{
    $text = nullableString($value);
    if ($text === null) {
        return null;
    }
    $timestamp = strtotime($text);
    if ($timestamp === false) {
        return null;
    }
    return date("c", $timestamp);
}

function normalizePhones($value): array
{
    if (!is_array($value)) {
        return [];
    }

    $normalized = [];
    foreach ($value as $entry) {
        if (is_array($entry)) {
            $phone = nullableString($entry["phone"] ?? null);
            if ($phone !== null) {
                $normalized[] = ["phone" => $phone];
            }
            continue;
        }

        $phone = nullableString($entry);
        if ($phone !== null) {
            $normalized[] = ["phone" => $phone];
        }
    }
    return $normalized;
}

function normalizeIdTitleList($value): array
{
    if (!is_array($value)) {
        return [];
    }

    $normalized = [];
    foreach ($value as $entry) {
        if (!is_array($entry)) {
            continue;
        }
        $normalized[] = [
            "id" => nullableInt($entry["id"] ?? null),
            "title" => nullableString($entry["title"] ?? null),
        ];
    }
    return $normalized;
}

function normalizeStringList($value): array
{
    if (!is_array($value)) {
        return [];
    }

    $normalized = [];
    foreach ($value as $entry) {
        $str = nullableString($entry);
        if ($str !== null) {
            $normalized[] = $str;
        }
    }
    return $normalized;
}

function decodeMaybeJsonString($value)
{
    if (!is_string($value)) {
        return $value;
    }

    $trimmed = trim($value);
    if ($trimmed === "") {
        return $value;
    }

    $startsAsJson = ($trimmed[0] === "{" && substr($trimmed, -1) === "}")
        || ($trimmed[0] === "[" && substr($trimmed, -1) === "]");

    if (!$startsAsJson) {
        return $value;
    }

    $decoded = json_decode($trimmed, true);
    if (json_last_error() === JSON_ERROR_NONE) {
        return $decoded;
    }

    return $value;
}

function parseIncomingPayloadOrFail(): array
{
    $rawBody = file_get_contents("php://input");
    if (!is_string($rawBody) || trim($rawBody) === "") {
        if (!empty($_POST) && is_array($_POST)) {
            $payload = $_POST;
        } else {
            respond(400, ["ok" => false, "error" => "Empty body."]);
        }
    }

    if (!isset($payload)) {
        $payload = json_decode($rawBody, true);
    }
    if (!is_array($payload)) {
        if (!empty($_POST) && is_array($_POST)) {
            $payload = $_POST;
        } else {
            respond(400, ["ok" => false, "error" => "Invalid payload. Expected JSON or form-data."]);
        }
    }

    if (isset($payload["payload"]) && is_string($payload["payload"])) {
        $nested = json_decode($payload["payload"], true);
        if (is_array($nested)) {
            $payload = $nested;
        }
    }

    foreach ($payload as $key => $value) {
        $payload[$key] = decodeMaybeJsonString($value);
    }

    return $payload;
}

function htmlEscape(string $value): string
{
    return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, "UTF-8");
}

function renderInteraktStatusHtml(array $payload, string $token): void
{
    $summary = isset($payload["summary"]) && is_array($payload["summary"]) ? $payload["summary"] : [];
    $numbers = isset($payload["numbers"]) && is_array($payload["numbers"]) ? $payload["numbers"] : [];
    $controls = isset($payload["controls"]) && is_array($payload["controls"]) ? $payload["controls"] : [];
    $generatedAt = nullableString($payload["generated_at"] ?? null) ?? date("c");

    $total = (int) ($summary["total"] ?? 0);
    $triggered = (int) ($summary["triggered"] ?? 0);
    $notTriggered = (int) ($summary["not_triggered"] ?? 0);
    $failed = (int) ($summary["failed"] ?? 0);
    $skipped = (int) ($summary["skipped"] ?? 0);
    $baseEnabled = !empty($controls["base_enabled"]);
    $runtimeEnabled = !empty($controls["runtime_enabled"]);
    $configured = !empty($controls["configured"]);
    $dispatchAllowed = !empty($controls["dispatch_allowed"]);
    $templateName = nullableString($controls["template"] ?? null);
    $templateLabel = $templateName ?? "Not configured";
    $dispatchHint = $dispatchAllowed
        ? "Automatic and manual template sending are currently allowed."
        : interaktDispatchBlockReason($controls);

    $rowsHtml = "";
    foreach ($numbers as $item) {
        if (!is_array($item)) {
            continue;
        }

        $phone = htmlEscape((string) ($item["phone"] ?? ""));
        $countryCode = htmlEscape((string) ($item["countryCode"] ?? ""));
        $eventType = htmlEscape((string) ($item["lastEventType"] ?? ""));
        $eventAt = htmlEscape((string) ($item["lastEventAt"] ?? ""));
        $dispatchStatus = htmlEscape((string) ($item["lastDispatchStatus"] ?? "not_triggered"));
        $dispatchAt = htmlEscape((string) ($item["lastDispatchAt"] ?? "-"));
        $error = htmlEscape((string) ($item["lastDispatchError"] ?? ""));

        $badgeClass = "badge-muted";
        if ($dispatchStatus === "sent") {
            $badgeClass = "badge-success";
        } elseif ($dispatchStatus === "failed") {
            $badgeClass = "badge-danger";
        } elseif ($dispatchStatus === "skipped") {
            $badgeClass = "badge-warning";
        }

        $rowsHtml .= "<tr>"
            . "<td><code>{$countryCode}{$phone}</code></td>"
            . "<td>{$eventType}<br><small>{$eventAt}</small></td>"
            . "<td><span class=\"badge {$badgeClass}\">{$dispatchStatus}</span></td>"
            . "<td>{$dispatchAt}</td>"
            . "<td>" . ($error !== "" ? $error : "-") . "</td>"
            . "</tr>";
    }

    if ($rowsHtml === "") {
        $rowsHtml = "<tr><td colspan=\"5\" class=\"empty\">No records found.</td></tr>";
    }

    $notTriggeredNumbers = [];
    $failedSkippedNumbers = [];
    foreach ($numbers as $item) {
        if (!is_array($item)) {
            continue;
        }

        $dispatchStatusRaw = strtolower((string) (nullableString($item["lastDispatchStatus"] ?? null) ?? "not_triggered"));
        if ($dispatchStatusRaw === "sent") {
            continue;
        }

        $countryCodeRaw = nullableString($item["countryCode"] ?? null) ?? interaktCountryCode();
        $phoneRaw = nullableString($item["phone"] ?? null) ?? nullableString($item["rawPhone"] ?? null);
        if ($phoneRaw === null) {
            continue;
        }

        $phoneDigits = normalizePhoneForInterakt($phoneRaw, $countryCodeRaw);
        if ($phoneDigits === null) {
            continue;
        }

        $fullDigits = preg_replace("/\D+/", "", $countryCodeRaw . $phoneDigits);
        if (!is_string($fullDigits) || $fullDigits === "") {
            continue;
        }

        if ($dispatchStatusRaw !== "sent") {
            $notTriggeredNumbers[$fullDigits] = $fullDigits;
        }
        $notTriggeredNumbers[$fullDigits] = $fullDigits;
        if ($dispatchStatusRaw === "failed" || $dispatchStatusRaw === "skipped") {
            $failedSkippedNumbers[$fullDigits] = $fullDigits;
        }
    }
    $notTriggeredNumbers = array_values($notTriggeredNumbers);
    $notTriggeredCount = count($notTriggeredNumbers);
    $failedSkippedNumbers = array_values($failedSkippedNumbers);
    $failedSkippedCount = count($failedSkippedNumbers);

    $jsonPretty = json_encode($payload, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    if (!is_string($jsonPretty)) {
        $jsonPretty = "{}";
    }

    $statusHtmlUrl = "?token=" . rawurlencode($token) . "&mode=interakt_status&format=html&limit=200";
    $statusJsonUrl = "?token=" . rawurlencode($token) . "&mode=interakt_status&limit=200";
    $manualUrl = "?token=" . rawurlencode($token) . "&mode=interakt_manual";
    $toggleUrl = "?token=" . rawurlencode($token) . "&mode=interakt_toggle";
    $manualUrlJson = json_encode($manualUrl, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    if (!is_string($manualUrlJson)) {
        $manualUrlJson = "\"\"";
    }
    $toggleUrlJson = json_encode($toggleUrl, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    if (!is_string($toggleUrlJson)) {
        $toggleUrlJson = "\"\"";
    }
    $notTriggeredNumbersJson = json_encode($notTriggeredNumbers, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    if (!is_string($notTriggeredNumbersJson)) {
        $notTriggeredNumbersJson = "[]";
    }
    $failedSkippedNumbersJson = json_encode($failedSkippedNumbers, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    if (!is_string($failedSkippedNumbersJson)) {
        $failedSkippedNumbersJson = "[]";
    }
    $tokenJson = json_encode($token, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    if (!is_string($tokenJson)) {
        $tokenJson = "\"\"";
    }
    $dispatchAllowedJson = json_encode($dispatchAllowed);
    if (!is_string($dispatchAllowedJson)) {
        $dispatchAllowedJson = "false";
    }
    $runtimeEnabledJson = json_encode($runtimeEnabled);
    if (!is_string($runtimeEnabledJson)) {
        $runtimeEnabledJson = "false";
    }
    $dispatchHintJson = json_encode($dispatchHint, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    if (!is_string($dispatchHintJson)) {
        $dispatchHintJson = "\"Interakt sending is disabled.\"";
    }

    $manualPhoneDisabledAttr = $dispatchAllowed ? "" : " disabled";
    $manualSendDisabledAttr = $dispatchAllowed ? "" : " disabled";
    $failedSkippedDisabledAttr = ($dispatchAllowed && $failedSkippedCount > 0) ? "" : " disabled";
    $notTriggeredDisabledAttr = ($dispatchAllowed && $notTriggeredCount > 0) ? "" : " disabled";
    $toggleButtonClass = $runtimeEnabled ? "btn danger" : "btn primary";
    $toggleButtonLabel = $runtimeEnabled ? "Disable Interakt" : "Enable Interakt";
    $manualPlaceholder = $dispatchAllowed
        ? "Enter phone (e.g. 9671432222)"
        : "Enable Interakt and configure a template to send";
    $manualResultInitial = $dispatchAllowed ? "" : htmlEscape($dispatchHint);

    header("Content-Type: text/html; charset=utf-8");
    http_response_code(200);

    echo "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">"
        . "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">"
        . "<title>Interakt Trigger Status</title>"
        . "<style>"
        . "body{font-family:Arial,sans-serif;background:#f5f7fb;color:#1f2937;margin:0;padding:24px}"
        . ".wrap{max-width:1100px;margin:0 auto}"
        . "h1{margin:0 0 6px;font-size:24px}"
        . ".muted{color:#6b7280;font-size:13px}"
        . ".cards{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px;margin:16px 0}"
        . ".card{background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:12px}"
        . ".card .v{font-size:20px;font-weight:700}"
        . ".actions{display:flex;gap:10px;flex-wrap:wrap;margin:12px 0}"
        . ".btn{border:1px solid #cbd5e1;background:#fff;border-radius:8px;padding:8px 12px;text-decoration:none;color:#0f172a;font-size:13px;cursor:pointer}"
        . ".btn[disabled]{opacity:.55;cursor:not-allowed}"
        . ".btn.primary{background:#0f766e;color:#fff;border-color:#0f766e}"
        . ".panel{background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:14px;margin-top:14px}"
        . "table{width:100%;border-collapse:collapse;margin-top:10px}"
        . "th,td{border-bottom:1px solid #eef2f7;padding:10px;text-align:left;font-size:13px;vertical-align:top}"
        . "th{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:#6b7280}"
        . ".badge{display:inline-block;padding:3px 8px;border-radius:999px;font-size:12px;font-weight:600}"
        . ".badge-success{background:#dcfce7;color:#166534}"
        . ".badge-danger{background:#fee2e2;color:#991b1b}"
        . ".badge-warning{background:#fef3c7;color:#92400e}"
        . ".badge-muted{background:#e5e7eb;color:#374151}"
        . ".manual{display:flex;gap:8px;flex-wrap:wrap;align-items:center}"
        . ".manual input{border:1px solid #cbd5e1;border-radius:8px;padding:8px 10px;font-size:13px;min-width:220px}"
        . ".result{font-size:13px;margin-top:8px;white-space:pre-wrap}"
        . ".empty{color:#6b7280;text-align:center}"
        . "pre{background:#0b1020;color:#d1d5db;padding:12px;border-radius:8px;overflow:auto;font-size:12px}"
        . "@media(max-width:900px){.cards{grid-template-columns:repeat(2,minmax(0,1fr));}}"
        . "</style></head><body><div class=\"wrap\">"
        . "<h1>Interakt Trigger Status</h1>"
        . "<div class=\"muted\">Generated at: " . htmlEscape($generatedAt) . "</div>"
        . "<div class=\"cards\">"
        . "<div class=\"card\"><div class=\"muted\">Total</div><div class=\"v\">{$total}</div></div>"
        . "<div class=\"card\"><div class=\"muted\">Triggered</div><div class=\"v\">{$triggered}</div></div>"
        . "<div class=\"card\"><div class=\"muted\">Not Triggered</div><div class=\"v\">{$notTriggered}</div></div>"
        . "<div class=\"card\"><div class=\"muted\">Failed</div><div class=\"v\">{$failed}</div></div>"
        . "<div class=\"card\"><div class=\"muted\">Skipped</div><div class=\"v\">{$skipped}</div></div>"
        . "</div>"
        . "<div class=\"actions\">"
        . "<a class=\"btn\" href=\"" . htmlEscape($statusHtmlUrl) . "\">Refresh</a>"
        . "<a class=\"btn\" target=\"_blank\" rel=\"noreferrer\" href=\"" . htmlEscape($statusJsonUrl) . "\">Open JSON</a>"
        . "</div>"
        . "<div class=\"panel\">"
        . "<h3 style=\"margin-top:0\">Manual Trigger</h3>"
        . "<form id=\"manual-form\" class=\"manual\">"
        . "<input id=\"manual-phone\" type=\"text\" placeholder=\"Enter phone (e.g. 9671432222)\" required>"
        . "<button class=\"btn primary\" type=\"submit\">Send Template</button>"
        . "<button class=\"btn\" id=\"manual-failed-skipped-btn\" type=\"button\"" . ($failedSkippedCount > 0 ? "" : " disabled") . ">Retry Failed + Skipped ({$failedSkippedCount})</button>"
        . "<button class=\"btn\" id=\"manual-all-btn\" type=\"button\"" . ($notTriggeredCount > 0 ? "" : " disabled") . ">Send To All Not Triggered ({$notTriggeredCount})</button>"
        . "</form>"
        . "<div id=\"manual-result\" class=\"result\"></div>"
        . "</div>"
        . "<div class=\"panel\">"
        . "<h3 style=\"margin-top:0\">Numbers</h3>"
        . "<table><thead><tr><th>Phone</th><th>Last Event</th><th>Status</th><th>Last Dispatch At</th><th>Error</th></tr></thead>"
        . "<tbody>{$rowsHtml}</tbody></table>"
        . "</div>"
        . "<div class=\"panel\">"
        . "<h3 style=\"margin-top:0\">Raw Payload</h3>"
        . "<pre>" . htmlEscape($jsonPretty) . "</pre>"
        . "</div>"
        . "</div><script>"
        . "const token={$tokenJson};"
        . "const manualUrl={$manualUrlJson};"
        . "const notTriggeredNumbers={$notTriggeredNumbersJson};"
        . "const failedSkippedNumbers={$failedSkippedNumbersJson};"
        . "const form=document.getElementById('manual-form');"
        . "const phoneInput=document.getElementById('manual-phone');"
        . "const manualAllBtn=document.getElementById('manual-all-btn');"
        . "const manualFailedSkippedBtn=document.getElementById('manual-failed-skipped-btn');"
        . "const resultEl=document.getElementById('manual-result');"
        . "const runBulkSend=async(numbers,label)=>{"
        . "const uniqueNumbers=[...new Set((Array.isArray(numbers)?numbers:[]).map((v)=>String(v||'').trim()).filter(Boolean))];"
        . "if(uniqueNumbers.length===0){resultEl.textContent='No '+label+' numbers available.';return;}"
        . "if(!window.confirm('Send template to '+uniqueNumbers.length+' '+label+' numbers?')){return;}"
        . "if(manualAllBtn){manualAllBtn.disabled=true;}if(manualFailedSkippedBtn){manualFailedSkippedBtn.disabled=true;}"
        . "resultEl.textContent='Sending to '+uniqueNumbers.length+' '+label+' numbers...';"
        . "let sent=0;let failed=0;const failedPhones=[];"
        . "for(let i=0;i<uniqueNumbers.length;i++){const phone=uniqueNumbers[i];"
        . "try{const res=await fetch(manualUrl,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({phone})});let data=null;"
        . "try{data=await res.json();}catch(_jsonErr){data=null;}"
        . "if(res.ok&&data&&data.ok){sent++;}else{failed++;failedPhones.push(phone);}"
        . "}catch(_err){failed++;failedPhones.push(phone);}"
        . "resultEl.textContent='Sending... '+(i+1)+'/'+uniqueNumbers.length+' (sent: '+sent+', failed: '+failed+')';}"
        . "resultEl.textContent='Completed. Sent: '+sent+', Failed: '+failed+(failedPhones.length?('\\nFailed: '+failedPhones.join(', ')):'');"
        . "if(manualAllBtn){manualAllBtn.disabled=false;}if(manualFailedSkippedBtn){manualFailedSkippedBtn.disabled=false;}"
        . "if(failed===0){setTimeout(()=>window.location.reload(),1200);}"
        . "};"
        . "form.addEventListener('submit',async(e)=>{e.preventDefault();resultEl.textContent='Sending...';"
        . "try{const res=await fetch(manualUrl,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({phone:phoneInput.value.trim()})});"
        . "const data=await res.json();"
        . "resultEl.textContent=JSON.stringify(data,null,2);"
        . "if(data&&data.ok){setTimeout(()=>window.location.reload(),1200);}"
        . "}catch(err){resultEl.textContent=String(err);}});"
        . "if(manualAllBtn){manualAllBtn.addEventListener('click',async()=>{await runBulkSend(notTriggeredNumbers,'not-triggered');});}"
        . "if(manualFailedSkippedBtn){manualFailedSkippedBtn.addEventListener('click',async()=>{await runBulkSend(failedSkippedNumbers,'failed/skipped');});}"
        . "</script></body></html>";
    $generatedAtHtml = htmlEscape($generatedAt);
    $statusHtmlUrlHtml = htmlEscape($statusHtmlUrl);
    $statusJsonUrlHtml = htmlEscape($statusJsonUrl);
    $baseStatusHtml = htmlEscape($baseEnabled ? "Enabled" : "Disabled");
    $runtimeStatusHtml = htmlEscape($runtimeEnabled ? "Enabled" : "Disabled");
    $configuredStatusHtml = htmlEscape($configured ? "Ready" : "Missing");
    $dispatchStatusHtml = htmlEscape($dispatchAllowed ? "Allowed" : "Blocked");
    $templateLabelHtml = htmlEscape($templateLabel);
    $toggleButtonClassHtml = htmlEscape($toggleButtonClass);
    $toggleButtonLabelHtml = htmlEscape($toggleButtonLabel);
    $dispatchHintHtml = htmlEscape($dispatchHint);
    $manualPlaceholderHtml = htmlEscape($manualPlaceholder);
    $jsonPrettyHtml = htmlEscape($jsonPretty);

    echo <<<HTML
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Interakt Trigger Status</title>
<style>
body{font-family:Arial,sans-serif;background:#f5f7fb;color:#1f2937;margin:0;padding:24px}
.wrap{max-width:1100px;margin:0 auto}
h1{margin:0 0 6px;font-size:24px}
.muted{color:#6b7280;font-size:13px}
.cards{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px;margin:16px 0}
.card{background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:12px}
.card .v{font-size:20px;font-weight:700}
.card .s{font-size:14px;font-weight:600;overflow-wrap:anywhere}
.actions{display:flex;gap:10px;flex-wrap:wrap;margin:12px 0}
.btn{border:1px solid #cbd5e1;background:#fff;border-radius:8px;padding:8px 12px;text-decoration:none;color:#0f172a;font-size:13px;cursor:pointer}
.btn[disabled]{opacity:.55;cursor:not-allowed}
.btn.primary{background:#0f766e;color:#fff;border-color:#0f766e}
.btn.danger{background:#b91c1c;color:#fff;border-color:#b91c1c}
.panel{background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:14px;margin-top:14px}
table{width:100%;border-collapse:collapse;margin-top:10px}
th,td{border-bottom:1px solid #eef2f7;padding:10px;text-align:left;font-size:13px;vertical-align:top}
th{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:#6b7280}
.badge{display:inline-block;padding:3px 8px;border-radius:999px;font-size:12px;font-weight:600}
.badge-success{background:#dcfce7;color:#166534}
.badge-danger{background:#fee2e2;color:#991b1b}
.badge-warning{background:#fef3c7;color:#92400e}
.badge-muted{background:#e5e7eb;color:#374151}
.manual{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.manual input{border:1px solid #cbd5e1;border-radius:8px;padding:8px 10px;font-size:13px;min-width:220px}
.result{font-size:13px;margin-top:8px;white-space:pre-wrap}
.empty{color:#6b7280;text-align:center}
pre{background:#0b1020;color:#d1d5db;padding:12px;border-radius:8px;overflow:auto;font-size:12px}
@media(max-width:900px){.cards{grid-template-columns:repeat(2,minmax(0,1fr));}}
</style>
</head>
<body>
<div class="wrap">
<h1>Interakt Trigger Status</h1>
<div class="muted">Generated at: {$generatedAtHtml}</div>

<div class="cards">
<div class="card"><div class="muted">Total</div><div class="v">{$total}</div></div>
<div class="card"><div class="muted">Triggered</div><div class="v">{$triggered}</div></div>
<div class="card"><div class="muted">Not Triggered</div><div class="v">{$notTriggered}</div></div>
<div class="card"><div class="muted">Failed</div><div class="v">{$failed}</div></div>
<div class="card"><div class="muted">Skipped</div><div class="v">{$skipped}</div></div>
</div>

<div class="panel">
<h3 style="margin-top:0">Controls</h3>
<div class="muted">Disable Interakt here to stop both automatic webhook sends and manual bulk sends.</div>
<div class="cards">
<div class="card"><div class="muted">Base Config</div><div class="v">{$baseStatusHtml}</div></div>
<div class="card"><div class="muted">Runtime Toggle</div><div class="v">{$runtimeStatusHtml}</div></div>
<div class="card"><div class="muted">Config Ready</div><div class="v">{$configuredStatusHtml}</div></div>
<div class="card"><div class="muted">Dispatch</div><div class="v">{$dispatchStatusHtml}</div></div>
<div class="card"><div class="muted">Template</div><div class="s">{$templateLabelHtml}</div></div>
</div>
<div class="actions">
<a class="btn" href="{$statusHtmlUrlHtml}">Refresh</a>
<a class="btn" target="_blank" rel="noreferrer" href="{$statusJsonUrlHtml}">Open JSON</a>
<button class="{$toggleButtonClassHtml}" id="toggle-btn" type="button">{$toggleButtonLabelHtml}</button>
</div>
<div class="muted">{$dispatchHintHtml}</div>
<div id="toggle-result" class="result"></div>
</div>

<div class="panel">
<h3 style="margin-top:0">Manual Trigger</h3>
<div class="muted">{$dispatchHintHtml}</div>
<form id="manual-form" class="manual">
<input id="manual-phone" type="text" placeholder="{$manualPlaceholderHtml}"{$manualPhoneDisabledAttr} required>
<button class="btn primary" type="submit"{$manualSendDisabledAttr}>Send Template</button>
<button class="btn" id="manual-failed-skipped-btn" type="button"{$failedSkippedDisabledAttr}>Retry Failed + Skipped ({$failedSkippedCount})</button>
<button class="btn" id="manual-all-btn" type="button"{$notTriggeredDisabledAttr}>Send To All Not Triggered ({$notTriggeredCount})</button>
</form>
<div id="manual-result" class="result">{$manualResultInitial}</div>
</div>

<div class="panel">
<h3 style="margin-top:0">Numbers</h3>
<table><thead><tr><th>Phone</th><th>Last Event</th><th>Status</th><th>Last Dispatch At</th><th>Error</th></tr></thead>
<tbody>{$rowsHtml}</tbody></table>
</div>

<div class="panel">
<h3 style="margin-top:0">Raw Payload</h3>
<pre>{$jsonPrettyHtml}</pre>
</div>
</div>
<script>
const manualUrl={$manualUrlJson};
const toggleUrl={$toggleUrlJson};
const notTriggeredNumbers={$notTriggeredNumbersJson};
const failedSkippedNumbers={$failedSkippedNumbersJson};
const dispatchAllowed={$dispatchAllowedJson};
const runtimeEnabled={$runtimeEnabledJson};
const dispatchHint={$dispatchHintJson};
const form=document.getElementById('manual-form');
const phoneInput=document.getElementById('manual-phone');
const manualAllBtn=document.getElementById('manual-all-btn');
const manualFailedSkippedBtn=document.getElementById('manual-failed-skipped-btn');
const resultEl=document.getElementById('manual-result');
const toggleBtn=document.getElementById('toggle-btn');
const toggleResultEl=document.getElementById('toggle-result');

const runBulkSend=async(numbers,label)=>{
if(!dispatchAllowed){resultEl.textContent=dispatchHint;return;}
const uniqueNumbers=[...new Set((Array.isArray(numbers)?numbers:[]).map((v)=>String(v||'').trim()).filter(Boolean))];
if(uniqueNumbers.length===0){resultEl.textContent='No '+label+' numbers available.';return;}
if(!window.confirm('Send template to '+uniqueNumbers.length+' '+label+' numbers?')){return;}
if(manualAllBtn){manualAllBtn.disabled=true;}
if(manualFailedSkippedBtn){manualFailedSkippedBtn.disabled=true;}
resultEl.textContent='Sending to '+uniqueNumbers.length+' '+label+' numbers...';
let sent=0;
let failed=0;
const failedPhones=[];
for(let i=0;i<uniqueNumbers.length;i++){
const phone=uniqueNumbers[i];
try{
const res=await fetch(manualUrl,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({phone})});
let data=null;
try{data=await res.json();}catch(_jsonErr){data=null;}
if(res.ok&&data&&data.ok){sent++;}else{failed++;failedPhones.push(phone);}
}catch(_err){failed++;failedPhones.push(phone);}
resultEl.textContent='Sending... '+(i+1)+'/'+uniqueNumbers.length+' (sent: '+sent+', failed: '+failed+')';
}
resultEl.textContent='Completed. Sent: '+sent+', Failed: '+failed+(failedPhones.length?('\\nFailed: '+failedPhones.join(', ')):'');
if(manualAllBtn){manualAllBtn.disabled=false;}
if(manualFailedSkippedBtn){manualFailedSkippedBtn.disabled=false;}
if(failed===0){setTimeout(()=>window.location.reload(),1200);}
};

if(form){
form.addEventListener('submit',async(e)=>{
e.preventDefault();
if(!dispatchAllowed){resultEl.textContent=dispatchHint;return;}
resultEl.textContent='Sending...';
try{
const res=await fetch(manualUrl,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({phone:phoneInput.value.trim()})});
const data=await res.json();
resultEl.textContent=JSON.stringify(data,null,2);
if(data&&data.ok){setTimeout(()=>window.location.reload(),1200);}
}catch(err){resultEl.textContent=String(err);}
});
}

if(manualAllBtn){
manualAllBtn.addEventListener('click',async()=>{await runBulkSend(notTriggeredNumbers,'not-triggered');});
}

if(manualFailedSkippedBtn){
manualFailedSkippedBtn.addEventListener('click',async()=>{await runBulkSend(failedSkippedNumbers,'failed/skipped');});
}

if(toggleBtn){
toggleBtn.addEventListener('click',async()=>{
const nextEnabled=!runtimeEnabled;
if(!window.confirm((nextEnabled?'Enable':'Disable')+' Interakt sending?')){return;}
toggleBtn.disabled=true;
toggleResultEl.textContent=(nextEnabled?'Enabling':'Disabling')+' Interakt...';
try{
const res=await fetch(toggleUrl,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({enabled:nextEnabled})});
const data=await res.json();
toggleResultEl.textContent=JSON.stringify(data,null,2);
if(res.ok&&data&&data.ok){setTimeout(()=>window.location.reload(),800);return;}
}catch(err){toggleResultEl.textContent=String(err);}
toggleBtn.disabled=false;
});
}
</script>
</body>
</html>
HTML;
    exit;
}

function eventLogFilePath(): string
{
    return DAILY_LOG_PREFIX . date("Y-m-d") . ".jsonl";
}

function rotateIfLarge(string $file): void
{
    if (!is_file($file)) {
        return;
    }
    $size = filesize($file);
    if ($size === false || $size < MAX_DAILY_LOG_BYTES) {
        return;
    }

    $rotated = $file . "." . date("His");
    @rename($file, $rotated);
}

function clampLimit($value, int $defaultLimit): int
{
    if ($value === null || $value === "") {
        return $defaultLimit;
    }
    if (is_int($value)) {
        $limit = $value;
    } elseif (is_numeric($value)) {
        $limit = (int) $value;
    } else {
        return $defaultLimit;
    }

    if ($limit < 1) {
        return $defaultLimit;
    }
    if ($limit > MAX_QUERY_LIMIT) {
        return MAX_QUERY_LIMIT;
    }
    return $limit;
}

function firstPhone(array $phones): string
{
    foreach ($phones as $entry) {
        if (!is_array($entry)) {
            continue;
        }
        $phone = nullableString($entry["phone"] ?? null);
        if ($phone !== null) {
            return $phone;
        }
    }
    return "";
}

function joinNames(?string $firstName, ?string $lastName): string
{
    $name = trim(((string) ($firstName ?? "")) . " " . ((string) ($lastName ?? "")));
    return $name;
}

function normalizeRecentLoginSource($value): string
{
    $source = strtolower((string) nullableString($value));
    if ($source === "web" || $source === "website") {
        return "web";
    }
    if ($source === "counter") {
        return "counter";
    }
    if ($source === "express") {
        return "express";
    }
    if ($source === "interakt" || $source === "whatsapp") {
        return "interakt";
    }
    return "unknown";
}

function loadServerConfigMap(): array
{
    static $cache = null;
    if (is_array($cache)) {
        return $cache;
    }

    $cache = [];
    if (!is_file(SERVER_CONFIG_FILE)) {
        return $cache;
    }

    $loaded = @include SERVER_CONFIG_FILE;
    if (!is_array($loaded)) {
        return $cache;
    }

    foreach ($loaded as $key => $value) {
        if (!is_string($key)) {
            continue;
        }
        if (is_string($value)) {
            $trimmed = trim($value);
            if ($trimmed !== "") {
                $cache[$key] = $trimmed;
            }
            continue;
        }
        if (is_bool($value)) {
            $cache[$key] = $value ? "1" : "0";
            continue;
        }
        if (is_int($value) || is_float($value)) {
            $trimmed = trim((string) $value);
            if ($trimmed !== "") {
                $cache[$key] = $trimmed;
            }
        }
    }

    return $cache;
}

function envOrServerString(string $key): ?string
{
    $envValue = getenv($key);
    if (is_string($envValue) && trim($envValue) !== "") {
        return trim($envValue);
    }

    $serverKeys = [$key, "REDIRECT_" . $key];
    foreach ($serverKeys as $serverKey) {
        if (isset($_SERVER[$serverKey]) && is_string($_SERVER[$serverKey]) && trim($_SERVER[$serverKey]) !== "") {
            return trim($_SERVER[$serverKey]);
        }
    }

    if (isset($_ENV[$key]) && is_string($_ENV[$key]) && trim($_ENV[$key]) !== "") {
        return trim($_ENV[$key]);
    }

    $serverConfig = loadServerConfigMap();
    if (isset($serverConfig[$key]) && is_string($serverConfig[$key]) && trim($serverConfig[$key]) !== "") {
        return trim($serverConfig[$key]);
    }

    return null;
}

function parseBooleanValue($value, bool $default): bool
{
    $normalized = normalizeBooleanInput($value);
    return $normalized !== null ? $normalized : $default;
}

function normalizeBooleanInput($value): ?bool
{
    if (is_bool($value)) {
        return $value;
    }
    if (is_int($value) || is_float($value)) {
        return ((int) $value) !== 0;
    }
    if (!is_string($value)) {
        return null;
    }

    $text = strtolower(trim($value));
    if ($text === "") {
        return null;
    }
    if (in_array($text, ["1", "true", "yes", "on", "enabled"], true)) {
        return true;
    }
    if (in_array($text, ["0", "false", "no", "off", "disabled"], true)) {
        return false;
    }
    return null;
}

function interaktBaseEnabled(): bool
{
    $fromEnv = envOrServerString("INTERAKT_ENABLED");
    if ($fromEnv !== null) {
        return parseBooleanValue($fromEnv, (bool) INTERAKT_ENABLED);
    }
    return (bool) INTERAKT_ENABLED;
}

function interaktApiKey(): string
{
    $fromEnv = envOrServerString("INTERAKT_API_KEY");
    if ($fromEnv !== null) {
        return $fromEnv;
    }
    return trim(INTERAKT_API_KEY);
}

function interaktTemplateName(): string
{
    $fromEnv = envOrServerString("INTERAKT_TEMPLATE_NAME");
    if ($fromEnv !== null) {
        return $fromEnv;
    }
    return trim(INTERAKT_TEMPLATE_NAME);
}

function interaktTemplateLanguage(): string
{
    $fromEnv = envOrServerString("INTERAKT_TEMPLATE_LANGUAGE");
    if ($fromEnv !== null) {
        return $fromEnv;
    }
    return trim(INTERAKT_TEMPLATE_LANGUAGE);
}

function interaktCountryCode(): string
{
    $fromEnv = envOrServerString("INTERAKT_COUNTRY_CODE");
    $raw = $fromEnv !== null ? $fromEnv : (string) INTERAKT_COUNTRY_CODE;
    $trimmed = trim($raw);
    if ($trimmed === "") {
        return "+91";
    }
    if ($trimmed[0] !== "+") {
        return "+" . $trimmed;
    }
    return $trimmed;
}

function interaktMinLocalPhoneDigits(): int
{
    $fromEnv = envOrServerString("INTERAKT_MIN_LOCAL_PHONE_DIGITS");
    if ($fromEnv !== null && ctype_digit($fromEnv)) {
        $value = (int) $fromEnv;
        if ($value >= 6 && $value <= 15) {
            return $value;
        }
    }

    $default = (int) INTERAKT_MIN_LOCAL_PHONE_DIGITS;
    if ($default < 6 || $default > 15) {
        return 10;
    }
    return $default;
}

function parseTemplateValuesFromConfig(?string $raw): array
{
    if ($raw === null) {
        return [];
    }

    $trimmed = trim($raw);
    if ($trimmed === "") {
        return [];
    }

    $decoded = json_decode($trimmed, true);
    if (is_array($decoded)) {
        return normalizeStringList($decoded);
    }

    if (strpos($trimmed, ",") !== false) {
        $parts = explode(",", $trimmed);
        $values = [];
        foreach ($parts as $part) {
            $value = nullableString($part);
            if ($value !== null) {
                $values[] = $value;
            }
        }
        if (!empty($values)) {
            return $values;
        }
    }

    return [$trimmed];
}

function interaktTemplateBodyValues(): array
{
    $fromConfig = parseTemplateValuesFromConfig(envOrServerString("INTERAKT_TEMPLATE_BODY_VALUES"));
    if (!empty($fromConfig)) {
        return $fromConfig;
    }
    return normalizeStringList(INTERAKT_TEMPLATE_BODY_VALUES);
}

function interaktTemplateHeaderValues(): array
{
    $fromConfig = parseTemplateValuesFromConfig(envOrServerString("INTERAKT_TEMPLATE_HEADER_VALUES"));
    if (!empty($fromConfig)) {
        return $fromConfig;
    }

    $mediaUrl = nullableString(envOrServerString("INTERAKT_TEMPLATE_HEADER_MEDIA_URL"));
    if ($mediaUrl !== null) {
        return [$mediaUrl];
    }

    $constValues = normalizeStringList(INTERAKT_TEMPLATE_HEADER_VALUES);
    if (!empty($constValues)) {
        return $constValues;
    }

    $constMediaUrl = nullableString(INTERAKT_TEMPLATE_HEADER_MEDIA_URL);
    if ($constMediaUrl !== null) {
        return [$constMediaUrl];
    }

    return [];
}

function interaktTemplateButtonValues(): array
{
    $fromConfig = parseTemplateValuesFromConfig(envOrServerString("INTERAKT_TEMPLATE_BUTTON_VALUES"));
    if (!empty($fromConfig)) {
        return $fromConfig;
    }
    return normalizeStringList(INTERAKT_TEMPLATE_BUTTON_VALUES);
}

function loadInteraktControlState(): array
{
    $default = [
        "enabled" => false,
        "updated_at" => null,
    ];

    if (!is_file(INTERAKT_CONTROL_FILE)) {
        return $default;
    }

    $raw = @file_get_contents(INTERAKT_CONTROL_FILE);
    if (!is_string($raw) || trim($raw) === "") {
        return $default;
    }

    $decoded = json_decode($raw, true);
    if (!is_array($decoded)) {
        return $default;
    }

    $default["enabled"] = array_key_exists("enabled", $decoded) ? parseBooleanValue($decoded["enabled"], false) : false;
    $default["updated_at"] = nullableString($decoded["updated_at"] ?? null);
    return $default;
}

function saveInteraktControlState(bool $enabled): ?array
{
    ensureDir(STORAGE_DIR);

    $state = [
        "enabled" => $enabled,
        "updated_at" => date("c"),
    ];

    $json = json_encode($state, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    if (!is_string($json)) {
        return null;
    }

    $written = @file_put_contents(INTERAKT_CONTROL_FILE, $json, LOCK_EX);
    if ($written === false) {
        return null;
    }

    return $state;
}

function interaktControls(): array
{
    $controlState = loadInteraktControlState();
    $templateName = interaktTemplateName();
    $template = $templateName !== "" ? $templateName : null;
    $configured = interaktApiKey() !== "" && $template !== null;
    $baseEnabled = interaktBaseEnabled();
    $runtimeEnabled = !empty($controlState["enabled"]);

    return [
        "base_enabled" => $baseEnabled,
        "runtime_enabled" => $runtimeEnabled,
        "configured" => $configured,
        "dispatch_allowed" => $baseEnabled && $runtimeEnabled && $configured,
        "template" => $template,
    ];
}

function interaktDispatchBlockReason(array $controls): string
{
    if (empty($controls["base_enabled"]) || empty($controls["runtime_enabled"])) {
        return "Interakt sending is disabled.";
    }
    if (empty($controls["configured"])) {
        return "Missing Interakt configuration. Set INTERAKT_API_KEY and template configuration.";
    }
    return "";
}

function normalizePhoneForInterakt(string $phone, string $countryCode): ?string
{
    $digits = preg_replace("/\D+/", "", $phone);
    if (!is_string($digits)) {
        return null;
    }
    $digits = ltrim($digits, "0");
    if ($digits === "") {
        return null;
    }

    $countryDigits = preg_replace("/\D+/", "", $countryCode);
    if (is_string($countryDigits) && $countryDigits !== "") {
        $minLocalDigits = interaktMinLocalPhoneDigits();
        while (strpos($digits, $countryDigits) === 0 && strlen($digits) > $minLocalDigits) {
            $next = substr($digits, strlen($countryDigits));
            if (!is_string($next) || $next === "") {
                break;
            }
            $digits = $next;
        }
    }

    $digits = ltrim($digits, "0");
    $length = strlen($digits);
    if ($length < 8 || $length > 15) {
        return null;
    }
    return $digits;
}

function extractInteraktTargetPhone(array $normalized): ?string
{
    $contactPhones = isset($normalized["contact_phones"]) && is_array($normalized["contact_phones"])
        ? $normalized["contact_phones"]
        : [];
    $phone = firstPhone($contactPhones);
    if ($phone !== "") {
        return $phone;
    }

    $cdrPhone = nullableString($normalized["cdr_phone"] ?? null);
    if ($cdrPhone !== null) {
        return $cdrPhone;
    }

    return null;
}

function shouldDispatchInterakt(array $normalized): bool
{
    if (!INTERAKT_ENABLED) {
        return false;
    }

    if (!INTERAKT_ONLY_ON_PHONE_UPDATES) {
        return true;
    }

    $updatedKey = strtolower((string) (nullableString($normalized["updated_key"] ?? null) ?? ""));
    return $updatedKey === "phones";
}

function loadInteraktState(): array
{
    if (!is_file(INTERAKT_STATE_FILE)) {
        return [];
    }

    $raw = @file_get_contents(INTERAKT_STATE_FILE);
    if (!is_string($raw) || trim($raw) === "") {
        return [];
    }

    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : [];
}

function saveInteraktState(array $state): void
{
    $json = json_encode($state, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    if (!is_string($json)) {
        return;
    }
    @file_put_contents(INTERAKT_STATE_FILE, $json, LOCK_EX);
}

function appendInteraktDispatchLog(array $entry): void
{
    $line = json_encode($entry, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    if (!is_string($line)) {
        return;
    }
    @file_put_contents(INTERAKT_DISPATCH_LOG_FILE, $line . PHP_EOL, FILE_APPEND | LOCK_EX);
}

function postJsonWithBasicAuth(string $url, string $apiKey, array $payload): array
{
    $json = json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    if (!is_string($json)) {
        return ["ok" => false, "status" => 0, "error" => "Failed to serialize Interakt payload.", "body" => null];
    }

    if (function_exists("curl_init")) {
        $ch = curl_init($url);
        if ($ch === false) {
            return ["ok" => false, "status" => 0, "error" => "Failed to initialize cURL.", "body" => null];
        }

        curl_setopt($ch, CURLOPT_POST, true);
        curl_setopt($ch, CURLOPT_POSTFIELDS, $json);
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
        curl_setopt($ch, CURLOPT_TIMEOUT, INTERAKT_REQUEST_TIMEOUT_SECONDS);
        curl_setopt($ch, CURLOPT_HTTPHEADER, [
            "Authorization: Basic " . $apiKey,
            "Content-Type: application/json",
            "Accept: application/json",
        ]);

        $responseBody = curl_exec($ch);
        $statusCode = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $curlError = curl_error($ch);
        curl_close($ch);

        if ($responseBody === false) {
            return ["ok" => false, "status" => $statusCode, "error" => $curlError !== "" ? $curlError : "Interakt request failed.", "body" => null];
        }

        $decoded = json_decode((string) $responseBody, true);
        return [
            "ok" => $statusCode >= 200 && $statusCode < 300,
            "status" => $statusCode,
            "error" => $statusCode >= 200 && $statusCode < 300 ? null : "Interakt responded with HTTP " . $statusCode . ".",
            "body" => is_array($decoded) ? $decoded : ["raw" => (string) $responseBody],
        ];
    }

    $headers = [
        "Authorization: Basic " . $apiKey,
        "Content-Type: application/json",
        "Accept: application/json",
    ];
    $context = stream_context_create([
        "http" => [
            "method" => "POST",
            "header" => implode("\r\n", $headers) . "\r\n",
            "content" => $json,
            "timeout" => INTERAKT_REQUEST_TIMEOUT_SECONDS,
            "ignore_errors" => true,
        ],
    ]);

    $responseBody = @file_get_contents($url, false, $context);
    $statusCode = 0;
    if (isset($http_response_header) && is_array($http_response_header)) {
        foreach ($http_response_header as $headerLine) {
            if (preg_match("/^HTTP\/\S+\s+(\d{3})/", (string) $headerLine, $matches) === 1) {
                $statusCode = (int) $matches[1];
                break;
            }
        }
    }

    if ($responseBody === false) {
        return ["ok" => false, "status" => $statusCode, "error" => "Interakt request failed via stream.", "body" => null];
    }

    $decoded = json_decode((string) $responseBody, true);
    return [
        "ok" => $statusCode >= 200 && $statusCode < 300,
        "status" => $statusCode,
        "error" => $statusCode >= 200 && $statusCode < 300 ? null : "Interakt responded with HTTP " . $statusCode . ".",
        "body" => is_array($decoded) ? $decoded : ["raw" => (string) $responseBody],
    ];
}

function dispatchInteraktTemplate(array $normalized, string $event, array $meta): void
{
    if (!shouldDispatchInterakt($normalized)) {
        return;
    }

    $controls = interaktControls();
    $templateName = (string) ($controls["template"] ?? "");
    $apiKey = interaktApiKey();

    if (empty($controls["base_enabled"]) || empty($controls["runtime_enabled"])) {
        appendInteraktDispatchLog([
            "at" => date("c"),
            "event" => $event,
            "status" => "skipped",
            "reason" => "disabled",
            "template" => $templateName !== "" ? $templateName : null,
        ]);
        return;
    }
    if (empty($controls["configured"]) || $templateName === "" || $apiKey === "") {
        appendInteraktDispatchLog([
            "at" => date("c"),
            "event" => $event,
            "status" => "skipped",
            "reason" => "missing_config",
        ]);
        return;
    }

    $rawPhone = extractInteraktTargetPhone($normalized);
    if ($rawPhone === null) {
        appendInteraktDispatchLog([
            "at" => date("c"),
            "event" => $event,
            "status" => "skipped",
            "reason" => "missing_phone",
        ]);
        return;
    }

    $countryCode = interaktCountryCode();
    $phoneNumber = normalizePhoneForInterakt($rawPhone, $countryCode);
    if ($phoneNumber === null) {
        appendInteraktDispatchLog([
            "at" => date("c"),
            "event" => $event,
            "status" => "skipped",
            "reason" => "invalid_phone",
            "phone_raw" => $rawPhone,
        ]);
        return;
    }

    $state = loadInteraktState();
    $stateKey = strtolower($countryCode . "|" . $phoneNumber . "|" . $templateName);
    $nowTs = time();
    $lastTs = isset($state[$stateKey]) && is_int($state[$stateKey]) ? $state[$stateKey] : null;
    if ($lastTs !== null && INTERAKT_DEDUP_SECONDS > 0 && ($nowTs - $lastTs) < INTERAKT_DEDUP_SECONDS) {
        appendInteraktDispatchLog([
            "at" => date("c"),
            "event" => $event,
            "status" => "skipped",
            "reason" => "dedup_window",
            "phone" => $phoneNumber,
            "countryCode" => $countryCode,
            "template" => $templateName,
        ]);
        return;
    }

    $callbackSeed = nullableString($normalized["cdr_id"] ?? null)
        ?? nullableString($normalized["contact_id"] ?? null)
        ?? substr(sha1($event . "|" . $phoneNumber . "|" . ((string) ($meta["received_at"] ?? date("c")))), 0, 20);

    $payload = [
        "countryCode" => $countryCode,
        "phoneNumber" => $phoneNumber,
        "type" => "Template",
        "callbackData" => "superfone:" . $callbackSeed,
        "template" => [
            "name" => $templateName,
            "languageCode" => interaktTemplateLanguage(),
        ],
    ];

    $bodyValues = interaktTemplateBodyValues();
    // Dynamically inject customer name for the greeting template if no static values are provided
    if (empty($bodyValues) && $templateName === "superfone_greeting_template") {
        $customerName = joinNames(
            nullableString($normalized["contact_first_name"] ?? null),
            nullableString($normalized["contact_last_name"] ?? null)
        );
        if ($customerName === "") {
            $customerName = "Customer";
        }
        $bodyValues = [$customerName];
    }

    if (!empty($bodyValues)) {
        $payload["template"]["bodyValues"] = $bodyValues;
    }
    $headerValues = interaktTemplateHeaderValues();
    if (!empty($headerValues)) {
        $payload["template"]["headerValues"] = $headerValues;
    }
    $buttonValues = interaktTemplateButtonValues();
    if (!empty($buttonValues)) {
        $payload["template"]["buttonValues"] = $buttonValues;
    }

    $result = postJsonWithBasicAuth(INTERAKT_API_URL, $apiKey, $payload);
    $logEntry = [
        "at" => date("c"),
        "event" => $event,
        "status" => $result["ok"] ? "sent" : "failed",
        "phone" => $phoneNumber,
        "countryCode" => $countryCode,
        "template" => $templateName,
        "http_status" => (int) ($result["status"] ?? 0),
        "error" => $result["error"] ?? null,
    ];
    if (isset($result["body"])) {
        $logEntry["response"] = $result["body"];
    }
    appendInteraktDispatchLog($logEntry);

    if (!$result["ok"]) {
        return;
    }

    $state[$stateKey] = $nowTs;
    if (count($state) > INTERAKT_MAX_STATE_ENTRIES) {
        arsort($state, SORT_NUMERIC);
        $state = array_slice($state, 0, INTERAKT_MAX_STATE_ENTRIES, true);
    }
    saveInteraktState($state);
}

function normalizePhoneDigitsForLookup($value): ?string
{
    $text = nullableString($value);
    if ($text === null) {
        return null;
    }

    $digits = preg_replace("/\D+/", "", $text);
    if (!is_string($digits)) {
        return null;
    }
    $digits = ltrim($digits, "0");
    if ($digits === "") {
        return null;
    }
    return $digits;
}

function interaktCountryCodeForLookup($value): string
{
    $countryCode = nullableString($value);
    if ($countryCode === null) {
        return interaktCountryCode();
    }
    return $countryCode[0] === "+" ? $countryCode : ("+" . $countryCode);
}

function interaktPhoneLookupKey(string $countryCode, string $phoneDigits): string
{
    return strtolower($countryCode . "|" . $phoneDigits);
}

function loadInteraktDispatchEntries(int $limit): array
{
    if ($limit < 1) {
        $limit = DEFAULT_INTERAKT_LOG_LIMIT;
    }
    if (!is_file(INTERAKT_DISPATCH_LOG_FILE)) {
        return [];
    }

    $lines = @file(INTERAKT_DISPATCH_LOG_FILE, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
    if (!is_array($lines) || empty($lines)) {
        return [];
    }

    $entries = [];
    for ($index = count($lines) - 1; $index >= 0; $index--) {
        $decoded = json_decode((string) $lines[$index], true);
        if (!is_array($decoded)) {
            continue;
        }
        $entries[] = $decoded;
        if (count($entries) >= $limit) {
            break;
        }
    }

    return $entries;
}

function buildInteraktDispatchLookup(array $entries): array
{
    $byKey = [];
    $byDigits = [];

    foreach ($entries as $entry) {
        if (!is_array($entry)) {
            continue;
        }

        $phoneDigits = normalizePhoneDigitsForLookup($entry["phone"] ?? null);
        if ($phoneDigits === null) {
            continue;
        }

        $countryCode = interaktCountryCodeForLookup($entry["countryCode"] ?? null);
        $key = interaktPhoneLookupKey($countryCode, $phoneDigits);

        if (!isset($byKey[$key])) {
            $byKey[$key] = $entry;
        }
        if (!isset($byDigits[$phoneDigits])) {
            $byDigits[$phoneDigits] = $entry;
        }
    }

    return [
        "byKey" => $byKey,
        "byDigits" => $byDigits,
    ];
}

function buildInteraktStatusReport(int $statusLimit, int $scanLimit, int $logLimit, ?string $phoneFilter): array
{
    if ($statusLimit < 1) {
        $statusLimit = DEFAULT_INTERAKT_STATUS_LIMIT;
    }
    if ($statusLimit > MAX_QUERY_LIMIT) {
        $statusLimit = MAX_QUERY_LIMIT;
    }
    if ($scanLimit < $statusLimit) {
        $scanLimit = $statusLimit;
    }
    if ($scanLimit > MAX_QUERY_LIMIT) {
        $scanLimit = MAX_QUERY_LIMIT;
    }

    $events = loadEventItemsFromStorage($scanLimit);
    $dispatchEntries = loadInteraktDispatchEntries($logLimit);
    $dispatchLookup = buildInteraktDispatchLookup($dispatchEntries);
    $dispatchByKey = isset($dispatchLookup["byKey"]) && is_array($dispatchLookup["byKey"]) ? $dispatchLookup["byKey"] : [];
    $dispatchByDigits = isset($dispatchLookup["byDigits"]) && is_array($dispatchLookup["byDigits"]) ? $dispatchLookup["byDigits"] : [];

    $countryCode = interaktCountryCode();
    $numbers = [];
    $seenPhones = [];
    $filterDigits = normalizePhoneDigitsForLookup($phoneFilter);

    foreach ($events as $eventItem) {
        if (!is_array($eventItem)) {
            continue;
        }

        $rawPhone = nullableString($eventItem["customerPhone"] ?? null);
        if ($rawPhone === null) {
            continue;
        }

        $phoneDigits = normalizePhoneForInterakt($rawPhone, $countryCode);
        if ($phoneDigits === null) {
            $phoneDigits = normalizePhoneDigitsForLookup($rawPhone);
        }
        if ($phoneDigits === null) {
            continue;
        }

        if ($phoneFilter !== null && $phoneFilter !== "") {
            if ($filterDigits !== null) {
                if (strpos($phoneDigits, $filterDigits) === false && strpos($filterDigits, $phoneDigits) === false) {
                    continue;
                }
            } else {
                $phoneFilterLower = strtolower($phoneFilter);
                if (strpos(strtolower($rawPhone), $phoneFilterLower) === false && strpos(strtolower($phoneDigits), $phoneFilterLower) === false) {
                    continue;
                }
            }
        }

        $seenKey = interaktPhoneLookupKey($countryCode, $phoneDigits);
        if (isset($seenPhones[$seenKey])) {
            continue;
        }
        $seenPhones[$seenKey] = true;

        $dispatchEntry = $dispatchByKey[$seenKey] ?? ($dispatchByDigits[$phoneDigits] ?? null);
        $dispatchStatus = is_array($dispatchEntry) ? (nullableString($dispatchEntry["status"] ?? null) ?? "unknown") : "not_triggered";
        $triggered = $dispatchStatus === "sent";

        $numbers[] = [
            "phone" => $phoneDigits,
            "countryCode" => $countryCode,
            "rawPhone" => $rawPhone,
            "lastEventAt" => (string) (nullableString($eventItem["receivedAt"] ?? null) ?? date("c")),
            "lastEventType" => (string) (nullableString($eventItem["event"] ?? null) ?? ""),
            "triggered" => $triggered,
            "lastDispatchStatus" => $dispatchStatus,
            "lastDispatchAt" => is_array($dispatchEntry) ? nullableString($dispatchEntry["at"] ?? null) : null,
            "lastDispatchHttpStatus" => is_array($dispatchEntry) ? nullableInt($dispatchEntry["http_status"] ?? null) : null,
            "lastDispatchReason" => is_array($dispatchEntry) ? nullableString($dispatchEntry["reason"] ?? null) : null,
            "lastDispatchError" => is_array($dispatchEntry) ? nullableString($dispatchEntry["error"] ?? null) : null,
        ];

        if (count($numbers) >= $statusLimit) {
            break;
        }
    }

    $summary = [
        "total" => count($numbers),
        "triggered" => 0,
        "not_triggered" => 0,
        "failed" => 0,
        "skipped" => 0,
    ];
    foreach ($numbers as $number) {
        if (!is_array($number)) {
            continue;
        }
        $status = (string) ($number["lastDispatchStatus"] ?? "not_triggered");
        if ($status === "sent") {
            $summary["triggered"]++;
        } elseif ($status === "failed") {
            $summary["failed"]++;
            $summary["not_triggered"]++;
        } elseif ($status === "skipped") {
            $summary["skipped"]++;
            $summary["not_triggered"]++;
        } else {
            $summary["not_triggered"]++;
        }
    }

    return [
        "numbers" => $numbers,
        "summary" => $summary,
        "events_scanned" => count($events),
        "dispatch_logs_considered" => count($dispatchEntries),
    ];
}

function sendInteraktTemplateToPhoneManually(string $phoneInput): array
{
    $controls = interaktControls();
    $templateName = (string) ($controls["template"] ?? "");
    $apiKey = interaktApiKey();
    $countryCode = interaktCountryCode();

    if (empty($controls["base_enabled"]) || empty($controls["runtime_enabled"])) {
        appendInteraktDispatchLog([
            "at" => date("c"),
            "event" => "manual_trigger",
            "status" => "skipped",
            "reason" => "disabled",
            "countryCode" => $countryCode,
            "requested_phone" => $phoneInput,
            "manual" => true,
            "template" => $templateName !== "" ? $templateName : null,
        ]);
        return [
            "ok" => false,
            "error" => interaktDispatchBlockReason($controls),
            "status" => 0,
            "response_status" => 409,
            "countryCode" => $countryCode,
            "template" => $templateName !== "" ? $templateName : null,
        ];
    }

    if (empty($controls["configured"]) || $templateName === "" || $apiKey === "") {
        return [
            "ok" => false,
            "error" => interaktDispatchBlockReason($controls),
            "status" => 0,
            "response_status" => 422,
            "countryCode" => $countryCode,
            "template" => $templateName !== "" ? $templateName : null,
        ];
    }

    $phoneNumber = normalizePhoneForInterakt($phoneInput, $countryCode);
    if ($phoneNumber === null) {
        return [
            "ok" => false,
            "error" => "Invalid phone number.",
            "status" => 0,
            "response_status" => 422,
            "countryCode" => $countryCode,
            "template" => $templateName !== "" ? $templateName : null,
        ];
    }

    $payload = [
        "countryCode" => $countryCode,
        "phoneNumber" => $phoneNumber,
        "type" => "Template",
        "callbackData" => "manual:" . substr(sha1($phoneNumber . "|" . date("c")), 0, 20),
        "template" => [
            "name" => $templateName,
            "languageCode" => interaktTemplateLanguage(),
        ],
    ];

    $bodyValues = interaktTemplateBodyValues();
    if (!empty($bodyValues)) {
        $payload["template"]["bodyValues"] = $bodyValues;
    }
    $headerValues = interaktTemplateHeaderValues();
    if (!empty($headerValues)) {
        $payload["template"]["headerValues"] = $headerValues;
    }
    $buttonValues = interaktTemplateButtonValues();
    if (!empty($buttonValues)) {
        $payload["template"]["buttonValues"] = $buttonValues;
    }

    $result = postJsonWithBasicAuth(INTERAKT_API_URL, $apiKey, $payload);

    $logEntry = [
        "at" => date("c"),
        "event" => "manual_trigger",
        "status" => $result["ok"] ? "sent" : "failed",
        "phone" => $phoneNumber,
        "countryCode" => $countryCode,
        "template" => $templateName,
        "http_status" => (int) ($result["status"] ?? 0),
        "error" => $result["error"] ?? null,
        "manual" => true,
        "requested_phone" => $phoneInput,
    ];
    if (isset($result["body"])) {
        $logEntry["response"] = $result["body"];
    }
    appendInteraktDispatchLog($logEntry);

    if ($result["ok"]) {
        $state = loadInteraktState();
        $stateKey = strtolower($countryCode . "|" . $phoneNumber . "|" . $templateName);
        $state[$stateKey] = time();
        if (count($state) > INTERAKT_MAX_STATE_ENTRIES) {
            arsort($state, SORT_NUMERIC);
            $state = array_slice($state, 0, INTERAKT_MAX_STATE_ENTRIES, true);
        }
        saveInteraktState($state);
    }

    return [
        "ok" => (bool) ($result["ok"] ?? false),
        "status" => (int) ($result["status"] ?? 0),
        "response_status" => !empty($result["ok"]) ? 200 : 422,
        "error" => $result["error"] ?? null,
        "countryCode" => $countryCode,
        "phoneNumber" => $phoneNumber,
        "template" => $templateName,
        "response" => $result["body"] ?? null,
    ];
}

function safeTimestamp(?string $value): ?int
{
    if ($value === null || trim($value) === "") {
        return null;
    }
    $timestamp = strtotime($value);
    if ($timestamp === false) {
        return null;
    }
    return $timestamp;
}

function recordHash(array $record): string
{
    $json = json_encode($record, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    if (!is_string($json)) {
        return sha1(uniqid("sf", true));
    }
    return sha1($json);
}

function storageEventFiles(): array
{
    $files = glob(STORAGE_DIR . "/events-*.jsonl");
    if (!is_array($files) || empty($files)) {
        return [];
    }

    rsort($files, SORT_STRING);
    return $files;
}

function readLastPayloadRecord(): ?array
{
    if (!is_file(LAST_PAYLOAD_FILE)) {
        return null;
    }
    $lastRaw = @file_get_contents(LAST_PAYLOAD_FILE);
    if (!is_string($lastRaw) || trim($lastRaw) === "") {
        return null;
    }
    $decoded = json_decode($lastRaw, true);
    return is_array($decoded) ? $decoded : null;
}

function loadRecordsFromStorage(int $limit): array
{
    if (!is_dir(STORAGE_DIR)) {
        return [];
    }

    $records = [];
    $seen = [];
    $filesRead = 0;

    foreach (storageEventFiles() as $file) {
        if (!is_string($file) || !is_file($file)) {
            continue;
        }

        $lines = @file($file, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
        if (!is_array($lines) || empty($lines)) {
            continue;
        }

        for ($index = count($lines) - 1; $index >= 0; $index--) {
            $decoded = json_decode((string) $lines[$index], true);
            if (!is_array($decoded)) {
                continue;
            }
            $hash = recordHash($decoded);
            if (isset($seen[$hash])) {
                continue;
            }
            $seen[$hash] = true;
            $records[] = $decoded;
            if (count($records) >= $limit) {
                break 2;
            }
        }

        $filesRead++;
        if ($filesRead >= MAX_LOG_FILES_TO_SCAN) {
            break;
        }
    }

    if (empty($records)) {
        $lastPayload = readLastPayloadRecord();
        if (is_array($lastPayload)) {
            $records[] = $lastPayload;
        }
    }

    return $records;
}

function recordToRecentLogin(array $record): ?array
{
    if (!isset($record["normalized"]) || !is_array($record["normalized"])) {
        return null;
    }

    $normalized = $record["normalized"];
    $meta = isset($record["meta"]) && is_array($record["meta"]) ? $record["meta"] : [];

    $firstName = nullableString($normalized["contact_first_name"] ?? null);
    $lastName = nullableString($normalized["contact_last_name"] ?? null);
    $name = joinNames($firstName, $lastName);
    if ($name === "") {
        $name = "Recent Login";
    }

    $phones = isset($normalized["contact_phones"]) && is_array($normalized["contact_phones"])
        ? $normalized["contact_phones"]
        : [];
    $phone = firstPhone($phones);
    if ($phone === "") {
        $phone = (string) (nullableString($normalized["cdr_phone"] ?? null) ?? nullableString($normalized["staff_phone"] ?? null) ?? "");
    }

    $source = normalizeRecentLoginSource(
        nullableString($normalized["contact_source"] ?? null)
            ?? nullableString($normalized["contact_source_type"] ?? null)
            ?? nullableString($normalized["event"] ?? null)
    );

    $dateTime = nullableString($normalized["cdr_start"] ?? null)
        ?? nullableString($normalized["cdr_answer"] ?? null)
        ?? nullableString($normalized["cdr_end"] ?? null)
        ?? nullableString($meta["received_at"] ?? null)
        ?? date("c");

    $eventId = nullableString($normalized["cdr_id"] ?? null)
        ?? nullableString($normalized["contact_id"] ?? null)
        ?? nullableString($normalized["task_id"] ?? null)
        ?? substr(recordHash($record), 0, 16);

    return [
        "id" => "sf-" . $eventId,
        "name" => $name,
        "phone" => $phone,
        "source" => $source,
        "dateTime" => $dateTime,
    ];
}

function loadRecentLoginsFromLogs(int $limit): array
{
    $records = loadRecordsFromStorage($limit);
    $recentLogins = [];
    $seen = [];

    foreach ($records as $record) {
        if (!is_array($record)) {
            continue;
        }
        $mapped = recordToRecentLogin($record);
        if (!is_array($mapped)) {
            continue;
        }
        $key = $mapped["id"] . "|" . $mapped["dateTime"];
        if (isset($seen[$key])) {
            continue;
        }
        $seen[$key] = true;
        $recentLogins[] = $mapped;
    }

    usort($recentLogins, static function (array $left, array $right): int {
        $leftTs = safeTimestamp((string) ($left["dateTime"] ?? ""));
        $rightTs = safeTimestamp((string) ($right["dateTime"] ?? ""));
        return (($rightTs ?? 0) <=> ($leftTs ?? 0));
    });

    if (count($recentLogins) > $limit) {
        $recentLogins = array_slice($recentLogins, 0, $limit);
    }

    return $recentLogins;
}

function buildRecentLoginStats(array $records): array
{
    $stats = [
        "total" => count($records),
        "web" => 0,
        "counter" => 0,
        "interakt" => 0,
    ];

    foreach ($records as $record) {
        if (!is_array($record)) {
            continue;
        }
        $source = (string) ($record["source"] ?? "");
        if ($source === "web") {
            $stats["web"]++;
        } elseif ($source === "counter") {
            $stats["counter"]++;
        } elseif ($source === "interakt") {
            $stats["interakt"]++;
        }
    }

    return $stats;
}

function labelTitlesFromNormalized($labels): array
{
    if (!is_array($labels)) {
        return [];
    }
    $titles = [];
    foreach ($labels as $entry) {
        if (!is_array($entry)) {
            continue;
        }
        $title = nullableString($entry["title"] ?? null);
        if ($title !== null) {
            $titles[] = $title;
        }
    }
    return $titles;
}

function recordToEventItem(array $record): ?array
{
    if (!isset($record["normalized"]) || !is_array($record["normalized"])) {
        return null;
    }

    $normalized = $record["normalized"];
    $meta = isset($record["meta"]) && is_array($record["meta"]) ? $record["meta"] : [];
    $raw = isset($record["raw"]) && is_array($record["raw"]) ? $record["raw"] : [];

    $customerName = joinNames(
        nullableString($normalized["contact_first_name"] ?? null),
        nullableString($normalized["contact_last_name"] ?? null)
    );
    if ($customerName === "") {
        $customerName = "Recent Login";
    }

    $customerPhone = firstPhone(isset($normalized["contact_phones"]) && is_array($normalized["contact_phones"]) ? $normalized["contact_phones"] : []);
    if ($customerPhone === "") {
        $customerPhone = (string) (nullableString($normalized["cdr_phone"] ?? null) ?? "");
    }

    $staffName = joinNames(
        nullableString($normalized["staff_first_name"] ?? null),
        nullableString($normalized["staff_last_name"] ?? null)
    );

    $idSeed = nullableString($normalized["cdr_id"] ?? null)
        ?? nullableString($normalized["contact_id"] ?? null)
        ?? nullableString($normalized["task_id"] ?? null)
        ?? substr(recordHash($record), 0, 20);

    $receivedAt = nullableString($meta["received_at"] ?? null)
        ?? nullableString($normalized["cdr_start"] ?? null)
        ?? date("c");

    return [
        "id" => "sf-" . $idSeed,
        "receivedAt" => $receivedAt,
        "event" => (string) (nullableString($normalized["event"] ?? null) ?? ""),
        "customerPhone" => $customerPhone,
        "customerName" => $customerName,
        "staffName" => $staffName,
        "staffPhone" => (string) (nullableString($normalized["staff_phone"] ?? null) ?? ""),
        "callType" => (string) (nullableString($normalized["cdr_call_type"] ?? null) ?? ""),
        "disposition" => (string) (nullableString($normalized["cdr_disposition"] ?? null) ?? ""),
        "durationSec" => nullableInt($normalized["cdr_duration"] ?? null),
        "ringingSec" => nullableInt($normalized["cdr_ringing_duration"] ?? null),
        "source" => (string) (nullableString($normalized["contact_source"] ?? null) ?? ""),
        "labelTitles" => labelTitlesFromNormalized($normalized["contact_labels"] ?? null),
        "meta" => $meta,
        "normalized" => $normalized,
        "raw" => $raw,
    ];
}

function loadEventItemsFromStorage(int $scanLimit): array
{
    $records = loadRecordsFromStorage($scanLimit);
    $events = [];
    $seen = [];

    foreach ($records as $record) {
        if (!is_array($record)) {
            continue;
        }
        $mapped = recordToEventItem($record);
        if (!is_array($mapped)) {
            continue;
        }
        $key = ((string) ($mapped["id"] ?? "")) . "|" . ((string) ($mapped["receivedAt"] ?? ""));
        if (isset($seen[$key])) {
            continue;
        }
        $seen[$key] = true;
        $events[] = $mapped;
    }

    usort($events, static function (array $left, array $right): int {
        $leftTs = safeTimestamp((string) ($left["receivedAt"] ?? ""));
        $rightTs = safeTimestamp((string) ($right["receivedAt"] ?? ""));
        return (($rightTs ?? 0) <=> ($leftTs ?? 0));
    });

    return $events;
}

function eventMatchesFilters(array $event, array $filters): bool
{
    $eventFilter = nullableString($filters["event"] ?? null);
    if ($eventFilter !== null) {
        $value = (string) ($event["event"] ?? "");
        if (stripos($value, $eventFilter) === false) {
            return false;
        }
    }

    $callTypeFilter = nullableString($filters["callType"] ?? null);
    if ($callTypeFilter !== null) {
        $value = (string) ($event["callType"] ?? "");
        if (stripos($value, $callTypeFilter) === false) {
            return false;
        }
    }

    $dispositionFilter = nullableString($filters["disposition"] ?? null);
    if ($dispositionFilter !== null) {
        $value = (string) ($event["disposition"] ?? "");
        if (stripos($value, $dispositionFilter) === false) {
            return false;
        }
    }

    $phoneFilter = nullableString($filters["phone"] ?? null);
    if ($phoneFilter !== null) {
        $customerPhone = (string) ($event["customerPhone"] ?? "");
        $staffPhone = (string) ($event["staffPhone"] ?? "");
        if (stripos($customerPhone, $phoneFilter) === false && stripos($staffPhone, $phoneFilter) === false) {
            return false;
        }
    }

    $fromTs = safeTimestamp(nullableString($filters["from"] ?? null));
    if ($fromTs !== null) {
        $receivedTs = safeTimestamp((string) ($event["receivedAt"] ?? ""));
        if ($receivedTs === null || $receivedTs < $fromTs) {
            return false;
        }
    }

    $toTs = safeTimestamp(nullableString($filters["to"] ?? null));
    if ($toTs !== null) {
        $receivedTs = safeTimestamp((string) ($event["receivedAt"] ?? ""));
        if ($receivedTs === null || $receivedTs > $toTs) {
            return false;
        }
    }

    return true;
}

function applyEventFilters(array $events, array $filters): array
{
    $out = [];
    foreach ($events as $event) {
        if (!is_array($event)) {
            continue;
        }
        if (eventMatchesFilters($event, $filters)) {
            $out[] = $event;
        }
    }
    return $out;
}

function isInboundCallType(string $callType): bool
{
    $value = strtolower($callType);
    return strpos($value, "inbound") !== false || strpos($value, "incoming") !== false;
}

function isOutboundCallType(string $callType): bool
{
    $value = strtolower($callType);
    return strpos($value, "outbound") !== false || strpos($value, "outgoing") !== false;
}

function isAnsweredDisposition(string $disposition): bool
{
    $value = strtolower($disposition);
    return strpos($value, "answer") !== false || strpos($value, "connect") !== false;
}

function isMissedDisposition(string $disposition): bool
{
    $value = strtolower($disposition);
    return strpos($value, "miss") !== false
        || strpos($value, "noanswer") !== false
        || strpos($value, "no answer") !== false
        || strpos($value, "not connected") !== false;
}

function buildEventStats(array $events): array
{
    $stats = [
        "total" => count($events),
        "inbound" => 0,
        "outbound" => 0,
        "answered" => 0,
        "missed" => 0,
    ];

    foreach ($events as $event) {
        if (!is_array($event)) {
            continue;
        }

        $callType = (string) ($event["callType"] ?? "");
        $disposition = (string) ($event["disposition"] ?? "");

        if (isInboundCallType($callType)) {
            $stats["inbound"]++;
        } elseif (isOutboundCallType($callType)) {
            $stats["outbound"]++;
        }

        if (isAnsweredDisposition($disposition)) {
            $stats["answered"]++;
        }
        if (isMissedDisposition($disposition)) {
            $stats["missed"]++;
        }
    }

    return $stats;
}

// -----------------------------
// Auth / input
// -----------------------------
$headers = headersAll();
$queryToken = nullableString($_GET["token"] ?? null);
$headerToken = headerValue($headers, "X-Webhook-Token");
$authHeader = headerValue($headers, "Authorization");

$bearerToken = null;
if ($authHeader !== null && stripos($authHeader, "Bearer ") === 0) {
    $bearerToken = trim(substr($authHeader, 7));
}

$providedToken = $queryToken ?? $headerToken ?? $bearerToken;
if (!is_string($providedToken) || $providedToken === "" || !hash_equals(WEBHOOK_TOKEN, $providedToken)) {
    respond(401, ["ok" => false, "error" => "Unauthorized webhook request."]);
}

$method = strtoupper((string) ($_SERVER["REQUEST_METHOD"] ?? "GET"));
$mode = nullableString($_GET["mode"] ?? null);

if ($method === "GET") {

    if ($mode === "recent_logins") {
        $limit = clampLimit($_GET["limit"] ?? null, DEFAULT_RECENT_LOGINS_LIMIT);
        $recentLogins = loadRecentLoginsFromLogs($limit);

        respond(200, [
            "ok" => true,
            "mode" => "recent_logins",
            "count" => count($recentLogins),
            "recentLogins" => $recentLogins,
            "stats" => buildRecentLoginStats($recentLogins),
            "generated_at" => date("c"),
        ]);
    }

    if ($mode === "events") {
        $limit = clampLimit($_GET["limit"] ?? null, DEFAULT_EVENTS_LIMIT);
        $scanLimit = max($limit, DEFAULT_EVENTS_LIMIT);
        if ($scanLimit > MAX_QUERY_LIMIT) {
            $scanLimit = MAX_QUERY_LIMIT;
        }

        $events = loadEventItemsFromStorage($scanLimit);
        $filters = [
            "event" => nullableString($_GET["event"] ?? null),
            "callType" => nullableString($_GET["callType"] ?? null),
            "disposition" => nullableString($_GET["disposition"] ?? null),
            "phone" => nullableString($_GET["phone"] ?? null),
            "from" => nullableString($_GET["from"] ?? null),
            "to" => nullableString($_GET["to"] ?? null),
        ];

        $filtered = applyEventFilters($events, $filters);
        if (count($filtered) > $limit) {
            $filtered = array_slice($filtered, 0, $limit);
        }

        respond(200, [
            "ok" => true,
            "mode" => "events",
            "count" => count($filtered),
            "stats" => buildEventStats($filtered),
            "events" => $filtered,
            "generated_at" => date("c"),
        ]);
    }

    if ($mode === "interakt_status") {
        $statusLimit = clampLimit($_GET["limit"] ?? null, DEFAULT_INTERAKT_STATUS_LIMIT);
        $scanLimit = clampLimit($_GET["scanLimit"] ?? null, max($statusLimit, DEFAULT_EVENTS_LIMIT));
        $logLimit = clampLimit($_GET["logLimit"] ?? null, DEFAULT_INTERAKT_LOG_LIMIT);
        $phoneFilter = nullableString($_GET["phone"] ?? null);
        $format = strtolower((string) (nullableString($_GET["format"] ?? null) ?? "json"));
        $includeLogsRaw = strtolower((string) (nullableString($_GET["includeLogs"] ?? null) ?? ""));
        $includeLogs = $includeLogsRaw === "1" || $includeLogsRaw === "true" || $includeLogsRaw === "yes";

        $report = buildInteraktStatusReport($statusLimit, $scanLimit, $logLimit, $phoneFilter);
        $controls = interaktControls();
        $response = [
            "ok" => true,
            "mode" => "interakt_status",
            "summary" => $report["summary"] ?? ["total" => 0, "triggered" => 0, "not_triggered" => 0, "failed" => 0, "skipped" => 0],
            "numbers" => $report["numbers"] ?? [],
            "controls" => $controls,
            "events_scanned" => $report["events_scanned"] ?? 0,
            "dispatch_logs_considered" => $report["dispatch_logs_considered"] ?? 0,
            "generated_at" => date("c"),
        ];

        if ($includeLogs) {
            $response["dispatch_logs"] = loadInteraktDispatchEntries($logLimit);
        }

        if ($format === "html" || $format === "ui") {
            renderInteraktStatusHtml($response, $providedToken);
        }

        respond(200, $response);
    }

    respond(405, ["ok" => false, "error" => "Method not allowed. Use POST or GET mode=recent_logins/events/interakt_status."]);
}

if ($method !== "POST") {
    respond(405, ["ok" => false, "error" => "Method not allowed. Use POST."]);
}

$payload = parseIncomingPayloadOrFail();

if ($mode === "interakt_toggle") {
    if (!array_key_exists("enabled", $payload)) {
        respond(422, ["ok" => false, "mode" => "interakt_toggle", "error" => "Missing required field: enabled"]);
    }

    $enabled = normalizeBooleanInput($payload["enabled"]);
    if ($enabled === null) {
        respond(422, ["ok" => false, "mode" => "interakt_toggle", "error" => "Invalid enabled value. Use true or false."]);
    }
    $savedState = saveInteraktControlState($enabled);
    if ($savedState === null) {
        respond(500, ["ok" => false, "mode" => "interakt_toggle", "error" => "Failed to persist Interakt control state."]);
    }

    respond(200, [
        "ok" => true,
        "mode" => "interakt_toggle",
        "controls" => interaktControls(),
        "generated_at" => $savedState["updated_at"] ?? date("c"),
    ]);
}

if ($mode === "interakt_manual") {
    $phoneInput = nullableString($payload["phone"] ?? null)
        ?? nullableString($payload["phoneNumber"] ?? null)
        ?? nullableString($_GET["phone"] ?? null);
    if ($phoneInput === null) {
        respond(422, ["ok" => false, "mode" => "interakt_manual", "error" => "Missing required field: phone"]);
    }

    $manualResult = sendInteraktTemplateToPhoneManually($phoneInput);
    $statusCode = !empty($manualResult["ok"]) ? 200 : 422;
    $statusCode = (int) ($manualResult["response_status"] ?? (!empty($manualResult["ok"]) ? 200 : 422));
    respond($statusCode, [
        "ok" => (bool) ($manualResult["ok"] ?? false),
        "mode" => "interakt_manual",
        "phone" => $manualResult["phoneNumber"] ?? null,
        "countryCode" => $manualResult["countryCode"] ?? null,
        "template" => $manualResult["template"] ?? interaktTemplateName(),
        "http_status" => $manualResult["status"] ?? 0,
        "error" => $manualResult["error"] ?? null,
        "response" => $manualResult["response"] ?? null,
        "generated_at" => date("c"),
    ]);
}

// Sync website logins as leads (callable via cron or manual trigger).
if ($mode === "sync_website_leads") {
    if (!function_exists("pipeline_auto_create_lead_for_phone")) {
        respond(500, ["ok" => false, "mode" => "sync_website_leads", "error" => "google-cloud.php is not loaded."]);
    }

    // Accept an array of login records in the POST body: [{ name, phone, source? }]
    $records = [];
    if (isset($payload["records"]) && is_array($payload["records"])) {
        $records = $payload["records"];
    } elseif (pipeline_array_is_list($payload)) {
        $records = $payload;
    }

    $created = 0;
    $skipped = 0;
    $failed = 0;
    $errors = [];

    foreach ($records as $record) {
        if (!is_array($record)) {
            continue;
        }
        $phone = nullableString($record["phone"] ?? $record["mobile"] ?? $record["contact"] ?? null);
        if ($phone === null) {
            $skipped++;
            continue;
        }
        $name = nullableString($record["name"] ?? $record["customer_name"] ?? $record["first_name"] ?? null) ?? "Website Visitor";
        $source = "Website:" . (nullableString($record["source"] ?? null) ?? "web");

        $result = pipeline_auto_create_lead_for_phone($phone, $name, $source);
        if (!is_array($result) || !$result["ok"]) {
            $failed++;
            $errors[] = ["phone" => $phone, "error" => $result["error"] ?? "unknown"];
        } elseif (($result["action"] ?? "") === "created") {
            $created++;
        } else {
            $skipped++;
        }
    }

    respond(200, [
        "ok" => true,
        "mode" => "sync_website_leads",
        "created" => $created,
        "skipped" => $skipped,
        "failed" => $failed,
        "errors" => array_slice($errors, 0, 20),
        "generated_at" => date("c"),
    ]);
}

$event = nullableString($payload["event"] ?? null);
if ($event === null) {
    respond(422, ["ok" => false, "error" => "Missing required field: event"]);
}

// -----------------------------
// Normalize payload
// -----------------------------
$updatedKey = nullableString($payload["updated_key"] ?? null);
if ($updatedKey !== null && !in_array($updatedKey, ALLOWED_UPDATED_KEYS, true)) {
    $updatedKey = null;
}

$normalized = [
    "event" => $event,
    "superfone_number" => nullableString($payload["superfone_number"] ?? null),
    "organization_name" => nullableString($payload["organization_name"] ?? null),

    "updated_key" => $updatedKey,
    "updated_value" => $payload["updated_value"] ?? null,

    "contact_id" => nullableInt($payload["contact_id"] ?? null),
    "contact_first_name" => nullableString($payload["contact_first_name"] ?? null),
    "contact_last_name" => nullableString($payload["contact_last_name"] ?? null),
    "contact_phones" => normalizePhones($payload["contact_phones"] ?? null),
    "contact_source" => nullableString($payload["contact_source"] ?? null),
    "contact_source_type" => nullableString($payload["contact_source_type"] ?? null),
    "contact_lead_stage_id" => nullableInt($payload["contact_lead_stage_id"] ?? null),
    "contact_lead_stage_name" => nullableString($payload["contact_lead_stage_name"] ?? null),
    "contact_lead_group_id" => nullableInt($payload["contact_lead_group_id"] ?? null),
    "contact_lead_group_name" => nullableString($payload["contact_lead_group_name"] ?? null),
    "contact_labels" => normalizeIdTitleList($payload["contact_labels"] ?? null),
    "contact_products" => normalizeIdTitleList($payload["contact_products"] ?? null),
    "contact_assignee_user_id" => nullableInt($payload["contact_assignee_user_id"] ?? null),
    "contact_business_name" => nullableString($payload["contact_business_name"] ?? null),
    "contact_additional_info" => nullableString($payload["contact_additional_info"] ?? null),
    "contact_emails" => normalizeStringList($payload["contact_emails"] ?? null),

    "task_id" => nullableInt($payload["task_id"] ?? null),
    "task_type" => nullableString($payload["task_type"] ?? null),
    "task_status" => nullableString($payload["task_status"] ?? null),

    "staff_first_name" => nullableString($payload["staff_first_name"] ?? null),
    "staff_last_name" => nullableString($payload["staff_last_name"] ?? null),
    "staff_phone" => nullableString($payload["staff_phone"] ?? null),

    "cdr_id" => nullableInt($payload["cdr_id"] ?? null),
    "cdr_disposition" => nullableString($payload["cdr_disposition"] ?? null),
    "cdr_duration" => nullableInt($payload["cdr_duration"] ?? null),
    "cdr_call_type" => nullableString($payload["cdr_call_type"] ?? null),
    "cdr_start" => nullableIsoDate($payload["cdr_start"] ?? null),
    "cdr_answer" => nullableIsoDate($payload["cdr_answer"] ?? null),
    "cdr_end" => nullableIsoDate($payload["cdr_end"] ?? null),
    "cdr_phone" => nullableString($payload["cdr_phone"] ?? null),
    "cdr_ringing_duration" => nullableInt($payload["cdr_ringing_duration"] ?? null),
    "cdr_recording_url" => nullableString($payload["cdr_recording_url"] ?? null),
    "cdr_recording_status" => nullableString($payload["cdr_recording_status"] ?? null),
];

// -----------------------------
// Persist
// -----------------------------
ensureDir(STORAGE_DIR);

$meta = [
    "received_at" => date("c"),
    "ip" => $_SERVER["REMOTE_ADDR"] ?? null,
    "user_agent" => $_SERVER["HTTP_USER_AGENT"] ?? null,
];

$record = [
    "meta" => $meta,
    "normalized" => $normalized,
    "raw" => $payload,
];

// Save last payload for quick debugging
@file_put_contents(LAST_PAYLOAD_FILE, json_encode($record, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));

// Append daily jsonl
$logFile = eventLogFilePath();
rotateIfLarge($logFile);
$line = json_encode($record, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
if (!is_string($line)) {
    respond(500, ["ok" => false, "error" => "Failed to serialize payload."]);
}
@file_put_contents($logFile, $line . PHP_EOL, FILE_APPEND | LOCK_EX);

if (function_exists("pipeline_superfone_upsert_firestore")) {
    $firestoreResult = pipeline_superfone_upsert_firestore($record);
    if (!is_array($firestoreResult) || empty($firestoreResult["ok"])) {
        $errorLine = json_encode([
            "at" => date("c"),
            "error" => is_array($firestoreResult) ? ($firestoreResult["error"] ?? "Firestore upsert failed.") : "Firestore helper unavailable.",
            "event" => $event,
            "id" => is_array($firestoreResult) && isset($firestoreResult["id"]) ? $firestoreResult["id"] : null,
            "details" => is_array($firestoreResult) ? ($firestoreResult["body"] ?? $firestoreResult["details"] ?? null) : null,
        ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        if (is_string($errorLine)) {
            @file_put_contents(FIRESTORE_ERROR_LOG_FILE, $errorLine . PHP_EOL, FILE_APPEND | LOCK_EX);
        }
    }
}

// Auto-create lead for first-time callers (new phone numbers not already in leads).
// Resolve the staff member who handled the call so the lead is auto-assigned.
if (function_exists("pipeline_auto_create_lead_for_phone")) {
    $customerPhone = trim((string) ($normalized["cdr_phone"] ?? ""));
    $customerName = trim(
        joinNames(
            nullableString($normalized["contact_first_name"] ?? null),
            nullableString($normalized["contact_last_name"] ?? null)
        )
    );
    if ($customerPhone !== "") {
        $staffUserId = null;
        if (function_exists("pipeline_resolve_staff_user_id")) {
            $staffPhone = trim((string) ($normalized["staff_phone"] ?? ""));
            $staffName = trim(
                joinNames(
                    nullableString($normalized["staff_first_name"] ?? null),
                    nullableString($normalized["staff_last_name"] ?? null)
                )
            );
            if ($staffPhone !== "" || $staffName !== "") {
                $staffUserId = pipeline_resolve_staff_user_id($staffPhone, $staffName);
            }
        }

        $leadResult = pipeline_auto_create_lead_for_phone(
            $customerPhone,
            $customerName !== "" ? $customerName : "Superfone Caller",
            "Superfone:" . (nullableString($normalized["event"] ?? null) ?? "webhook"),
            $staffUserId
        );
        if (is_array($leadResult) && !$leadResult["ok"]) {
            $errorLine = json_encode([
                "at" => date("c"),
                "context" => "auto_create_lead",
                "error" => $leadResult["error"] ?? "unknown",
                "phone" => $customerPhone,
            ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
            if (is_string($errorLine)) {
                @file_put_contents(FIRESTORE_ERROR_LOG_FILE, $errorLine . PHP_EOL, FILE_APPEND | LOCK_EX);
            }
        }
    }
}

// Best-effort outbound template dispatch; never blocks webhook success response.
dispatchInteraktTemplate($normalized, $event, $meta);

respond(200, [
    "ok" => true,
    "message" => "Webhook received.",
    "event" => $event,
    "received_at" => $meta["received_at"],
]);
