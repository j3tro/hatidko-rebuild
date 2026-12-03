<?php

namespace App\Controllers;

use CodeIgniter\HTTP\ResponseInterface;

/**
 * Serves the HatidKo single-page app shell (public/index.html) at "/" and the
 * simulator (public/simulator.html, demo mode only) at "/simulator". Both files
 * are also reachable directly as static files.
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
        return $this->response->setHeader('Content-Type', 'text/html; charset=UTF-8')->setBody((string) file_get_contents($file));
    }
}
