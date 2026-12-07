<?php
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Pragma: no-cache');

function respond(int $statusCode, array $body): void
{
    http_response_code($statusCode);
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function isListArray(array $value): bool
{
    $expectedIndex = 0;
    foreach (array_keys($value) as $key) {
        if ($key !== $expectedIndex) {
            return false;
        }
        ++$expectedIndex;
    }

    return true;
}

function validateSettings($settings, bool $requireDeviceIp = false): ?string
{
    $targets = [
        'flow-pv-1', 'flow-ev-single', 'flow-ev-three', 'flow-pv-2',
        'flow-inverter', 'flow-grid', 'flow-battery', 'flow-home',
        'solar-voltage-1', 'solar-current-1', 'solar-voltage-2', 'solar-current-2',
        'battery-voltage', 'battery-current', 'battery-charge', 'battery-temperature',
        'external-grid-voltage', 'external-grid-current', 'external-grid-month',
        'external-grid-autonomy', 'home-grid-voltage', 'home-grid-current',
        'home-grid-load',
    ];

    if (!is_array($settings)
        || !isset($settings['cloudDeviceId'], $settings['refreshSeconds'], $settings['mappings'])
        || !is_string($settings['cloudDeviceId'])
        || strlen($settings['cloudDeviceId']) > 64
        || ($settings['cloudDeviceId'] !== ''
            && !preg_match('/\A[a-zA-Z0-9_-]{1,64}\z/', $settings['cloudDeviceId']))
        || !is_int($settings['refreshSeconds'])
        || $settings['refreshSeconds'] < 5
        || $settings['refreshSeconds'] > 3600
        || !is_array($settings['mappings'])
        || !isListArray($settings['mappings'])
        || count($settings['mappings']) > 50
    ) {
        return 'Invalid panel settings.';
    }

    $deviceIdentities = [];
    $assignedTargets = [];
    foreach ($settings['mappings'] as $mapping) {
        if (!is_array($mapping)
            || !isset($mapping['deviceName'], $mapping['metrics'])
            || !is_string($mapping['deviceName'])
            || trim($mapping['deviceName']) === ''
            || strlen($mapping['deviceName']) > 128
            || preg_match('/[\x00-\x1f]/', $mapping['deviceName'])
            || ($requireDeviceIp && !isset($mapping['deviceIp']))
            || (array_key_exists('deviceIp', $mapping)
                && (!is_string($mapping['deviceIp'])
                    || strlen($mapping['deviceIp']) > 45
                    || $mapping['deviceIp'] === ''
                    || filter_var($mapping['deviceIp'], FILTER_VALIDATE_IP) === false))
            || !is_array($mapping['metrics'])
            || !isListArray($mapping['metrics'])
            || count($mapping['metrics']) > 100
        ) {
            return 'Invalid device mapping.';
        }

        $deviceIp = $mapping['deviceIp'] ?? '';
        $deviceIdentity = json_encode([$mapping['deviceName'], $deviceIp], JSON_UNESCAPED_UNICODE);
        if ($deviceIdentity === false
            || ($deviceIp !== '' && isset($deviceIdentities[$deviceIdentity]))
        ) {
            return 'Duplicate device and IP mapping.';
        }
        $deviceIdentities[$deviceIdentity] = true;

        foreach ($mapping['metrics'] as $metric) {
            if (!is_array($metric)
                || !isset($metric['label'], $metric['path'], $metric['unit'], $metric['target'])
                || !is_string($metric['label'])
                || trim($metric['label']) === ''
                || strlen($metric['label']) > 100
                || !is_string($metric['path'])
                || strlen($metric['path']) > 256
                || !preg_match('/\A[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*\z/', $metric['path'])
                || !is_string($metric['unit'])
                || strlen($metric['unit']) > 20
                || !is_string($metric['target'])
                || !in_array($metric['target'], $targets, true)
            ) {
                return 'Invalid metric mapping.';
            }

            if (isset($assignedTargets[$metric['target']])) {
                return 'A layout slot can only be assigned to one metric.';
            }
            $assignedTargets[$metric['target']] = true;
        }
    }

    return null;
}

function requestUsesSameOrigin(): bool
{
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    $host = $_SERVER['HTTP_HOST'] ?? '';
    if (!is_string($origin) || !is_string($host) || $origin === '' || $host === '') {
        return false;
    }

    $isHttps = isset($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== '' && $_SERVER['HTTPS'] !== 'off';
    $scheme = $isHttps ? 'https' : 'http';
    $requestUrl = parse_url($scheme . '://' . $host);
    $originUrl = parse_url($origin);
    if (!is_array($requestUrl) || !is_array($originUrl)) {
        return false;
    }

    $requestPort = $requestUrl['port'] ?? ($isHttps ? 443 : 80);
    $originSecure = ($originUrl['scheme'] ?? '') === 'https';
    $originPort = $originUrl['port'] ?? ($originSecure ? 443 : 80);

    return ($originUrl['scheme'] ?? '') === $scheme
        && isset($requestUrl['host'], $originUrl['host'])
        && strcasecmp($requestUrl['host'], $originUrl['host']) === 0
        && $requestPort === $originPort;
}

$authenticatedUser = $_SERVER['REMOTE_USER'] ?? null;
$basicAuthUser = $_SERVER['PHP_AUTH_USER'] ?? null;
if (!is_string($authenticatedUser)
    || $authenticatedUser === ''
    || !is_string($basicAuthUser)
    || !hash_equals($authenticatedUser, $basicAuthUser)
) {
    header('WWW-Authenticate: Basic realm="TuyaStatusPoller", charset="UTF-8"');
    respond(401, ['error' => 'Apache Basic authentication is required.']);
}

$method = $_SERVER['REQUEST_METHOD'] ?? '';
if ($method !== 'GET' && $method !== 'PUT') {
    header('Allow: GET, PUT');
    respond(405, ['error' => 'Method not allowed. Use GET or PUT.']);
}

$settingsPath = __DIR__ . '/panel_settings.json';
$defaultSettings = [
    'cloudDeviceId' => '',
    'refreshSeconds' => 30,
    'mappings' => [],
];

if ($method === 'GET') {
    if (!is_file($settingsPath)) {
        respond(200, ['configured' => false, 'settings' => $defaultSettings]);
    }

    $contents = file_get_contents($settingsPath);
    if ($contents === false) {
        error_log('Could not read panel settings file.');
        respond(500, ['error' => 'Could not read panel settings.']);
    }

    $settings = json_decode($contents, true);
    if (json_last_error() !== JSON_ERROR_NONE || validateSettings($settings) !== null) {
        error_log('Panel settings file contains invalid JSON or values.');
        respond(500, ['error' => 'Stored panel settings are invalid.']);
    }

    respond(200, ['configured' => true, 'settings' => $settings]);
}

if (!requestUsesSameOrigin()) {
    respond(403, ['error' => 'Settings can only be changed from this website.']);
}

$requestBody = file_get_contents('php://input');
if ($requestBody === false || strlen($requestBody) > 1048576) {
    respond(413, ['error' => 'Settings request is too large.']);
}

$decodedObject = json_decode($requestBody);
if (json_last_error() !== JSON_ERROR_NONE || !is_object($decodedObject)) {
    respond(400, ['error' => 'Expected a JSON settings object.']);
}

$settings = json_decode($requestBody, true);
$validationError = validateSettings($settings, true);
if ($validationError !== null) {
    respond(400, ['error' => $validationError]);
}

$encodedSettings = json_encode(
    $settings,
    JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT
);
if ($encodedSettings === false) {
    error_log('Could not encode panel settings: ' . json_last_error_msg());
    respond(500, ['error' => 'Could not encode panel settings.']);
}

$temporaryPath = tempnam(__DIR__, '.panel-settings-');
if ($temporaryPath === false) {
    error_log('Could not create temporary panel settings file.');
    respond(500, ['error' => 'Could not save panel settings.']);
}

$bytesWritten = file_put_contents($temporaryPath, $encodedSettings . PHP_EOL, LOCK_EX);
if ($bytesWritten === false || !chmod($temporaryPath, 0600)) {
    unlink($temporaryPath);
    error_log('Could not write or protect temporary panel settings file.');
    respond(500, ['error' => 'Could not save panel settings.']);
}

if (!rename($temporaryPath, $settingsPath)) {
    unlink($temporaryPath);
    error_log('Could not replace panel settings file.');
    respond(500, ['error' => 'Could not save panel settings.']);
}

respond(200, ['status' => 'saved']);
