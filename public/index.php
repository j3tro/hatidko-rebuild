<?php

use CodeIgniter\Boot;
use Config\Paths;

/*
 *---------------------------------------------------------------
 * CHECK PHP VERSION
 *---------------------------------------------------------------
 */

$minPhpVersion = '8.2'; // If you update this, don't forget to update `spark`.
if (version_compare(PHP_VERSION, $minPhpVersion, '<')) {
    $message = sprintf(
        'Your PHP version must be %s or higher to run CodeIgniter. Current version: %s',
        $minPhpVersion,
        PHP_VERSION,
    );

    header('HTTP/1.1 503 Service Unavailable.', true, 503);
    echo $message;

    exit(1);
}

/*
 *---------------------------------------------------------------
 * SET THE CURRENT DIRECTORY
 *---------------------------------------------------------------
 */

// Path to the front controller (this file)
define('FCPATH', __DIR__ . DIRECTORY_SEPARATOR);

// HatidKo: the app's JS/CSS/images under a version key (`v/<version>/<path>`,
// linked by App\Controllers\Home::versioned()) are sent from here, before the
// framework boots (a static file, not a 100+ ms framework request), with a
// one-year immutable cache: the version changes whenever any app file changes.
$hkPath = (string) parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
if (preg_match('#^/v/[\w-]+/((?:app|styles|assets)/[\w./-]+\.(js|css|webp|png|jpe?g|svg|json))$#', $hkPath, $hkMatch)) {
    $hkFile = realpath(FCPATH . $hkMatch[1]);
    if ($hkFile === false || ! is_file($hkFile) || ! str_starts_with($hkFile, realpath(FCPATH) . DIRECTORY_SEPARATOR)) {
        http_response_code(404);
        exit('Not found');
    }
    $hkTypes = ['js' => 'text/javascript; charset=UTF-8', 'css' => 'text/css; charset=UTF-8', 'json' => 'application/json', 'webp' => 'image/webp',
        'png' => 'image/png', 'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'svg' => 'image/svg+xml'];
    header('Content-Type: ' . $hkTypes[$hkMatch[2]]);
    header('Cache-Control: public, max-age=31536000, immutable');
    if (in_array($hkMatch[2], ['js', 'css', 'json', 'svg'], true) && extension_loaded('zlib')) {
        ob_start('ob_gzhandler'); // compresses only when the browser accepts gzip
    }
    readfile($hkFile);
    exit;
}
unset($hkPath, $hkMatch, $hkFile, $hkTypes);

// Ensure the current directory is pointing to the front controller's directory
if (getcwd() . DIRECTORY_SEPARATOR !== FCPATH) {
    chdir(FCPATH);
}

/*
 *---------------------------------------------------------------
 * BOOTSTRAP THE APPLICATION
 *---------------------------------------------------------------
 * This process sets up the path constants, loads and registers
 * our autoloader, along with Composer's, loads our constants
 * and fires up an environment-specific bootstrapping.
 */

// LOAD OUR PATHS CONFIG FILE
// This is the line that might need to be changed, depending on your folder structure.
require FCPATH . '../app/Config/Paths.php';
// ^^^ Change this line if you move your application folder

$paths = new Paths();

// LOAD THE FRAMEWORK BOOTSTRAP FILE
require $paths->systemDirectory . '/Boot.php';

exit(Boot::bootWeb($paths));
