<?php

namespace App\Controllers;

use CodeIgniter\HTTP\ResponseInterface;

/**
 * Serves the HatidKo single-page app shell (public/index.html) at "/" and the
 * simulator (public/simulator.html, demo mode only) at "/simulator". Both files
 * are also reachable directly as static files (without caching).
 *
 * Caching: the shell is never cached, but its stylesheets and entry module are
 * linked under `v/<version>/`, so every module imported from there is too.
 * public/index.php serves those before the framework boots, with a one-year
 * immutable cache. The version is one
 * hash of all of public/app and public/styles (file names + mtimes): any edit
 * gives a new version, so a reload never mixes old and new files.
 */
class Home extends BaseController
{
    public function index(): ResponseInterface
    {
        return $this->shell(FCPATH . 'index.html');
    }

    public function simulator(): ResponseInterface
    {
        if (! config('Hatidko')->demoMode) {
            return $this->response->setStatusCode(404)->setBody('Not found');
        }

        return $this->shell(FCPATH . 'simulator.html');
    }

    private function shell(string $file): ResponseInterface
    {
        return $this->response->setHeader('Content-Type', 'text/html; charset=UTF-8')->removeHeader('Cache-Control')
            ->setHeader('Cache-Control', 'no-cache')
            ->setBody(self::versioned((string) file_get_contents($file)));
    }

    /** One version for the whole app: changes whenever any JS/CSS file changes. */
    public static function version(): string
    {
        $sig = '';
        foreach (['app', 'styles'] as $top) {
            $dir = FCPATH . $top;
            foreach (new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($dir, \FilesystemIterator::SKIP_DOTS)) as $f) {
                $sig .= $f->getPathname() . ':' . $f->getMTime() . ':' . $f->getSize() . "\n";
            }
        }

        return substr(md5($sig), 0, 10);
    }

    /** Point the shell's stylesheets and module scripts at `v/<version>/`. */
    public static function versioned(string $html): string
    {
        $v = 'v/' . self::version() . '/';

        return preg_replace(['#(<link rel="stylesheet" href=")(styles/)#', '#(<script type="module" src=")(app/)#'], '$1' . $v . '$2', $html);
    }
}
