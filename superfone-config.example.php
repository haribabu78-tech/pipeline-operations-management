<?php
declare(strict_types=1);

/**
 * Copy to `superfone-config.php` on server (same folder as superfone-webhook.php).
 * Keep this file private and out of git.
 */
return [
    "SUPERFONE_BACKFILL_TOKEN" => "REPLACE_WITH_PRIVATE_BACKFILL_TOKEN",
    "INTERAKT_API_KEY" => "REPLACE_WITH_INTERAKT_API_KEY",
    "INTERAKT_TEMPLATE_NAME" => "rjy_helicopter_with_flow",
    "INTERAKT_TEMPLATE_LANGUAGE" => "en",
    "INTERAKT_COUNTRY_CODE" => "+91",
    "INTERAKT_MIN_LOCAL_PHONE_DIGITS" => "10",
    "INTERAKT_TEMPLATE_HEADER_MEDIA_URL" => "https://example.com/path/to/header-image.jpg",
    "FIREBASE_PROJECT_ID" => "a-square-6720c",
    "FIREBASE_FIRESTORE_DATABASE_ID" => "pipeline",
    "GOOGLE_SERVICE_ACCOUNT_JSON_PATH" => __DIR__ . "/service-account.json",
    "GOOGLE_DRIVE_SHARED_FOLDER_ID" => "REPLACE_WITH_SHARED_DRIVE_FOLDER_ID",
];
