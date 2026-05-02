<?php
declare(strict_types=1);

function pipeline_server_config(): array
{
    static $config = null;
    if (is_array($config)) {
        return $config;
    }

    $config = [];
    if (defined("SERVER_CONFIG_FILE") && is_string(SERVER_CONFIG_FILE) && is_file(SERVER_CONFIG_FILE)) {
        $loaded = require SERVER_CONFIG_FILE;
        if (is_array($loaded)) {
            $config = $loaded;
        }
    }

    return $config;
}

function pipeline_config_value(string $key, $default = null)
{
    $config = pipeline_server_config();
    if (array_key_exists($key, $config) && $config[$key] !== null && trim((string) $config[$key]) !== "") {
        return $config[$key];
    }

    $env = getenv($key);
    if ($env !== false && trim((string) $env) !== "") {
        return $env;
    }

    return $default;
}

function pipeline_array_is_list(array $value): bool
{
    $expected = 0;
    foreach (array_keys($value) as $key) {
        if ($key !== $expected) {
            return false;
        }
        $expected++;
    }
    return true;
}

function pipeline_base64url_encode(string $value): string
{
    return rtrim(strtr(base64_encode($value), "+/", "-_"), "=");
}

function pipeline_http_request(string $method, string $url, array $headers = [], ?string $body = null, int $timeout = 20): array
{
    $curl = curl_init($url);
    curl_setopt_array($curl, [
        CURLOPT_CUSTOMREQUEST => strtoupper($method),
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_TIMEOUT => $timeout,
        CURLOPT_CONNECTTIMEOUT => min(10, $timeout),
        CURLOPT_HEADER => false,
    ]);
    if ($body !== null) {
        curl_setopt($curl, CURLOPT_POSTFIELDS, $body);
    }

    $rawBody = curl_exec($curl);
    $status = (int) curl_getinfo($curl, CURLINFO_HTTP_CODE);
    $error = curl_error($curl);
    curl_close($curl);

    $decoded = null;
    if (is_string($rawBody) && trim($rawBody) !== "") {
        $decoded = json_decode($rawBody, true);
    }

    return [
        "ok" => $error === "" && $status >= 200 && $status < 300,
        "status" => $status,
        "body" => is_array($decoded) ? $decoded : $rawBody,
        "error" => $error !== "" ? $error : null,
    ];
}

function pipeline_google_service_account(): ?array
{
    static $account = null;
    if (is_array($account)) {
        return $account;
    }

    $inlineJson = pipeline_config_value("GOOGLE_SERVICE_ACCOUNT_JSON");
    $jsonPath = pipeline_config_value("GOOGLE_SERVICE_ACCOUNT_JSON_PATH");
    $decoded = null;

    if (is_string($inlineJson) && trim($inlineJson) !== "") {
        $decoded = json_decode($inlineJson, true);
    } elseif (is_string($jsonPath) && is_file($jsonPath)) {
        $raw = file_get_contents($jsonPath);
        $decoded = is_string($raw) ? json_decode($raw, true) : null;
    }

    if (!is_array($decoded)) {
        return null;
    }

    $required = ["client_email", "private_key", "token_uri", "project_id"];
    foreach ($required as $key) {
        if (!isset($decoded[$key]) || trim((string) $decoded[$key]) === "") {
            return null;
        }
    }

    $account = $decoded;
    return $account;
}

