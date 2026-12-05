<?php

namespace App\Libraries;

use CodeIgniter\Database\BaseConnection;
use CodeIgniter\HTTP\IncomingRequest;
use Config\Database;
use Config\Hatidko;

/**
 * Authentication for the three roles.
 *
 * - Ordinary sign-in uses the CodeIgniter session cookie.
 * - Demo actor contexts (simulator panes, `?demo=` links) use a random token sent
 *   in the `X-Demo-Actor` header. Tokens are only issued and only accepted in
 *   demo mode, only for demo accounts, and are stored hashed. A request that
 *   carries the header never falls back to the cookie, so each pane keeps its own
 *   identity when another pane signs in or out.
 */
class Auth
{
    public const DEMO_HEADER = 'X-Demo-Actor';

    private BaseConnection $db;
    private Hatidko $cfg;

    public function __construct(?BaseConnection $db = null)
    {
        $this->db  = $db ?? Database::connect();
        $this->cfg = config(Hatidko::class);
    }

    public static function normalizeContact(string $v): string
    {
        $c = strtolower(preg_replace('/[\s-]/', '', trim($v)));
        if (preg_match('/^(\+?63)(9\d{9})$/', $c, $m)) {
            return '0' . $m[2];
        }

        return $c;
    }

    public static function isEmail(string $v): bool
    {
        return (bool) preg_match('/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/', trim($v));
    }

    public static function isMobile(string $v): bool
    {
        return (bool) preg_match('/^(\+?63|0)9\d{9}$/', preg_replace('/[\s-]/', '', trim($v)));
    }

    /** Resolve the actor for this request, or null for guests. */
    public function current(IncomingRequest $request): ?Actor
    {
        $token = $request->getHeaderLine(self::DEMO_HEADER);
        if ($token !== '') {
            // Demo tokens work in demo mode; admin simulator pane tokens work everywhere.
            return $this->fromDemoToken($token);
        }

        $session = session();
        $userId  = $session->get('hatidko_uid');
        if (! $userId) {
            return null;
        }

        return $this->loadActor((int) $userId, $session->get('hatidko_store'), 'session', 'sess:' . substr(hash('sha256', session_id()), 0, 24));
    }

    /** Check credentials. Returns [Actor|null, error]. */
    public function verify(string $contact, string $password, string $role, ?string $storeId = null): array
    {
        $c    = self::normalizeContact($contact);
        $user = $this->db->table('users')
            ->groupStart()->where('email', $c)->orWhere('mobile', $c)->groupEnd()
            ->where('role', $role)->where('status', 'active')
            ->get()->getRowArray();

        if (! $user || ! password_verify($password, $user['password_hash'])) {
            return [null, 'Invalid email or password.'];
        }

        $store = null;
        if ($role === 'vendor') {
            // A new vendor may have no store yet: they create one after signing in.
            $store = $this->resolveStore((int) $user['id'], $storeId ?: null);
            if ($storeId && ! $store) {
                return [null, 'This account does not manage that store.'];
            }
        }

        return [$this->loadActor((int) $user['id'], $store, 'session'), ''];
    }

    public function startSession(Actor $actor): void
    {
        $this->db->table('users')->where('id', $actor->userId)->update(['last_login_at' => date('Y-m-d H:i:s')]);
        $session = session();
        $session->regenerate(true);
        $session->set(['hatidko_uid' => $actor->userId, 'hatidko_store' => $actor->storeId]);
    }

    /**
     * Switch the signed-in vendor to another of their stores (session or demo token).
     * Returns the updated actor, or null if the store is not theirs.
     */
    public function useStore(Actor $a, string $storeId, string $demoToken = ''): ?Actor
    {
        if (! $a->is('vendor') || ! $this->resolveStore($a->userId, $storeId)) {
            return null;
        }
        if ($a->via === 'demo' && $demoToken !== '') {
            $this->db->table('demo_actor_tokens')->where('token_hash', hash('sha256', $demoToken))->update(['store_id' => $storeId]);
        } else {
            session()->set('hatidko_store', $storeId);
        }

        return $this->loadActor($a->userId, $storeId, $a->via, $a->key);
    }

    public function endSession(): void
    {
        session()->remove(['hatidko_uid', 'hatidko_store']);
        session()->regenerate(true);
    }

    /** Issue a demo actor token (demo mode + demo accounts only). Returns [token, Actor]. */
    public function issueDemoToken(int $userId, ?string $storeId = null): ?array
    {
        if (! $this->cfg->demoMode) {
            return null;
        }
        $user = $this->db->table('users')->where('id', $userId)->where('is_demo', 1)->get()->getRowArray();
        if (! $user) {
            return null;
        }
        $store = null;
        if ($user['role'] === 'vendor') {
            $store = $this->resolveStore($userId, $storeId ?: null);
            if ($storeId && ! $store) {
                return null;
            }
        }
        $token = bin2hex(random_bytes(24));
        $now   = now_ms();
        $this->db->table('demo_actor_tokens')->insert([
            'token_hash' => hash('sha256', $token), 'user_id' => $userId, 'role' => $user['role'],
            'store_id' => $store, 'created_ms' => $now, 'last_used_ms' => $now,
        ]);
        // Housekeeping: forget demo tokens unused for a day.
        $this->db->table('demo_actor_tokens')->where('last_used_ms <', $now - 86400000)->delete();

        return [$token, $this->loadActor($userId, $store, 'demo', 'demo:' . substr(hash('sha256', $token), 0, 24))];
    }

