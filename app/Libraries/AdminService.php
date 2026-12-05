<?php

namespace App\Libraries;

use CodeIgniter\Database\BaseConnection;

/**
 * Admin console: accounts (customers, drivers, vendors, admins), roles and
 * permissions, the top-up review queue, and an audit trail of admin actions.
 *
 * Safety rules enforced here (not only in the UI):
 * - Only admins with `roles.manage` may create admins, give admin roles, or edit admins.
 * - Admins cannot change their own type, role or status.
 * - The last active super admin cannot be suspended, demoted or re-typed.
 * - A driver with an active job cannot be changed to another type.
 */
class AdminService
{
    public const STATUSES = ['active', 'suspended'];
    public const VEHICLES = ['ebike', 'motorcycle', 'tricycle', 'car'];

    public function __construct(private BaseConnection $db)
    {
    }

    /* =================================================================
     * Overview
     * ================================================================= */

    public function overview(): array
    {
        $counts = [];
        foreach ($this->db->table('users')->select('role, status, COUNT(*) AS n')->groupBy(['role', 'status'])->get()->getResultArray() as $r) {
            $counts[$r['role']][$r['status']] = (int) $r['n'];
        }
        $pendingWallet = $this->db->table('wallet_transactions')->select('COUNT(*) AS n, COALESCE(SUM(amount),0) AS s')
            ->where(['type' => 'topup', 'status' => Wallet::STATUS_PENDING])->where('approve_after_ms', null)->get()->getRowArray();
        $pendingCredit = $this->db->table('driver_credit_transactions')->select('COUNT(*) AS n, COALESCE(SUM(amount),0) AS s')
            ->where(['type' => 'topup', 'status' => DriverCredit::STATUS_PENDING])->get()->getRowArray();
        $dayStart = (int) (strtotime('today') * 1000);
        $charges  = $this->db->table('driver_credit_transactions')->select('COUNT(*) AS n, COALESCE(SUM(amount),0) AS s')
            ->where(['type' => 'charge', 'status' => DriverCredit::STATUS_APPROVED])->where('created_ms >=', $dayStart)->get()->getRowArray();

        $min = (float) Settings::get($this->db, 'driver_min_credit');
        $low = array_values(array_filter($this->driverRows(), static fn ($d) => $d['status'] === 'active' && $d['credit'] < $min));

        return [
            'counts'   => $counts,
            'pending'  => [
                'wallet' => ['count' => (int) $pendingWallet['n'], 'amount' => Pricing::num((float) $pendingWallet['s'])],
                'credit' => ['count' => (int) $pendingCredit['n'], 'amount' => Pricing::num((float) $pendingCredit['s'])],
            ],
            'today'    => ['charges' => (int) $charges['n'], 'chargeTotal' => Pricing::num(-(float) $charges['s'])],
            'lowCredit' => array_slice($low, 0, 8),
            'lowCreditCount' => count($low),
            'settings' => Settings::all($this->db),
            'audit'    => $this->audit(null, 12),
        ];
    }

    /** Periods the dashboard charts can show. */
    public const PERIODS = ['7d' => 7, '30d' => 30, 'all' => null];