function pipeline_google_access_token(array $scopes): ?string
{
    static $cache = [];
    sort($scopes, SORT_STRING);
    $cacheKey = implode(" ", $scopes);

    if (isset($cache[$cacheKey]) && isset($cache[$cacheKey]["token"], $cache[$cacheKey]["expires_at"]) && $cache[$cacheKey]["expires_at"] > time() + 30) {
        return $cache[$cacheKey]["token"];
    }

    $serviceAccount = pipeline_google_service_account();
    if (!is_array($serviceAccount)) {
        return null;
    }

    $now = time();
    $jwtHeader = ["alg" => "RS256", "typ" => "JWT"];
    $jwtPayload = [
        "iss" => $serviceAccount["client_email"],
        "scope" => implode(" ", $scopes),
        "aud" => $serviceAccount["token_uri"],
        "iat" => $now,
        "exp" => $now + 3600,
    ];

    $segments = [
        pipeline_base64url_encode(json_encode($jwtHeader, JSON_UNESCAPED_SLASHES)),
        pipeline_base64url_encode(json_encode($jwtPayload, JSON_UNESCAPED_SLASHES)),
    ];
    $signatureBase = implode(".", $segments);

    $signature = "";
    $ok = openssl_sign($signatureBase, $signature, $serviceAccount["private_key"], "sha256WithRSAEncryption");
    if (!$ok) {
        return null;
    }
    $assertion = $signatureBase . "." . pipeline_base64url_encode($signature);

    $response = pipeline_http_request(
        "POST",
        $serviceAccount["token_uri"],
        ["Content-Type: application/x-www-form-urlencoded"],
        http_build_query([
            "grant_type" => "urn:ietf:params:oauth:grant-type:jwt-bearer",
            "assertion" => $assertion,
        ]),
        20
    );

    if (!$response["ok"] || !is_array($response["body"]) || !isset($response["body"]["access_token"])) {
        return null;
    }

    $token = (string) $response["body"]["access_token"];
    $expiresIn = (int) ($response["body"]["expires_in"] ?? 3600);
    $cache[$cacheKey] = [
        "token" => $token,
        "expires_at" => time() + max(60, $expiresIn),
    ];

    return $token;
}

function pipeline_firestore_encode_value($value): array
{
    if ($value === null) {
        return ["nullValue" => null];
    }
    if (is_bool($value)) {
        return ["booleanValue" => $value];
    }
    if (is_int($value)) {
        return ["integerValue" => (string) $value];
    }
    if (is_float($value)) {
        return ["doubleValue" => $value];
    }
    if (is_string($value)) {
        return ["stringValue" => $value];
    }
    if (is_array($value)) {
        if (pipeline_array_is_list($value)) {
            $items = [];
            foreach ($value as $item) {
                $items[] = pipeline_firestore_encode_value($item);
            }
            return ["arrayValue" => ["values" => $items]];
        }

        $fields = [];
        foreach ($value as $key => $item) {
            $fields[(string) $key] = pipeline_firestore_encode_value($item);
        }
        return ["mapValue" => ["fields" => $fields]];
    }

    return ["stringValue" => (string) $value];
}

