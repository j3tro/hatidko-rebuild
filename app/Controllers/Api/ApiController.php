<?php

namespace App\Controllers\Api;

use App\Controllers\BaseController;
use App\Libraries\Actor;
use App\Libraries\Auth;
use CodeIgniter\Database\BaseConnection;
use CodeIgniter\HTTP\RequestInterface;
use CodeIgniter\HTTP\ResponseInterface;
use Config\Database;
use Config\Hatidko;
use Psr\Log\LoggerInterface;

/**
 * Base for JSON API controllers. Resolves the actor (session or demo actor
 * token) once per request and offers role guards and JSON helpers.
 */
abstract class ApiController extends BaseController
{
    protected BaseConnection $db;
    protected Auth $auth;
    protected Hatidko $cfg;
    protected ?Actor $actor = null;

    public function initController(RequestInterface $request, ResponseInterface $response, LoggerInterface $logger): void
    {
        parent::initController($request, $response, $logger);
        $this->db    = Database::connect();
        $this->auth  = new Auth($this->db);
        $this->cfg   = config(Hatidko::class);
        $this->actor = $this->auth->current($request);

        // Reads never write the session: release its lock so parallel polls don't queue.
        if (strtoupper($request->getMethod()) === 'GET' && $request->getHeaderLine(Auth::DEMO_HEADER) === '') {
            session()->close();
        }
    }

    /** Request body as an array (JSON or form). */
    protected function input(): array
    {
        $json = $this->request->getBody() ? json_decode((string) $this->request->getBody(), true) : null;

        return is_array($json) ? $json : (array) $this->request->getPost();
    }

    protected function ok(array $data = []): ResponseInterface
    {
        return $this->response->setJSON(['ok' => true] + $data);
    }

    /** Respond with a service result: ['ok'=>bool, 'code'=>int, 'error'=>…, …]. */
    protected function result(array $res, array $extra = []): ResponseInterface
    {
        if ($res['ok'] ?? false) {
            unset($res['code']);

            return $this->response->setJSON($res + $extra);
        }

        return $this->error($res['error'] ?? 'Request failed.', (int) ($res['code'] ?? 409), $res['fields'] ?? [], array_diff_key($res, array_flip(['ok', 'error', 'code', 'fields'])));
    }

    protected function error(string $message, int $code = 400, array $fields = [], array $extra = []): ResponseInterface
    {
        return $this->response->setStatusCode($code)->setJSON(['ok' => false, 'error' => $message] + ($fields ? ['fields' => $fields] : []) + $extra);
    }

    /** Returns an error response unless the actor has `$role`. */
    protected function guard(string $role): ?ResponseInterface
    {
        if (! $this->actor) {
            return $this->error('Please sign in to continue.', 401);
        }
        if (! $this->actor->is($role)) {
            return $this->error('This action needs a ' . $role . ' account.', 403);
        }

        return null;
    }

    /** Returns an error response unless the signed-in actor's role grants `$permission`. */
    protected function permit(string $permission, string $message = 'Your account is not allowed to do this. Contact HatidKo support.'): ?ResponseInterface
    {
        return $this->actor && $this->actor->can($permission) ? null : $this->error($message, 403, [], ['reason' => 'permission']);
    }

    protected function demoOnly(): ?ResponseInterface
    {
        return $this->cfg->demoMode ? null : $this->error('Not found.', 404);
    }
}