    /**
     * Admin simulator: sign a pane in as any active customer, vendor or driver
     * (no password). Works in production. Returns [token, Actor] or null.
     */
    public function issuePaneToken(Actor $admin, int $userId, ?string $storeId = null): ?array
    {
        if (! $admin->can('simulator.use')) {
            return null;
        }
        $user = $this->db->table('users')->where('id', $userId)->where('status', 'active')->whereIn('role', ['customer', 'vendor', 'driver'])->get()->getRowArray();
        if (! $user) {
            return null;
        }
        $store = null;
        if ($user['role'] === 'vendor') {
            $store = $this->resolveStore($userId, $storeId ?: null);
            if ($storeId && ! $store) {
                return null;
            }
        }
        $token = bin2hex(random_bytes(24));
        $now   = now_ms();
        $this->db->table('demo_actor_tokens')->insert([
            'token_hash' => hash('sha256', $token), 'user_id' => $userId, 'role' => $user['role'],
            'store_id' => $store, 'issued_by' => $admin->userId, 'created_ms' => $now, 'last_used_ms' => $now,
        ]);
        $this->db->table('demo_actor_tokens')->where('last_used_ms <', $now - 86400000)->delete();

        return [$token, $this->loadActor($userId, $store, 'demo', 'demo:' . substr(hash('sha256', $token), 0, 24))];
    }

    public function revokeDemoToken(string $token): void
    {
        $this->db->table('demo_actor_tokens')->where('token_hash', hash('sha256', $token))->delete();
    }

    public function demoUserByLookup(string $role, ?string $driverId = null): ?int
    {
        if ($role === 'driver') {
            $q = $this->db->table('drivers d')->select('u.id')->join('users u', 'u.id = d.user_id')->where('u.is_demo', 1);
            $row = $driverId ? $q->where('d.id', $driverId)->get()->getRowArray() : $q->orderBy('d.id')->get(1)->getRowArray();
        } else {
            $row = $this->db->table('users')->select('id')->where('role', $role)->where('is_demo', 1)->orderBy('id')->get(1)->getRowArray();
        }

        return $row ? (int) $row['id'] : null;
    }

    private function fromDemoToken(string $token): ?Actor
    {
        if (strlen($token) !== 48 || ! ctype_xdigit($token)) {
            return null; // e.g. "signed-out" from a simulator pane: a guest, never the browser's cookie session
        }
        $hash = hash('sha256', $token);
        $row  = $this->db->table('demo_actor_tokens')->where('token_hash', $hash)->get()->getRowArray();
        if (! $row) {
            return null;
        }
        $issuer = isset($row['issued_by']) ? (int) $row['issued_by'] : 0;
        if (! $this->cfg->demoMode && ! $issuer) {
            return null;
        }
        $now = now_ms();
        if ($now - (int) $row['last_used_ms'] > 60000) {
            // About once a minute: a pane opened by an admin stops working when
            // that admin loses the simulator permission or is suspended.
            if ($issuer && ! ($this->loadActor($issuer, null, 'session')?->can('simulator.use'))) {
                $this->db->table('demo_actor_tokens')->where('token_hash', $hash)->delete();

                return null;
            }
            $this->db->table('demo_actor_tokens')->where('token_hash', $hash)->update(['last_used_ms' => $now]);
        }

        return $this->loadActor((int) $row['user_id'], $row['store_id'], 'demo', 'demo:' . substr($hash, 0, 24));
    }

    /** A vendor's store: the requested one if assigned, else their first assigned store. */
    public function resolveStore(int $userId, ?string $storeId): ?string
    {
        $q = $this->db->table('vendor_stores')->select('store_id')->where('user_id', $userId);
        if ($storeId) {
            $row = (clone $q)->where('store_id', $storeId)->get()->getRowArray();

            return $row['store_id'] ?? null;
        }
        $row = $q->orderBy('store_id')->get(1)->getRowArray();

        return $row['store_id'] ?? null;
    }

    public function loadActor(int $userId, ?string $storeId, string $via, ?string $key = null): ?Actor
    {
        $u = $this->db->table('users u')
            ->select('u.*, d.id AS driver_id, d.vehicle, d.model, d.color, d.plate, d.lgu, d.since_label')
            // Only driver accounts carry a driver profile (a former driver keeps the row for history).
            ->join('drivers d', "d.user_id = u.id AND u.role = 'driver'", 'left')
            ->where('u.id', $userId)->where('u.status', 'active')
            ->get()->getRowArray();
        if (! $u) {
            return null;
        }
        if ($u['role'] === 'vendor') {
            // The chosen store if still assigned, else the first one; null until the vendor creates a store.
            $storeId = ($storeId ? $this->resolveStore($userId, $storeId) : null) ?? $this->resolveStore($userId, null);
        } else {
            $storeId = null;
        }

        $roleDef = Permissions::roleFor($this->db, $u['role'], $u['role_key'] ?? null);

        return new Actor(
            roleKey: $roleDef['key'], roleLabel: $roleDef['label'], permissions: $roleDef['permissions'],
            role: $u['role'], userId: (int) $u['id'], driverId: $u['driver_id'], storeId: $storeId,
            firstName: $u['first_name'], lastName: $u['last_name'], contact: $u['email'] ?: (string) $u['mobile'],
            via: $via, key: $key,
            profile: $u['driver_id'] ? ['vehicle' => $u['vehicle'], 'model' => $u['model'], 'color' => $u['color'], 'plate' => $u['plate'], 'lgu' => $u['lgu'], 'since' => $u['since_label']] : [],
        );
    }
}
