<?php
// Emails the site owner about a new account, a paid order or a contact message.
// Only the database calls this (sql/22-email-notifications.sql), with a shared secret.
// The secret is in notify-secret.php, which the deploy workflow writes from the GitHub
// secret NOTIFY_SECRET. It is never in the repository.

declare(strict_types=1);
ini_set('display_errors', '0');

const MAIL_TO = 'Support@examsturbo.com';
const MAIL_FROM = 'noreply@examsturbo.com';
const TIME_ZONE = 'Asia/Karachi';

function finish(int $status, string $message): never
{
    http_response_code($status);
    header('Content-Type: text/plain; charset=utf-8');
    header('Cache-Control: no-store');
    exit($message);
}

function text(mixed $value): string
{
    return is_scalar($value) ? trim((string) $value) : '';
}

// Values used in mail headers must stay on one line.
function one_line(mixed $value): string
{
    return trim((string) preg_replace('/[\r\n\t\0]+/', ' ', text($value)));
}

function escape(string $value): string
{
    return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function money(mixed $cents, string $currency): string
{
    return number_format(((int) $cents) / 100, 2) . " $currency";
}

function local_time(mixed $value): string
{
    try {
        return (new DateTimeImmutable(text($value) ?: 'now'))
            ->setTimezone(new DateTimeZone(TIME_ZONE))
            ->format('d M Y, h:i A') . ' (Pakistan time)';
    } catch (Exception) {
        return text($value);
    }
}

function rows(array $fields): string
{
    $html = '';
    foreach ($fields as $label => $value) {
        $html .= '<tr><td style="padding:6px 16px 6px 0;color:#5b6b7c;vertical-align:top">' . escape($label)
            . '</td><td style="padding:6px 0;font-weight:600">' . nl2br(escape($value !== '' ? $value : '-')) . '</td></tr>';
    }
    return "<table style=\"border-collapse:collapse\">$html</table>";
}

/** @return array{0: string, 1: string, 2: string} subject, HTML, reply address */
function build_mail(string $kind, array $data): array
{
    if ($kind === 'signup') {
        $email = one_line($data['email'] ?? '');
        return ["New account: $email", '<h2>New account created</h2>' . rows([
            'Name' => text($data['name'] ?? ''),
            'Email' => $email,
            'Created' => local_time($data['created_at'] ?? ''),
        ]), $email];
    }

    if ($kind === 'contact') {
        $email = one_line($data['email'] ?? '');
        $subject = one_line($data['subject'] ?? '') ?: 'No subject';
        return ["Contact form: $subject", '<h2>New contact message</h2>' . rows([
            'Name' => text($data['name'] ?? ''),
            'Email' => $email,
            'Subject' => $subject,
            'Sent' => local_time($data['created_at'] ?? ''),
            'Message' => text($data['message'] ?? ''),
        ]), $email];
    }

    if ($kind === 'order') {
        $currency = one_line($data['currency'] ?? '') ?: 'USD';
        $email = one_line($data['customer_email'] ?? '');
        $invoice = '#' . strtoupper(substr(one_line($data['order_id'] ?? ''), 0, 8));
        $types = ['pdf' => 'PDF Study Guide', 'engine' => 'Exam Simulator', 'bundle' => 'PDF + Exam Simulator'];
        $cell = 'style="padding:8px;border-bottom:1px solid #dde3ea;text-align:left"';
        $lines = '';
        foreach (is_array($data['items'] ?? null) ? $data['items'] : [] as $item) {
            $type = text($item['product_type'] ?? '');
            $lines .= "<tr><td $cell>" . escape(text($item['exam_name'] ?? '')) . "</td><td $cell>"
                . escape(text($item['exam_code'] ?? '')) . "</td><td $cell>" . escape($types[$type] ?? $type)
                . "</td><td $cell>" . escape(money($item['unit_price_cents'] ?? 0, $currency)) . '</td></tr>';
        }
        $totals = ['Subtotal' => money($data['subtotal_cents'] ?? 0, $currency)];
        if ((int) ($data['discount_cents'] ?? 0) > 0) {
            $coupon = text($data['coupon'] ?? '');
            $totals['Discount' . ($coupon !== '' ? " ($coupon)" : '')] = '-' . money($data['discount_cents'], $currency);
        }
        $totals['Total paid'] = money($data['total_cents'] ?? 0, $currency);

        return ["New order $invoice: " . $totals['Total paid'], "<h2>Invoice $invoice</h2>" . rows([
            'Customer name' => text($data['customer_name'] ?? ''),
            'Customer email' => $email,
            'Paid at' => local_time($data['paid_at'] ?? ''),
            'PayPal email' => text($data['payer_email'] ?? ''),
            'PayPal transaction ID' => text($data['paypal_capture_id'] ?? ''),
            'PayPal order ID' => text($data['paypal_order_id'] ?? ''),
        ]) . '<table style="border-collapse:collapse;width:100%;margin:20px 0">'
            . "<tr><th $cell>Exam</th><th $cell>Code</th><th $cell>Product</th><th $cell>Price</th></tr>$lines</table>"
            . rows($totals), $email];
    }

    finish(400, 'Unknown notification');
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    finish(405, 'Method not allowed');
}
$secret = is_file(__DIR__ . '/notify-secret.php') ? (string) require __DIR__ . '/notify-secret.php' : '';
if (strlen($secret) < 32 || !hash_equals($secret, (string) ($_SERVER['HTTP_X_NOTIFY_SECRET'] ?? ''))) {
    finish(403, 'Forbidden');
}
$request = json_decode((string) file_get_contents('php://input', false, null, 0, 200000), true);
if (!is_array($request) || !is_array($request['data'] ?? null)) {
    finish(400, 'Invalid request');
}

[$subject, $body, $replyTo] = build_mail(text($request['kind'] ?? ''), $request['data']);
$headers = [
    'MIME-Version' => '1.0',
    'Content-Type' => 'text/html; charset=utf-8',
    'Content-Transfer-Encoding' => 'base64',
    'From' => 'ExamsTurbo <' . MAIL_FROM . '>',
];
if (filter_var($replyTo, FILTER_VALIDATE_EMAIL)) {
    $headers['Reply-To'] = $replyTo;
}
$html = '<!doctype html><html><body style="font-family:Arial,sans-serif;color:#071a2f;max-width:680px">' . $body . '</body></html>';
$sent = mail(
    MAIL_TO,
    '=?UTF-8?B?' . base64_encode(short_subject($subject)) . '?=',
    chunk_split(base64_encode($html)),
    $headers,
    '-f' . MAIL_FROM,
);
$sent ? finish(200, 'Sent') : finish(500, 'The mail server did not accept the email');

// Keeps the encoded subject within one header line without cutting a character in half.
function short_subject(string $value): string
{
    if (strlen($value) <= 180) {
        return $value;
    }
    return (string) preg_replace('/[\x80-\xBF]*$|[\xC0-\xFF][\x80-\xBF]*$/', '', substr($value, 0, 180)) . '...';
}
