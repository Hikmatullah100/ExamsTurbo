<?php
// Sends an exam page with the meta title / description / keywords published in
// Admin > Exam Content. The exam pages are static files; .htaccess routes them here.
// If the database does not answer, the page is sent unchanged.

declare(strict_types=1);
ini_set('display_errors', '0');

// Public (publishable) key, the same one the website uses in js/supabase.js.
const SUPABASE_URL = 'https://zfmjphrmmomqetwybnvf.supabase.co';
const SUPABASE_KEY = 'sb_publishable_3E-kU_72T0qqWQ7bFEyTaQ_NHKqGCzK';
const CACHE_SECONDS = 60;

function fetch_vendor_meta(string $vendor): ?array
{
    if (!function_exists('curl_init')) {
        error_log('exam-meta: the PHP curl extension is off, meta titles are not applied');
        return null;
    }
    $query = http_build_query([
        'select' => 'exam_id,meta_title,meta_description,meta_keywords,exams!inner(vendor_id)',
        'status' => 'eq.published',
        'exams.vendor_id' => 'eq.' . $vendor,
        'or' => '(meta_title.not.is.null,meta_description.not.is.null,meta_keywords.not.is.null)',
    ]);
    $request = curl_init(SUPABASE_URL . '/rest/v1/exam_content?' . $query);
    curl_setopt_array($request, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => ['apikey: ' . SUPABASE_KEY],
        CURLOPT_CONNECTTIMEOUT => 2,
        CURLOPT_TIMEOUT => 3,
    ]);
    $body = curl_exec($request);
    $status = curl_getinfo($request, CURLINFO_RESPONSE_CODE);
    $rows = $status === 200 && is_string($body) ? json_decode($body, true) : null;
    if (!is_array($rows)) {
        error_log("exam-meta: Supabase answered $status");
        return null;
    }
    return array_column($rows, null, 'exam_id');
}

// Kept for a minute in a folder outside public_html.
function vendor_meta(string $vendor): array
{
    $folder = dirname(__DIR__) . '/.examsturbo-cache';
    $file = "$folder/$vendor.json";
    $saved = is_file($file) ? json_decode((string) file_get_contents($file), true) : null;
    if (is_array($saved) && time() - (int) filemtime($file) < CACHE_SECONDS) {
        return $saved;
    }
    // When the database is down, keep the last known values and try again in a minute.
    $meta = fetch_vendor_meta($vendor) ?? (is_array($saved) ? $saved : []);
    if (is_dir($folder) || @mkdir($folder, 0700)) {
        @file_put_contents($file, json_encode($meta), LOCK_EX);
    }
    return $meta;
}

function set_meta(string $html, string $attribute, string $value): string
{
    $tag = "<meta $attribute content=\"" . htmlspecialchars($value, ENT_COMPAT, 'UTF-8') . '" />';
    $pattern = '/<meta ' . preg_quote($attribute, '/') . ' content="[^"]*"\s*\/?>/';
    $result = preg_replace_callback($pattern, fn() => $tag, $html, 1, $count);
    if ($result === null) {
        return $html;
    }
    return $count ? $result : str_replace('</head>', "  $tag\n  </head>", $html);
}

function apply_meta(string $html, array $meta): string
{
    $title = trim((string) ($meta['meta_title'] ?? ''));
    $description = trim((string) ($meta['meta_description'] ?? ''));
    $keywords = trim((string) ($meta['meta_keywords'] ?? ''));
    if ($title !== '') {
        $tag = '<title>' . htmlspecialchars($title, ENT_NOQUOTES, 'UTF-8') . '</title>';
        $html = preg_replace_callback('/<title>[^<]*<\/title>/', fn() => $tag, $html, 1) ?? $html;
        $html = set_meta($html, 'property="og:title"', $title);
        $html = set_meta($html, 'name="twitter:title"', $title);
    }
    if ($description !== '') {
        $html = set_meta($html, 'name="description"', $description);
        $html = set_meta($html, 'property="og:description"', $description);
        $html = set_meta($html, 'name="twitter:description"', $description);
    }
    return $keywords !== '' ? set_meta($html, 'name="keywords"', $keywords) : $html;
}

$vendor = $_GET['vendor'] ?? '';
$exam = $_GET['exam'] ?? '';
$valid = is_string($vendor) && is_string($exam)
    && preg_match('/^[a-z0-9-]+$/D', $vendor) && preg_match('/^[a-z0-9-]+$/D', $exam);
$page = $valid ? __DIR__ . "/vendors/$vendor/$exam/index.html" : '';

header('Content-Type: text/html; charset=utf-8');
if ($page === '' || !is_file($page)) {
    http_response_code(404);
    readfile(__DIR__ . '/404.html');
    exit;
}

$html = (string) file_get_contents($page);
if (preg_match('/EXAM_PAGE_DATA = \{"exam":\{"id":"([^"]+)"/', $html, $found)) {
    $meta = vendor_meta($vendor)[$found[1]] ?? null;
    if (is_array($meta)) {
        $html = apply_meta($html, $meta);
    }
}

$etag = 'W/"' . md5($html) . '"';
header('Cache-Control: public, max-age=0, must-revalidate');
header("ETag: $etag");
if (str_contains($_SERVER['HTTP_IF_NONE_MATCH'] ?? '', md5($html))) {
    http_response_code(304);
    exit;
}
echo $html;
