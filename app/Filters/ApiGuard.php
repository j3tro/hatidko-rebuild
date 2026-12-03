<?php

namespace App\Filters;

use CodeIgniter\Filters\FilterInterface;
use CodeIgniter\HTTP\RequestInterface;
use CodeIgniter\HTTP\ResponseInterface;

/**
 * CSRF defence for the JSON API: state-changing requests must send the custom
 * `X-HatidKo: 1` header. Browsers cannot add custom headers to cross-site
 * requests without a CORS preflight (which this API never approves), so a
 * forged form or link from another site is rejected. API responses are never cached.
 */
class ApiGuard implements FilterInterface
{
    public function before(RequestInterface $request, $arguments = null)
    {
        $method = strtoupper($request->getMethod());
        if (! in_array($method, ['GET', 'HEAD', 'OPTIONS'], true) && $request->getHeaderLine('X-HatidKo') !== '1') {
            return service('response')->setStatusCode(403)->setJSON(['ok' => false, 'error' => 'Missing X-HatidKo request header.']);
        }

        return null;
    }

    public function after(RequestInterface $request, ResponseInterface $response, $arguments = null)
    {
        $response->setHeader('Cache-Control', 'no-store');
        $response->setHeader('X-Content-Type-Options', 'nosniff');

        return $response;
    }
}