    /**
     * Dashboard leaderboards for a period: services by bookings, stores by
     * orders, drivers by completed jobs, customers by bookings. Cancelled and
     * "no rider found" bookings never count. Top 8 of each.
     */
    public function insights(string $period = '30d'): array
    {
        $days  = array_key_exists($period, self::PERIODS) ? self::PERIODS[$period] : 30;
        $since = $days ? (int) ((strtotime('today') - ($days - 1) * 86400) * 1000) : 0;
        $not   = "b.status NOT IN ('cancelled', 'no_rider_found')";
        $q     = fn (string $sql) => $this->db->query($sql, [$since])->getResultArray();
        $num   = static fn ($v) => Pricing::num((float) $v);
        $names = ['ride' => 'Ride', 'padala' => 'Padala', 'pabili' => 'Pabili', 'order' => 'Marketplace'];

        $services = [];
        foreach ($q("SELECT b.service, COUNT(*) AS n, SUM(b.status = 'completed') AS done, COALESCE(SUM(CASE WHEN b.status = 'completed' THEN b.total END), 0) AS gmv
            FROM bookings b WHERE {$not} AND b.created_ms >= ? GROUP BY b.service") as $r) {
            $services[$r['service']] = ['key' => $r['service'], 'label' => $names[$r['service']] ?? $r['service'], 'value' => (int) $r['n'], 'completed' => (int) $r['done'], 'amount' => $num($r['gmv'])];
        }
        foreach ($names as $k => $label) { // every service shows, even with no bookings yet
            $services[$k] ??= ['key' => $k, 'label' => $label, 'value' => 0, 'completed' => 0, 'amount' => 0];
        }
        usort($services, static fn ($a, $b) => $b['value'] <=> $a['value'] ?: strcmp($a['label'], $b['label']));

        $stores = array_map(static fn ($r) => ['key' => $r['id'], 'label' => $r['name'], 'value' => (int) $r['n'], 'completed' => (int) $r['done'], 'amount' => $num($r['sales'])],
            $q("SELECT s.id, s.name, COUNT(*) AS n, SUM(b.status = 'completed') AS done,
                COALESCE(SUM(CASE WHEN b.status = 'completed' THEN CAST(JSON_UNQUOTE(JSON_EXTRACT(b.details, '$.subtotal')) AS DECIMAL(10,2)) END), 0) AS sales
                FROM bookings b JOIN stores s ON s.id = b.store_id WHERE b.service = 'order' AND {$not} AND b.created_ms >= ?
                GROUP BY s.id, s.name ORDER BY n DESC, sales DESC, s.name LIMIT 8"));

        $drivers = array_map(static fn ($r) => ['key' => $r['id'], 'label' => trim($r['first_name'] . ' ' . $r['last_name']), 'sub' => $r['id'], 'userId' => (int) $r['user_id'],
            'value' => (int) $r['n'], 'amount' => $num($r['earned']), 'rating' => $r['rating'] !== null ? round((float) $r['rating'], 1) : null],
            $q("SELECT d.id, d.user_id, d.rating, u.first_name, u.last_name, COUNT(*) AS n, COALESCE(SUM(b.earning), 0) AS earned
                FROM bookings b JOIN drivers d ON d.id = b.driver_id JOIN users u ON u.id = d.user_id
                WHERE b.status = 'completed' AND COALESCE(b.completed_ms, b.created_ms) >= ?
                GROUP BY d.id, d.user_id, d.rating, u.first_name, u.last_name ORDER BY n DESC, earned DESC LIMIT 8"));

        $customers = array_map(static fn ($r) => ['key' => (string) $r['id'], 'label' => trim($r['first_name'] . ' ' . $r['last_name']), 'userId' => (int) $r['id'],
            'value' => (int) $r['n'], 'completed' => (int) $r['done'], 'amount' => $num($r['spent'])],
            $q("SELECT u.id, u.first_name, u.last_name, COUNT(*) AS n, SUM(b.status = 'completed') AS done,
                COALESCE(SUM(CASE WHEN b.status = 'completed' THEN b.total END), 0) AS spent
                FROM bookings b JOIN users u ON u.id = b.customer_id WHERE {$not} AND b.created_ms >= ?
                GROUP BY u.id, u.first_name, u.last_name ORDER BY n DESC, spent DESC LIMIT 8"));

        return ['period' => array_key_exists($period, self::PERIODS) ? $period : '30d', 'since' => $since ?: null,
            'services' => array_values($services), 'stores' => $stores, 'drivers' => $drivers, 'customers' => $customers];
    }

    /** Counts for the admin app badge (sync). */
    public function pendingCounts(): array
    {
        return [
            'wallet' => $this->db->table('wallet_transactions')->where(['type' => 'topup', 'status' => Wallet::STATUS_PENDING])->where('approve_after_ms', null)->countAllResults(),
            'credit' => $this->db->table('driver_credit_transactions')->where(['type' => 'topup', 'status' => DriverCredit::STATUS_PENDING])->countAllResults(),
        ];
    }

    /* =================================================================
     * Accounts
     * ================================================================= */

    public function listAccounts(array $q): array
    {
        $type   = in_array($q['type'] ?? '', Permissions::TYPES, true) ? $q['type'] : 'customer';
        $status = in_array($q['status'] ?? '', self::STATUSES, true) ? $q['status'] : '';
        $role   = (string) ($q['role'] ?? '');
        $search = trim((string) ($q['q'] ?? ''));
        $page   = max(1, (int) ($q['page'] ?? 1));
        $per    = 20;

        $b = $this->db->table('users u')
            ->select('u.id, u.role, u.role_key, u.first_name, u.last_name, u.email, u.mobile, u.status, u.status_note, u.is_demo, u.is_test, u.created_at, u.last_login_at, d.id AS driver_id, d.vehicle, d.plate, d.is_online')
            ->join('drivers d', "d.user_id = u.id AND u.role = 'driver'", 'left')
            ->where('u.role', $type);
        if ($status) {
            $b->where('u.status', $status);
        }
        if (! empty($q['test'])) {
            $b->where('u.is_test', 1);
        }
        if ($role !== '') {
            $b->groupStart()->where('u.role_key', $role);
            if ($role === $type) {
                $b->orWhere('u.role_key', null);
            }
            $b->groupEnd();
        }
        if ($search !== '') {
            $like = $this->db->escapeLikeString($search);
            $b->groupStart()
                ->like('u.first_name', $like)->orLike('u.last_name', $like)->orLike('u.email', $like)->orLike('u.mobile', $like)
                ->orLike("CONCAT(u.first_name, ' ', u.last_name)", $like)->orLike('d.id', $like)->orLike('d.plate', $like);
            if (ctype_digit($search)) {
                $b->orWhere('u.id', (int) $search);
            }
            $b->groupEnd();
        }
        $total = (clone $b)->countAllResults();
        $rows  = $b->orderBy('u.status', 'ASC')->orderBy('u.id', 'DESC')->get($per, ($page - 1) * $per)->getResultArray();

        $ids     = array_map('intval', array_column($rows, 'id'));
        $wallets = $type === 'customer' && $ids ? array_column($this->db->table('wallet_transactions')->select('user_id, SUM(amount) AS b')
            ->whereIn('user_id', $ids)->where('status', Wallet::STATUS_APPROVED)->groupBy('user_id')->get()->getResultArray(), 'b', 'user_id') : [];
        $drvIds  = array_filter(array_column($rows, 'driver_id'));
        $credits = $drvIds ? array_column($this->db->table('driver_credit_transactions')->select('driver_id, SUM(amount) AS b')
            ->whereIn('driver_id', $drvIds)->where('status', DriverCredit::STATUS_APPROVED)->groupBy('driver_id')->get()->getResultArray(), 'b', 'driver_id') : [];
        $stores  = $type === 'vendor' && $ids ? array_column($this->db->table('vendor_stores')->select('user_id, COUNT(*) AS n')
            ->whereIn('user_id', $ids)->groupBy('user_id')->get()->getResultArray(), 'n', 'user_id') : [];

        $list = array_map(function ($r) use ($wallets, $credits, $stores) {
            $role = Permissions::roleFor($this->db, $r['role'], $r['role_key']);
            $out  = $this->summary($r, $role);
            if ($r['role'] === 'customer') {
                $out['wallet'] = Pricing::num(round((float) ($wallets[$r['id']] ?? 0), 2));
            }
            if ($r['driver_id']) {
                $out['driver'] = ['id' => $r['driver_id'], 'vehicle' => $r['vehicle'], 'plate' => $r['plate'], 'online' => (bool) $r['is_online']];
                $out['credit'] = Pricing::num(round((float) ($credits[$r['driver_id']] ?? 0), 2));
            }
            if ($r['role'] === 'vendor') {
                $out['storeCount'] = (int) ($stores[$r['id']] ?? 0);
            }

            return $out;
        }, $rows);

        return ['type' => $type, 'list' => $list, 'total' => $total, 'page' => $page, 'pages' => max(1, (int) ceil($total / $per)), 'perPage' => $per];
    }

    public function account(int $id): ?array
    {
        $u = $this->db->table('users')->where('id', $id)->get()->getRowArray();
        if (! $u) {
            return null;
        }
        $role = Permissions::roleFor($this->db, $u['role'], $u['role_key']);
        $out  = $this->summary($u, $role) + ['permissions' => $role['permissions']];

        if ($u['role'] === 'driver') {
            $d = $this->db->table('drivers')->where('user_id', $id)->get()->getRowArray();
            if ($d) {
                $out['driver'] = [
                    'id' => $d['id'], 'vehicle' => $d['vehicle'], 'model' => $d['model'], 'color' => $d['color'], 'plate' => $d['plate'],
                    'lgu' => $d['lgu'], 'online' => (bool) $d['is_online'], 'lastSeen' => $d['last_seen_ms'] !== null ? (int) $d['last_seen_ms'] : null,
                ];
                $out['credit'] = (new DriverCredit($this->db))->state($d['id'], 50);
                $out['stats']  = $this->bookingStats('driver_id', $d['id']);
                $out['activeJob'] = (new BookingService($this->db))->activeJobId($d['id']);
            }
        }
        if ($u['role'] === 'customer') {
            $w             = (new Wallet($this->db))->state($id);
            $out['wallet'] = $w;
            $out['stats']  = $this->bookingStats('customer_id', $id);
        }
        if ($u['role'] === 'vendor') {
            $out['stores'] = array_map(static fn ($s) => ['id' => $s['id'], 'name' => $s['name'], 'type' => $s['type'], 'area' => $s['area'], 'open' => (bool) $s['is_open']],
                $this->db->table('vendor_stores vs')->select('s.id, s.name, s.type, s.area, s.is_open')->join('stores s', 's.id = vs.store_id')
                    ->where('vs.user_id', $id)->orderBy('s.id')->get()->getResultArray());
        }
        $out['audit'] = $this->audit(['user', (string) $id], 20);

        return $out;
    }

    /** Create an account of any type. */
    public function create(Actor $admin, array $in): array
    {
        $type = (string) ($in['type'] ?? '');
        if (! in_array($type, Permissions::TYPES, true)) {
            return $this->fail(422, 'Choose an account type.', ['type' => 'Choose an account type.']);
        }
        $roleKey = $this->pickRole($type, $in['roleKey'] ?? null);
        if ($deny = $this->escalation($admin, $type, $roleKey)) {
            return $deny;
        }
        [$fields, $e] = $this->profileFields($in, null);
        $pw = (string) ($in['password'] ?? '');
        if (strlen($pw) < 8) {
            $e['password'] = 'Password must contain at least 8 characters.';
        }
        [$driver, $de] = $type === 'driver' ? $this->driverFields($in['driver'] ?? []) : [null, []];
        [$stores, $se] = $type === 'vendor' ? $this->storeList($in['stores'] ?? []) : [[], []];
        $e += $de + $se;
        if ($e) {
            return $this->fail(422, 'Please check the highlighted fields.', $e);
        }

        $now = date('Y-m-d H:i:s');
        $this->db->transStart();
        $this->db->table('users')->insert($fields + [
            'role' => $type, 'role_key' => $roleKey, 'password_hash' => password_hash($pw, PASSWORD_DEFAULT), 'is_demo' => 0,
            'is_test' => $type !== 'admin' && ! empty($in['isTest']) ? 1 : 0,
            'status' => 'active', 'created_at' => $now, 'updated_at' => $now,
        ]);
        $id = (int) $this->db->insertID();
        if ($driver) {
            $this->db->table('drivers')->insert($driver + ['id' => $this->nextDriverId(), 'user_id' => $id, 'since_label' => date('F Y'), 'created_at' => $now, 'updated_at' => $now]);
        }
        if ($stores) {
            $this->db->table('vendor_stores')->insertBatch(array_map(static fn ($s) => ['user_id' => $id, 'store_id' => $s], $stores));
        }
        $this->log($admin, 'account.create', 'user', (string) $id, sprintf('Created %s account %s %s (%s)', $type, $fields['first_name'], $fields['last_name'], $fields['email'] ?? $fields['mobile']));
        $this->db->transComplete();
        Permissions::flush();

        return ['ok' => true, 'account' => $this->account($id)];
    }

    /** Update profile, status, account type, role, driver profile or vendor stores. */
    public function update(Actor $admin, int $id, array $in): array
    {
        $u = $this->db->table('users')->where('id', $id)->get()->getRowArray();
        if (! $u) {
            return $this->fail(404, 'Account not found.');
        }
        $self    = $id === $admin->userId;
        $type    = array_key_exists('type', $in) ? (string) $in['type'] : $u['role'];
        $status  = array_key_exists('status', $in) ? (string) $in['status'] : $u['status'];
        $roleKey = array_key_exists('roleKey', $in) || $type !== $u['role'] ? $this->pickRole($type, $in['roleKey'] ?? null) : $u['role_key'];
        if (! in_array($type, Permissions::TYPES, true)) {
            return $this->fail(422, 'Choose an account type.', ['type' => 'Choose an account type.']);
        }
        if (! in_array($status, self::STATUSES, true)) {
            return $this->fail(422, 'Choose a status.', ['status' => 'Choose active or suspended.']);
        }
        // Editing an admin, or making someone an admin, needs roles.manage.
        if ($u['role'] === 'admin' && ! $admin->can('roles.manage')) {
            return $this->fail(403, 'Only admins who can manage roles may edit admin accounts.');
        }
        if ($deny = $this->escalation($admin, $type, $roleKey)) {
            return $deny;
        }
        $currentRole = Permissions::roleFor($this->db, $u['role'], $u['role_key'])['key'];
        $newRole     = Permissions::roleFor($this->db, $type, $roleKey)['key'];
        if ($self && ($type !== $u['role'] || $status !== $u['status'] || $newRole !== $currentRole)) {
            return $this->fail(409, 'You cannot change your own account type, role or status. Ask another admin.');
        }
        if ($currentRole === Permissions::SUPER_ROLE && $u['status'] === 'active'
            && ($status !== 'active' || $newRole !== Permissions::SUPER_ROLE) && $this->activeSuperAdmins() <= 1) {
            return $this->fail(409, 'This is the last active super admin. Make another super admin first.');
        }

        [$fields, $e] = $this->profileFields($in, $u);
        $statusNote   = array_key_exists('statusNote', $in) ? mb_substr(trim((string) $in['statusNote']), 0, 200) : $u['status_note'];
        if ($status === 'suspended' && $u['status'] !== 'suspended' && mb_strlen((string) $statusNote) < 3) {
            $e['statusNote'] = 'Give a reason for the suspension (the team sees it here).';
        }

        $driverRow = $this->db->table('drivers')->where('user_id', $id)->get()->getRowArray();
        $driver    = null;
        if ($type === 'driver' && (isset($in['driver']) || ! $driverRow)) {
            [$driver, $de] = $this->driverFields(($in['driver'] ?? []) + ($driverRow ?? []));
            $e += $de;
        }
        $stores = null;
        if ($type === 'vendor' && (isset($in['stores']) || $u['role'] !== 'vendor')) {
            [$stores, $se] = $this->storeList($in['stores'] ?? []);
            $e += $se;
        }
        if ($u['role'] === 'driver' && $type !== 'driver' && $driverRow && (new BookingService($this->db))->activeJobId($driverRow['id'])) {
            $e['type'] = 'This driver has an active job. Wait until it is finished.';
        }
        if ($e) {
            return $this->fail(422, 'Please check the highlighted fields.', $e);
        }

        $changes = [];
        foreach ($fields as $k => $v) {
            if ((string) ($u[$k] ?? '') !== (string) ($v ?? '')) {
                $changes[] = $k;
            }
        }
        if ($type !== $u['role']) {
            $changes[] = "type {$u['role']} → {$type}";
        }
        if ($newRole !== $currentRole) {
            $changes[] = "role {$currentRole} → {$newRole}";
        }
        if ($status !== $u['status']) {
            $changes[] = "status {$u['status']} → {$status}" . ($status === 'suspended' ? " ({$statusNote})" : '');
        }
        $isTest = array_key_exists('isTest', $in) ? ($type !== 'admin' && filter_var($in['isTest'], FILTER_VALIDATE_BOOL) ? 1 : 0) : ($type === 'admin' ? 0 : (int) ($u['is_test'] ?? 0));
        if ($isTest !== (int) ($u['is_test'] ?? 0)) {
            $changes[] = $isTest ? 'marked as test account' : 'no longer a test account';
        }

        $now = date('Y-m-d H:i:s');
        $this->db->transStart();
        $this->db->table('users')->where('id', $id)->update($fields + [
            'role' => $type, 'role_key' => $roleKey, 'status' => $status, 'is_test' => $isTest,
            'status_note' => $status === 'suspended' ? $statusNote : null, 'updated_at' => $now,
        ]);
        if ($type === 'driver' && $driver) {
            if ($driverRow) {
                $this->db->table('drivers')->where('id', $driverRow['id'])->update($driver + ['updated_at' => $now]);
            } else {
                $this->db->table('drivers')->insert($driver + ['id' => $this->nextDriverId(), 'user_id' => $id, 'since_label' => date('F Y'), 'created_at' => $now, 'updated_at' => $now]);
            }
            $changes[] = 'driver profile';
        }
        // Leaving the driver type or being suspended takes a driver offline.
        if ($driverRow && ($type !== 'driver' || $status !== 'active')) {
            $this->db->table('drivers')->where('id', $driverRow['id'])->update(['is_online' => 0, 'updated_at' => $now]);
        }
        if ($stores !== null) {
            $this->db->table('vendor_stores')->where('user_id', $id)->delete();
            $this->db->table('vendor_stores')->insertBatch(array_map(static fn ($s) => ['user_id' => $id, 'store_id' => $s], $stores));
            $changes[] = 'stores ' . implode(', ', $stores);
        }
        if ($status !== 'active' || $type !== $u['role']) {
            // Sign the account out of demo panes; cookie sessions stop at the next request (status/type are checked each time).
            $this->db->table('demo_actor_tokens')->where('user_id', $id)->delete();
        }
        Revision::next($this->db);
        if ($changes) {
            $this->log($admin, 'account.update', 'user', (string) $id, 'Changed ' . implode('; ', $changes));
        }
        $this->db->transComplete();

        return ['ok' => true, 'account' => $this->account($id)];
    }

    public function resetPassword(Actor $admin, int $id, string $password): array
    {
        $u = $this->db->table('users')->where('id', $id)->get()->getRowArray();
        if (! $u) {
            return $this->fail(404, 'Account not found.');
        }
        if ($u['role'] === 'admin' && ! $admin->can('roles.manage') && $id !== $admin->userId) {
            return $this->fail(403, 'Only admins who can manage roles may reset admin passwords.');
        }
        if (strlen($password) < 8) {
            return $this->fail(422, 'Please check the highlighted fields.', ['password' => 'Password must contain at least 8 characters.']);
        }
        $this->db->transStart();
        $this->db->table('users')->where('id', $id)->update(['password_hash' => password_hash($password, PASSWORD_DEFAULT), 'updated_at' => date('Y-m-d H:i:s')]);
        $this->db->table('demo_actor_tokens')->where('user_id', $id)->delete();
        $this->log($admin, 'account.password', 'user', (string) $id, 'Reset the password');
        $this->db->transComplete();

        return ['ok' => true];
    }

    /* =================================================================
     * Roles
     * ================================================================= */

    public function roles(): array
    {
        $counts = [];
        foreach ($this->db->table('users')->select('role, role_key, COUNT(*) AS n')->groupBy(['role', 'role_key'])->get()->getResultArray() as $r) {
            $key          = Permissions::roleFor($this->db, $r['role'], $r['role_key'])['key'];
            $counts[$key] = ($counts[$key] ?? 0) + (int) $r['n'];
        }

        return [
            'roles'   => array_values(array_map(static fn ($r) => [
                'key' => $r['key'], 'label' => $r['label'], 'type' => $r['account_type'], 'description' => $r['description'],
                'permissions' => $r['permissions'], 'system' => (bool) $r['is_system'], 'locked' => $r['key'] === Permissions::SUPER_ROLE,
                'users' => $counts[$r['key']] ?? 0,
            ], Permissions::roles($this->db))),
            'catalog' => Permissions::catalogForClient(),
        ];
    }

    public function saveRole(Actor $admin, ?string $key, array $in): array
    {
        $roles    = Permissions::roles($this->db);
        $existing = $key !== null ? ($roles[$key] ?? null) : null;
        if ($key !== null && ! $existing) {
            return $this->fail(404, 'Role not found.');
        }
        $type  = $existing['account_type'] ?? (string) ($in['type'] ?? '');
        $label = trim((string) ($in['label'] ?? ($existing['label'] ?? '')));
        $desc  = mb_substr(trim((string) ($in['description'] ?? ($existing['description'] ?? ''))), 0, 200);
        $perms = Permissions::clean($type, (array) ($in['permissions'] ?? ($existing['permissions'] ?? [])));
        $e     = [];
        if (! in_array($type, Permissions::TYPES, true)) {
            $e['type'] = 'Choose who this role is for.';
        }
        if (mb_strlen($label) < 2 || mb_strlen($label) > 60) {
            $e['label'] = 'Name the role (2–60 characters).';
        } else {
            foreach ($roles as $r) {
                if ($r['key'] !== $key && $r['account_type'] === $type && strcasecmp($r['label'], $label) === 0) {
                    $e['label'] = 'Another role for this account type already has that name.';
                }
            }
        }
        if ($existing && $existing['key'] === Permissions::SUPER_ROLE) {
            $perms = array_keys(Permissions::CATALOG['admin']); // fixed: every admin permission
        }
        if ($type === 'admin' && ! in_array('accounts.view', $perms, true) && $perms) {
            $perms = array_values(array_unique(array_merge(['accounts.view'], $perms))); // every admin action starts from viewing accounts
        }
        if ($e) {
            return $this->fail(422, 'Please check the highlighted fields.', $e);
        }

        $now = date('Y-m-d H:i:s');
        $this->db->transStart();
        if ($existing) {
            $this->db->table('roles')->where('key', $key)->update(['label' => $label, 'description' => $desc ?: null, 'permissions' => json_encode($perms), 'updated_at' => $now]);
            $added   = array_diff($perms, $existing['permissions']);
            $removed = array_diff($existing['permissions'], $perms);
            $this->log($admin, 'role.update', 'role', $key, sprintf('Updated role "%s"%s%s', $label,
                $added ? '; added ' . implode(', ', $added) : '', $removed ? '; removed ' . implode(', ', $removed) : ''));
        } else {
            $key = $this->newRoleKey($type, $label);
            $this->db->table('roles')->insert(['key' => $key, 'label' => $label, 'account_type' => $type, 'description' => $desc ?: null,
                'permissions' => json_encode($perms), 'is_system' => 0, 'created_at' => $now, 'updated_at' => $now]);
            $this->log($admin, 'role.create', 'role', $key, sprintf('Created %s role "%s" with %s', $type, $label, $perms ? implode(', ', $perms) : 'no permissions'));
        }
        Revision::next($this->db);
        $this->db->transComplete();
        Permissions::flush();

        return ['ok' => true, 'key' => $key] + $this->roles();
    }

    /** Delete a custom role; its accounts move to the type's built-in role. */
    public function deleteRole(Actor $admin, string $key): array
    {
        $role = Permissions::roles($this->db)[$key] ?? null;
        if (! $role) {
            return $this->fail(404, 'Role not found.');
        }
        if ($role['is_system']) {
            return $this->fail(409, 'Built-in roles cannot be deleted.');
        }
        $this->db->transStart();
        $moved = $this->db->table('users')->where('role_key', $key)->countAllResults();
        $this->db->table('users')->where('role_key', $key)->update(['role_key' => null]);
        $this->db->table('roles')->where('key', $key)->delete();
        $this->log($admin, 'role.delete', 'role', $key, sprintf('Deleted role "%s"; %d account(s) moved to the default %s role', $role['label'], $moved, $role['account_type']));
        Revision::next($this->db);
        $this->db->transComplete();
        Permissions::flush();

        return ['ok' => true] + $this->roles();
    }

    /* =================================================================
     * Top-ups (customer wallet + driver credit)
     * ================================================================= */

    public function topups(array $q): array
    {
        $kind   = in_array($q['kind'] ?? '', ['wallet', 'credit'], true) ? $q['kind'] : 'all';
        $status = ($q['status'] ?? 'pending') === 'all' ? 'all' : (in_array($q['status'] ?? '', ['approved', 'rejected'], true) ? $q['status'] : 'pending');
        $map    = ['pending' => Wallet::STATUS_PENDING, 'approved' => Wallet::STATUS_APPROVED, 'rejected' => Wallet::STATUS_REJECTED];
        $list   = [];

        if ($kind !== 'credit') {
            $b = $this->db->table('wallet_transactions w')
                ->select('w.id, w.amount, w.reference, w.note, w.status, w.created_ms, w.reviewed_ms, w.approve_after_ms, u.id AS user_id, u.first_name, u.last_name, u.email, u.mobile, r.first_name AS rf, r.last_name AS rl')
                ->join('users u', 'u.id = w.user_id')->join('users r', 'r.id = w.reviewed_by', 'left')->where('w.type', 'topup');
            if ($status !== 'all') {
                $b->where('w.status', $map[$status]);
            }
            foreach ($b->orderBy('w.created_ms', 'DESC')->get(100)->getResultArray() as $r) {
                $list[] = ['kind' => 'wallet', 'id' => (int) $r['id'], 'amount' => Pricing::num($r['amount']), 'reference' => $r['reference'], 'note' => $r['note'],
                    'status' => $r['status'], 'at' => (int) $r['created_ms'], 'reviewedAt' => $r['reviewed_ms'] !== null ? (int) $r['reviewed_ms'] : null,
                    'reviewedBy' => $r['rf'] ? trim($r['rf'] . ' ' . $r['rl']) : ($r['approve_after_ms'] !== null ? 'Auto-approved' : null),
                    'autoPending' => $r['approve_after_ms'] !== null && $r['status'] === Wallet::STATUS_PENDING,
                    'account' => ['id' => (int) $r['user_id'], 'name' => trim($r['first_name'] . ' ' . $r['last_name']), 'contact' => $r['email'] ?: $r['mobile'], 'type' => 'customer']];
            }
        }
        if ($kind !== 'wallet') {
            $b = $this->db->table('driver_credit_transactions c')
                ->select('c.id, c.amount, c.reference, c.note, c.status, c.created_ms, c.reviewed_ms, c.driver_id, u.id AS user_id, u.first_name, u.last_name, u.email, u.mobile, r.first_name AS rf, r.last_name AS rl')
                ->join('drivers d', 'd.id = c.driver_id')->join('users u', 'u.id = d.user_id')->join('users r', 'r.id = c.reviewed_by', 'left')->where('c.type', 'topup');
            if ($status !== 'all') {
                $b->where('c.status', $map[$status]);
            }
            foreach ($b->orderBy('c.created_ms', 'DESC')->get(100)->getResultArray() as $r) {
                $list[] = ['kind' => 'credit', 'id' => (int) $r['id'], 'amount' => Pricing::num($r['amount']), 'reference' => $r['reference'], 'note' => $r['note'],
                    'status' => $r['status'], 'at' => (int) $r['created_ms'], 'reviewedAt' => $r['reviewed_ms'] !== null ? (int) $r['reviewed_ms'] : null,
                    'reviewedBy' => $r['rf'] ? trim($r['rf'] . ' ' . $r['rl']) : ($r['reviewed_ms'] !== null && $r['status'] === DriverCredit::STATUS_APPROVED ? 'Auto-approved' : null),
                    'autoPending' => false,
                    'account' => ['id' => (int) $r['user_id'], 'name' => trim($r['first_name'] . ' ' . $r['last_name']), 'contact' => $r['email'] ?: $r['mobile'], 'type' => 'driver', 'driverId' => $r['driver_id']]];
            }
        }
        // Pending: oldest first (review queue). History: newest first.
        usort($list, static fn ($a, $b) => $status === 'pending' ? $a['at'] <=> $b['at'] : $b['at'] <=> $a['at']);

        return ['kind' => $kind, 'status' => $status, 'list' => $list, 'pending' => $this->pendingCounts()];
    }

    /* =================================================================
     * Audit
     * ================================================================= */

    public function log(Actor $admin, string $action, string $targetType, string $targetId, string $detail): void
    {
        $this->db->table('admin_audit')->insert([
            'admin_id' => $admin->userId, 'action' => $action, 'target_type' => $targetType, 'target_id' => $targetId,
            'detail' => mb_substr($detail, 0, 400), 'created_ms' => now_ms(),
        ]);
    }

    /** @param array{0:string,1:string}|null $target */
    public function audit(?array $target, int $limit = 50): array
    {
        $b = $this->db->table('admin_audit a')->select('a.*, u.first_name, u.last_name')->join('users u', 'u.id = a.admin_id', 'left');
        if ($target) {
            $b->where(['a.target_type' => $target[0], 'a.target_id' => $target[1]]);
        }

        return array_map(static fn ($r) => ['id' => (int) $r['id'], 'action' => $r['action'], 'targetType' => $r['target_type'], 'targetId' => $r['target_id'],
            'detail' => $r['detail'], 'at' => (int) $r['created_ms'], 'admin' => trim(($r['first_name'] ?? 'Admin') . ' ' . ($r['last_name'] ?? ''))],
            $b->orderBy('a.created_ms', 'DESC')->orderBy('a.id', 'DESC')->get($limit)->getResultArray());
    }

    /* =================================================================
     * Helpers
     * ================================================================= */

    private function summary(array $u, array $role): array
    {
        return [
            'id' => (int) $u['id'], 'type' => $u['role'], 'roleKey' => $role['key'], 'roleLabel' => $role['label'],
            'firstName' => $u['first_name'], 'lastName' => $u['last_name'], 'email' => $u['email'], 'mobile' => $u['mobile'],
            'status' => $u['status'], 'statusNote' => $u['status_note'] ?? null, 'demo' => (bool) $u['is_demo'], 'test' => (bool) ($u['is_test'] ?? false),
            'createdAt' => $u['created_at'], 'lastLoginAt' => $u['last_login_at'] ?? null,
        ];
    }

    /** All drivers with their credit balance (overview). */
    private function driverRows(): array
    {
        $rows    = $this->db->table('drivers d')->select('d.id, d.vehicle, d.plate, u.id AS user_id, u.first_name, u.last_name, u.status')
            ->join('users u', "u.id = d.user_id AND u.role = 'driver'")->orderBy('d.id')->get()->getResultArray();
        $credits = array_column($this->db->table('driver_credit_transactions')->select('driver_id, SUM(amount) AS b')
            ->where('status', DriverCredit::STATUS_APPROVED)->groupBy('driver_id')->get()->getResultArray(), 'b', 'driver_id');

        return array_map(static fn ($r) => ['userId' => (int) $r['user_id'], 'driverId' => $r['id'], 'name' => trim($r['first_name'] . ' ' . $r['last_name']),
            'vehicle' => $r['vehicle'], 'plate' => $r['plate'], 'status' => $r['status'], 'credit' => Pricing::num(round((float) ($credits[$r['id']] ?? 0), 2))], $rows);
    }

    private function bookingStats(string $col, int|string $id): array
    {
        $r = $this->db->table('bookings')->select("COUNT(*) AS n, SUM(status = 'completed') AS done, SUM(status IN ('cancelled','no_rider_found','rejected')) AS cancelled, MAX(created_ms) AS last")
            ->where($col, $id)->get()->getRowArray();

        return ['bookings' => (int) $r['n'], 'completed' => (int) $r['done'], 'cancelled' => (int) $r['cancelled'], 'lastAt' => $r['last'] !== null ? (int) $r['last'] : null];
    }

    /** Validated name/contact columns. A null $current means "new account". */
    private function profileFields(array $in, ?array $current): array
    {
        $e     = [];
        $first = trim((string) ($in['firstName'] ?? ($current['first_name'] ?? '')));
        $last  = trim((string) ($in['lastName'] ?? ($current['last_name'] ?? '')));
        $email = array_key_exists('email', $in) ? strtolower(trim((string) $in['email'])) : (string) ($current['email'] ?? '');
        $mob   = array_key_exists('mobile', $in) ? Auth::normalizeContact((string) $in['mobile']) : (string) ($current['mobile'] ?? '');
        if (mb_strlen($first) < 2 || mb_strlen($first) > 60) {
            $e['firstName'] = 'First name needs 2–60 characters.';
        }
        if (mb_strlen($last) < 2 || mb_strlen($last) > 60) {
            $e['lastName'] = 'Last name needs 2–60 characters.';
        }
        if ($email === '' && $mob === '') {
            $e['email'] = 'Enter an email address or a mobile number.';
        }
        if ($email !== '' && ! Auth::isEmail($email)) {
            $e['email'] = 'Use a valid email (name@example.com).';
        }
        if ($mob !== '' && ! Auth::isMobile($mob)) {
            $e['mobile'] = 'Use a PH mobile number (09XXXXXXXXX).';
        }
        $id = $current['id'] ?? 0;
        if (! isset($e['email']) && $email !== '' && $this->db->table('users')->where('email', $email)->where('id !=', $id)->countAllResults()) {
            $e['email'] = 'Another account already uses this email.';
        }
        if (! isset($e['mobile']) && $mob !== '' && $this->db->table('users')->where('mobile', $mob)->where('id !=', $id)->countAllResults()) {
            $e['mobile'] = 'Another account already uses this mobile number.';
        }

        return [['first_name' => mb_substr($first, 0, 60), 'last_name' => mb_substr($last, 0, 60), 'email' => $email ?: null, 'mobile' => $mob ?: null], $e];
    }

    private function driverFields(array $d): array
    {
        $e   = [];
        $out = [
            'vehicle' => (string) ($d['vehicle'] ?? ''),
            'model'   => mb_substr(trim((string) ($d['model'] ?? '')), 0, 60),
            'color'   => mb_substr(trim((string) ($d['color'] ?? '')), 0, 30),
            'plate'   => strtoupper(mb_substr(trim((string) ($d['plate'] ?? '')), 0, 20)),
            'lgu'     => mb_substr(trim((string) ($d['lgu'] ?? '')), 0, 30),
        ];
        if (! in_array($out['vehicle'], self::VEHICLES, true)) {
            $e['driver.vehicle'] = 'Choose the vehicle type.';
        }
        if (mb_strlen($out['model']) < 2) {
            $e['driver.model'] = 'Enter the vehicle make and model.';
        }
        if (mb_strlen($out['color']) < 2) {
            $e['driver.color'] = 'Enter the vehicle colour.';
        }
        if (mb_strlen($out['plate']) < 3) {
            $e['driver.plate'] = 'Enter the plate number.';
        }

        return [$out, $e];
    }

    private function storeList(mixed $stores): array
    {
        $ids = array_values(array_unique(array_filter(array_map('strval', (array) $stores))));
        if (! $ids) {
            return [[], ['stores' => 'Assign at least one store to a vendor.']];
        }
        $found = array_column($this->db->table('stores')->select('id')->whereIn('id', $ids)->get()->getResultArray(), 'id');
        if (count($found) !== count($ids)) {
            return [[], ['stores' => 'Unknown store: ' . implode(', ', array_diff($ids, $found)) . '.']];
        }
        sort($found);

        return [$found, []];
    }

    /** A role key that belongs to the type, or null for the type's default. */
    private function pickRole(string $type, mixed $roleKey): ?string
    {
        $roleKey = is_string($roleKey) && $roleKey !== '' ? $roleKey : null;
        $roles   = Permissions::roles($this->db);
        if (! $roleKey || ! isset($roles[$roleKey]) || $roles[$roleKey]['account_type'] !== $type || $roleKey === $type) {
            return null; // null = the type's built-in role
        }

        return $roleKey;
    }

    private function escalation(Actor $admin, string $type, ?string $roleKey): ?array
    {
        if ($type === 'admin' && ! $admin->can('roles.manage')) {
            return $this->fail(403, 'Only admins who can manage roles may create or assign admin accounts.');
        }

        return null;
    }

    private function activeSuperAdmins(): int
    {
        return $this->db->table('users')->where(['role' => 'admin', 'status' => 'active'])
            ->groupStart()->where('role_key', null)->orWhere('role_key', Permissions::SUPER_ROLE)->groupEnd()->countAllResults();
    }

    private function nextDriverId(): string
    {
        $max = 0;
        foreach (array_column($this->db->table('drivers')->select('id')->get()->getResultArray(), 'id') as $id) {
            if (preg_match('/^D(\d+)$/', $id, $m)) {
                $max = max($max, (int) $m[1]);
            }
        }

        return 'D' . str_pad((string) ($max + 1), 3, '0', STR_PAD_LEFT);
    }

    private function newRoleKey(string $type, string $label): string
    {
        $base = $type . '_' . trim(preg_replace('/[^a-z0-9]+/', '_', strtolower($label)), '_');
        $base = substr($base, 0, 34) ?: $type . '_role';
        $key  = $base;
        for ($i = 2; $this->db->table('roles')->where('key', $key)->countAllResults(); $i++) {
            $key = $base . '_' . $i;
        }

        return $key;
    }

    private function fail(int $code, string $error, array $fields = []): array
    {
        return ['ok' => false, 'code' => $code, 'error' => $error] + ($fields ? ['fields' => $fields] : []);
    }
}