function pipeline_firestore_upsert_document(string $collectionPath, string $docId, array $payload): array
{
    $token = pipeline_google_access_token(["https://www.googleapis.com/auth/datastore"]);
    $serviceAccount = pipeline_google_service_account();
    if ($token === null || !is_array($serviceAccount)) {
        return ["ok" => false, "error" => "Google service account is not configured."];
    }

    $projectId = (string) pipeline_config_value("FIREBASE_PROJECT_ID", $serviceAccount["project_id"]);
    $databaseId = (string) pipeline_config_value("FIREBASE_FIRESTORE_DATABASE_ID", "pipeline");
    $segments = array_map("rawurlencode", explode("/", trim($collectionPath . "/" . $docId, "/")));
    $url = sprintf(
        "https://firestore.googleapis.com/v1/projects/%s/databases/%s/documents/%s",
        rawurlencode($projectId),
        rawurlencode($databaseId),
        implode("/", $segments)
    );

    $fields = [];
    foreach ($payload as $key => $value) {
        $fields[$key] = pipeline_firestore_encode_value($value);
    }

    return pipeline_http_request(
        "PATCH",
        $url,
        [
            "Authorization: Bearer " . $token,
            "Content-Type: application/json",
        ],
        json_encode(["fields" => $fields], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
        20
    );
}

function pipeline_firestore_decode_value(array $value)
{
    if (array_key_exists("nullValue", $value)) return null;
    if (isset($value["booleanValue"])) return (bool) $value["booleanValue"];
    if (isset($value["integerValue"])) return (int) $value["integerValue"];
    if (isset($value["doubleValue"])) return (float) $value["doubleValue"];
    if (isset($value["stringValue"])) return (string) $value["stringValue"];
    if (isset($value["arrayValue"]["values"]) && is_array($value["arrayValue"]["values"])) {
        return array_map("pipeline_firestore_decode_value", $value["arrayValue"]["values"]);
    }
    if (isset($value["mapValue"]["fields"]) && is_array($value["mapValue"]["fields"])) {
        $result = [];
        foreach ($value["mapValue"]["fields"] as $key => $fieldValue) {
            $result[$key] = pipeline_firestore_decode_value($fieldValue);
        }
        return $result;
    }
    return null;
}

function pipeline_firestore_run_query(string $collectionId, array $fieldFilters, int $limit = 1): array
{
    $token = pipeline_google_access_token(["https://www.googleapis.com/auth/datastore"]);
    $serviceAccount = pipeline_google_service_account();
    if ($token === null || !is_array($serviceAccount)) {
        return ["ok" => false, "error" => "Google service account is not configured.", "documents" => []];
    }

    $projectId = (string) pipeline_config_value("FIREBASE_PROJECT_ID", $serviceAccount["project_id"]);
    $databaseId = (string) pipeline_config_value("FIREBASE_FIRESTORE_DATABASE_ID", "pipeline");
    $url = sprintf(
        "https://firestore.googleapis.com/v1/projects/%s/databases/%s/documents:runQuery",
        rawurlencode($projectId),
        rawurlencode($databaseId)
    );

    $compositeFilters = [];
    foreach ($fieldFilters as $field => $value) {
        $compositeFilters[] = [
            "fieldFilter" => [
                "field" => ["fieldPath" => $field],
                "op" => "EQUAL",
                "value" => pipeline_firestore_encode_value($value)
            ]
        ];
    }

    $where = count($compositeFilters) === 1
        ? $compositeFilters[0]
        : ["compositeFilter" => ["op" => "AND", "filters" => $compositeFilters]];

    $body = [
        "structuredQuery" => [
            "from" => [["collectionId" => $collectionId]],
            "where" => $where,
            "limit" => $limit
        ]
    ];

    $response = pipeline_http_request(
        "POST",
        $url,
        [
            "Authorization: Bearer " . $token,
            "Content-Type: application/json",
        ],
        json_encode($body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
        20
    );

    if (!$response["ok"] || !is_array($response["body"])) {
        return ["ok" => false, "error" => $response["error"] ?? "Query failed.", "documents" => []];
    }

    $documents = [];
    foreach ($response["body"] as $item) {
        if (!is_array($item) || !isset($item["document"]["fields"])) {
            continue;
        }
        $fields = [];
        foreach ($item["document"]["fields"] as $key => $fieldValue) {
            $fields[$key] = pipeline_firestore_decode_value($fieldValue);
        }
        $fields["__id"] = basename((string) ($item["document"]["name"] ?? ""));
        $documents[] = $fields;
    }

    return ["ok" => true, "documents" => $documents];
}

function pipeline_firestore_create_document(string $collectionPath, array $payload): array
{
    $token = pipeline_google_access_token(["https://www.googleapis.com/auth/datastore"]);
    $serviceAccount = pipeline_google_service_account();
    if ($token === null || !is_array($serviceAccount)) {
        return ["ok" => false, "error" => "Google service account is not configured."];
    }

    $projectId = (string) pipeline_config_value("FIREBASE_PROJECT_ID", $serviceAccount["project_id"]);
    $databaseId = (string) pipeline_config_value("FIREBASE_FIRESTORE_DATABASE_ID", "pipeline");
    $url = sprintf(
        "https://firestore.googleapis.com/v1/projects/%s/databases/%s/documents/%s",
        rawurlencode($projectId),
        rawurlencode($databaseId),
        rawurlencode($collectionPath)
    );

    $fields = [];
    foreach ($payload as $key => $value) {
        $fields[$key] = pipeline_firestore_encode_value($value);
    }

    return pipeline_http_request(
        "POST",
        $url,
        [
            "Authorization: Bearer " . $token,
            "Content-Type: application/json",
        ],
        json_encode(["fields" => $fields], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
        20
    );
}

function pipeline_normalize_phone_digits(string $phone): string
{
    $digits = preg_replace("/\D+/", "", $phone);
    if (!is_string($digits) || $digits === "") {
        return "";
    }
    // Take last 10 digits (standard Indian mobile)
    if (strlen($digits) > 10) {
        $digits = substr($digits, -10);
    }
    return $digits;
}

function pipeline_resolve_staff_user_id(string $staffPhone, string $staffName): ?string
{
    $normalizedStaffPhone = pipeline_normalize_phone_digits($staffPhone);

    // Try matching by phone number first
    if ($normalizedStaffPhone !== "" && strlen($normalizedStaffPhone) >= 10) {
        $byPhone = pipeline_firestore_run_query("users", ["phone" => $normalizedStaffPhone], 1);
        if ($byPhone["ok"] && !empty($byPhone["documents"])) {
            return (string) ($byPhone["documents"][0]["__id"] ?? "");
        }
    }

    // Fall back to name matching
    $trimmedName = trim($staffName);
    if ($trimmedName !== "") {
        $byName = pipeline_firestore_run_query("users", ["name" => $trimmedName], 1);
        if ($byName["ok"] && !empty($byName["documents"])) {
            return (string) ($byName["documents"][0]["__id"] ?? "");
        }
    }

    return null;
}

function pipeline_auto_create_lead_for_phone(string $phone, string $name, string $source, ?string $assignedTo = null): array
{
    $normalizedPhone = pipeline_normalize_phone_digits($phone);
    if ($normalizedPhone === "" || strlen($normalizedPhone) < 8) {
        return ["ok" => false, "action" => "skipped", "reason" => "invalid_phone"];
    }

    // Check if a lead with this phone already exists
    $existing = pipeline_firestore_run_query("leads", ["customerPhone" => $normalizedPhone], 1);
    if ($existing["ok"] && !empty($existing["documents"])) {
        return ["ok" => true, "action" => "skipped", "reason" => "existing_lead"];
    }

    // Also check with the raw phone in case it's stored differently
    if ($normalizedPhone !== $phone) {
        $existingRaw = pipeline_firestore_run_query("leads", ["customerPhone" => trim($phone)], 1);
        if ($existingRaw["ok"] && !empty($existingRaw["documents"])) {
            return ["ok" => true, "action" => "skipped", "reason" => "existing_lead"];
        }
    }

    $now = date("c");
    $leadPayload = [
        "customerName" => trim($name) !== "" ? trim($name) : "Unknown",
        "customerPhone" => $normalizedPhone,
        "source" => $source,
        "status" => is_string($assignedTo) && $assignedTo !== "" ? "Assigned" : "Pending",
        "createdAt" => $now,
        "updatedAt" => $now
    ];

    if (is_string($assignedTo) && $assignedTo !== "") {
        $leadPayload["assignedTo"] = $assignedTo;
    }

    $result = pipeline_firestore_create_document("leads", $leadPayload);
    if (!$result["ok"]) {
        return ["ok" => false, "action" => "failed", "error" => $result["error"] ?? "Failed to create lead."];
    }

    return ["ok" => true, "action" => "created", "phone" => $normalizedPhone, "source" => $source, "assignedTo" => $assignedTo];
}

function pipeline_superfone_document_id(array $record): string
{
    $normalized = isset($record["normalized"]) && is_array($record["normalized"]) ? $record["normalized"] : [];
    $meta = isset($record["meta"]) && is_array($record["meta"]) ? $record["meta"] : [];
    $cdrId = isset($normalized["cdr_id"]) ? trim((string) $normalized["cdr_id"]) : "";
    $cdrStart = isset($normalized["cdr_start"]) ? trim((string) $normalized["cdr_start"]) : "";
    if ($cdrId !== "" && $cdrStart !== "") {
        return "cdr-" . $cdrId . "-" . substr(sha1($cdrStart), 0, 12);
    }

    $seed = json_encode([
        "event" => $normalized["event"] ?? null,
        "phone" => $normalized["cdr_phone"] ?? null,
        "staffPhone" => $normalized["staff_phone"] ?? null,
        "receivedAt" => $meta["received_at"] ?? null,
    ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);

    return "sf-" . substr(sha1((string) $seed), 0, 20);
}

function pipeline_superfone_branch_id(array $normalized): string
{
    $blob = strtolower(
        (string) ($normalized["contact_lead_group_name"] ?? "") . " " .
        (string) ($normalized["contact_lead_stage_name"] ?? "")
    );
    if (strpos($blob, "rjy") !== false || strpos($blob, "rajahmundry") !== false) return "2";
    if (strpos($blob, "kkd") !== false || strpos($blob, "kakinada") !== false) return "1";
    if (strpos($blob, "vizag") !== false || strpos($blob, "vskp") !== false || strpos($blob, "visakhapatnam") !== false) return "0";
    return "unknown";
}

function pipeline_superfone_branch_name(string $branchId): string
{
    if ($branchId === "0") return "Visakhapatnam";
    if ($branchId === "1") return "Kakinada";
    if ($branchId === "2") return "Rajahmundry";
    return "Unknown";
}

function pipeline_superfone_firestore_payload(array $record): array
{
    $normalized = isset($record["normalized"]) && is_array($record["normalized"]) ? $record["normalized"] : [];
    $meta = isset($record["meta"]) && is_array($record["meta"]) ? $record["meta"] : [];
    $customerName = trim((string) (($normalized["contact_first_name"] ?? "") . " " . ($normalized["contact_last_name"] ?? "")));
    $staffName = trim((string) (($normalized["staff_first_name"] ?? "") . " " . ($normalized["staff_last_name"] ?? "")));
    $callType = (string) ($normalized["cdr_call_type"] ?? "");
    $branchId = pipeline_superfone_branch_id($normalized);
    $callDirection = stripos($callType, "out") !== false ? "Outgoing" : (stripos($callType, "in") !== false ? "Incoming" : "Unknown");

    return [
        "id" => pipeline_superfone_document_id($record),
        "receivedAt" => (string) ($meta["received_at"] ?? date("c")),
        "event" => (string) ($normalized["event"] ?? ""),
        "customerPhone" => (string) ($normalized["cdr_phone"] ?? ""),
        "customerName" => $customerName !== "" ? $customerName : "Unknown",
        "staffName" => $staffName,
        "staffPhone" => (string) ($normalized["staff_phone"] ?? ""),
        "callType" => $callType,
        "disposition" => (string) ($normalized["cdr_disposition"] ?? ""),
        "durationSec" => isset($normalized["cdr_duration"]) ? (int) $normalized["cdr_duration"] : 0,
        "ringingSec" => isset($normalized["cdr_ringing_duration"]) ? (int) $normalized["cdr_ringing_duration"] : 0,
        "source" => (string) ($normalized["contact_source"] ?? ""),
        "labelTitles" => [],
        "branchId" => $branchId,
        "branchName" => pipeline_superfone_branch_name($branchId),
        "callDirection" => $callDirection,
        "talkSeconds" => isset($normalized["cdr_duration"]) ? (int) $normalized["cdr_duration"] : 0,
        "meta" => $meta,
        "normalized" => $normalized,
        "raw" => isset($record["raw"]) && is_array($record["raw"]) ? $record["raw"] : [],
    ];
}

function pipeline_superfone_upsert_firestore(array $record): array
{
    $payload = pipeline_superfone_firestore_payload($record);
    return pipeline_firestore_upsert_document("superfoneEvents", $payload["id"], $payload);
}

function pipeline_drive_request(string $method, string $url, string $token, array $headers = [], ?string $body = null): array
{
    $allHeaders = array_merge(["Authorization: Bearer " . $token], $headers);
    return pipeline_http_request($method, $url, $allHeaders, $body, 60);
}

function pipeline_drive_ensure_folder_path(string $rootFolderId, string $folderPath, string $token): string
{
    $currentParent = $rootFolderId;
    $segments = preg_split('/[\\\\\\/]+/', trim($folderPath));
    if (!is_array($segments)) {
        return $currentParent;
    }

    foreach ($segments as $segment) {
        $name = trim((string) $segment);
        if ($name === "") {
            continue;
        }
        $query = sprintf(
            "name = '%s' and mimeType = 'application/vnd.google-apps.folder' and '%s' in parents and trashed = false",
            str_replace("'", "\\'", $name),
            $currentParent
        );
        $lookup = pipeline_drive_request("GET", "https://www.googleapis.com/drive/v3/files?q=" . rawurlencode($query) . "&fields=files(id,name)&supportsAllDrives=true&includeItemsFromAllDrives=true", $token);
        $existingId = is_array($lookup["body"]) && isset($lookup["body"]["files"][0]["id"]) ? (string) $lookup["body"]["files"][0]["id"] : "";
        if ($existingId !== "") {
            $currentParent = $existingId;
            continue;
        }

        $create = pipeline_drive_request(
            "POST",
            "https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id,name",
            $token,
            ["Content-Type: application/json"],
            json_encode([
                "name" => $name,
                "mimeType" => "application/vnd.google-apps.folder",
                "parents" => [$currentParent],
            ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)
        );
        if (!$create["ok"] || !is_array($create["body"]) || !isset($create["body"]["id"])) {
            return $currentParent;
        }
        $currentParent = (string) $create["body"]["id"];
    }

    return $currentParent;
}

function pipeline_drive_upload_shared_file(array $file, string $folderPath = "", string $description = ""): array
{
    $token = pipeline_google_access_token(["https://www.googleapis.com/auth/drive"]);
    $rootFolderId = (string) pipeline_config_value("GOOGLE_DRIVE_SHARED_FOLDER_ID", "");
    if ($token === null || $rootFolderId === "") {
        return ["ok" => false, "error" => "Google Drive shared folder is not configured."];
    }
    if (!isset($file["tmp_name"], $file["name"]) || !is_file((string) $file["tmp_name"])) {
        return ["ok" => false, "error" => "Uploaded file is missing."];
    }

    $parentId = $folderPath !== "" ? pipeline_drive_ensure_folder_path($rootFolderId, $folderPath, $token) : $rootFolderId;
    $mimeType = isset($file["type"]) && trim((string) $file["type"]) !== "" ? (string) $file["type"] : "application/octet-stream";
    $binary = file_get_contents((string) $file["tmp_name"]);
    if (!is_string($binary)) {
        return ["ok" => false, "error" => "Failed to read uploaded file."];
    }

    $metadata = [
        "name" => basename((string) $file["name"]),
        "parents" => [$parentId],
    ];
    if ($description !== "") {
        $metadata["description"] = $description;
    }

    $boundary = "pipeline_" . bin2hex(random_bytes(8));
    $body = "--{$boundary}\r\n"
        . "Content-Type: application/json; charset=UTF-8\r\n\r\n"
        . json_encode($metadata, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\r\n"
        . "--{$boundary}\r\n"
        . "Content-Type: {$mimeType}\r\n\r\n"
        . $binary . "\r\n"
        . "--{$boundary}--";

    $upload = pipeline_drive_request(
        "POST",
        "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,mimeType,webViewLink,webContentLink,parents",
        $token,
        ["Content-Type: multipart/related; boundary=" . $boundary],
        $body
    );
    if (!$upload["ok"] || !is_array($upload["body"]) || !isset($upload["body"]["id"])) {
        return ["ok" => false, "error" => "Drive upload failed.", "details" => $upload["body"] ?? null];
    }

    $fileId = (string) $upload["body"]["id"];
    pipeline_drive_request(
        "POST",
        "https://www.googleapis.com/drive/v3/files/" . rawurlencode($fileId) . "/permissions?supportsAllDrives=true",
        $token,
        ["Content-Type: application/json"],
        json_encode(["role" => "reader", "type" => "anyone"], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)
    );

    return ["ok" => true, "file" => $upload["body"], "folderId" => $parentId];
}
