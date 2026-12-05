<?php

namespace App\Controllers\Api;

use App\Libraries\AdminService;
use App\Libraries\AdminSimulator;
use App\Libraries\Simulator;
use App\Libraries\Catalog;
use App\Libraries\DriverCredit;
use App\Libraries\FareRates;
use App\Libraries\Pricing;
use App\Libraries\Reviews;
use App\Libraries\Revision;
use App\Libraries\ServiceArea;
use App\Libraries\Settings;
use App\Libraries\Wallet;
use CodeIgniter\HTTP\ResponseInterface;

/**
 * Admin console API. Every action needs an admin account with the matching
 * permission (see App\Libraries\Permissions); the UI only hides what is denied.
 */
class AdminController extends ApiController
{
    private function svc(): AdminService
    {
        return new AdminService($this->db);
    }

    /** Admin account with `$permission`, or an error response. */
    private function need(string $permission): ?ResponseInterface
    {
        if ($r = $this->guard('admin')) {
            return $r;
        }

        return $this->actor->can($permission) ? null : $this->error('Your admin role does not allow this.', 403);
    }

    public function overview(): ResponseInterface
    {
        return $this->need('accounts.view') ?? $this->ok($this->svc()->overview());
    }

    /* ---------------- simulator ---------------- */

    /** GET admin/sim: accounts for the pane pickers + the live board. */
    public function simBoard(): ResponseInterface
    {
        if ($r = $this->need('simulator.use')) {
            return $r;
        }
        $sim = new AdminSimulator($this->db);

        return $this->ok($sim->board() + ($this->request->getGet('accounts') ? ['accounts' => $sim->accounts()] : []));
    }

    /** PUT admin/sim/settings {autoDriver?, autoVendor?, noRiderSec?} */
    public function simSettings(): ResponseInterface
    {
        if ($r = $this->need('simulator.use')) {
            return $r;
        }
        $res = (new Simulator($this->db))->update($this->input());
        if ($res['ok']) {
            $s = $res['sim'];
            $this->svc()->log($this->actor, 'sim.settings', 'simulator', '1', sprintf('Simulator bots: drivers %s, vendors %s, no-rider timeout %s',
                $s['autoDriver'] ? 'on' : 'off', $s['autoVendor'] ? 'on' : 'off', $s['noRiderSec'] ? $s['noRiderSec'] . ' s' : 'off'));
        }

        return $this->result($res);
    }

    /** POST admin/sim/pane {userId, storeId?}: sign a simulator pane in as that account. */
    public function simPane(): ResponseInterface
    {
        if ($r = $this->need('simulator.use')) {
            return $r;
        }
        $in     = $this->input();
        $issued = $this->auth->issuePaneToken($this->actor, (int) ($in['userId'] ?? 0), ($in['storeId'] ?? '') ?: null);
        if (! $issued) {
            return $this->error('That account cannot be opened: it must be an active customer, vendor or driver (and the store must be theirs).', 422);
        }
        [$token, $actor] = $issued;
        $this->svc()->log($this->actor, 'sim.open', 'user', (string) $actor->userId, sprintf('Opened %s %s %s in the simulator%s',
            $actor->role, $actor->firstName, $actor->lastName, $actor->storeId ? ' (store ' . $actor->storeId . ')' : ''));

        return $this->ok(['token' => $token, 'session' => $actor->toClient()]);
    }

    /** POST admin/sim/clear: delete test accounts' bookings and reset their wallets/credit. */
    public function simClear(): ResponseInterface
    {
        if ($r = $this->need('simulator.use')) {
            return $r;
        }
        $res = (new AdminSimulator($this->db))->clearTestData();
        if ($res['ok']) {
            $c = $res['cleared'];
            $this->svc()->log($this->actor, 'sim.clear', 'simulator', '1', sprintf('Cleared test data: %d booking(s) of %d test account(s)', $c['bookings'], $c['accounts']));
        }

        return $this->result($res);
    }

    /** GET admin/insights?period=7d|30d|all: dashboard leaderboards. */
    public function insights(): ResponseInterface
    {
        return $this->need('accounts.view') ?? $this->ok($this->svc()->insights((string) ($this->request->getGet('period') ?? '30d')));
    }

    /** POST admin/stores: create a store, optionally owned by a vendor account. */
    public function createStore(): ResponseInterface
    {
        if ($r = $this->need('stores.manage')) {
            return $r;
        }
        $res = $this->catalog()->adminCreateStore($this->input());
        if (! $res['ok']) {
            return $this->result($res);
        }
        $s = $res['store'];
        $this->svc()->log($this->actor, 'store.create', 'store', $s['id'], 'Created store ' . $s['name'] . ($res['ownerName'] ? ' for ' . $res['ownerName'] : ' (no vendor yet)'));

        return $this->ok(['store' => $s, 'changes' => ['stores' => [$s['id'] => $s]]])->setStatusCode(201);
    }

    /** Vendor accounts an admin can pick as a new store's owner. */
    public function vendorOptions(): ResponseInterface
    {
        if ($r = $this->need('accounts.view')) {
            return $r;
        }
        $rows = $this->db->query("SELECT u.id, u.first_name, u.last_name, u.email, u.mobile, u.status, (SELECT COUNT(*) FROM vendor_stores vs WHERE vs.user_id = u.id) AS stores
            FROM users u WHERE u.role = 'vendor' ORDER BY u.first_name, u.last_name")->getResultArray();

        return $this->ok(['vendors' => array_map(static fn ($u) => ['id' => (int) $u['id'], 'name' => trim($u['first_name'] . ' ' . $u['last_name']), 'contact' => $u['email'] ?: $u['mobile'],
            'status' => $u['status'], 'stores' => (int) $u['stores']], $rows), 'max' => Catalog::MAX_STORES_PER_VENDOR]);
    }

    /* ---------------- accounts ---------------- */

    public function accounts(): ResponseInterface
    {
        return $this->need('accounts.view') ?? $this->ok($this->svc()->listAccounts($this->request->getGet()));
    }

    public function account(int $id): ResponseInterface
    {
        if ($r = $this->need('accounts.view')) {
            return $r;
        }
        $a = $this->svc()->account($id);

        return $a ? $this->ok(['account' => $a]) : $this->error('Account not found.', 404);
    }

    public function create(): ResponseInterface
    {
        return $this->need('accounts.manage') ?? $this->result($this->svc()->create($this->actor, $this->input()));
    }

    public function update(int $id): ResponseInterface
    {
        return $this->need('accounts.manage') ?? $this->result($this->svc()->update($this->actor, $id, $this->input()));
    }

    public function password(int $id): ResponseInterface
    {
        return $this->need('accounts.manage') ?? $this->result($this->svc()->resetPassword($this->actor, $id, (string) ($this->input()['password'] ?? '')));
    }

    /** POST admin/accounts/:id/wallet {amount, note}: add or deduct a customer's wallet balance. */
    public function wallet(int $id): ResponseInterface
    {
        if ($r = $this->need('wallet.manage')) {
            return $r;
        }
        $u = $this->db->table('users')->where('id', $id)->get()->getRowArray();
        if (! $u || $u['role'] !== 'customer') {
            return $this->error('Customer not found.', 404);
        }
        $in  = $this->input();
        $res = (new Wallet($this->db))->adjust($this->actor, $id, $in['amount'] ?? 0, (string) ($in['note'] ?? ''));
        if ($res['ok']) {
            $this->svc()->log($this->actor, 'wallet.adjust', 'user', (string) $id, sprintf('Wallet %s ₱%s: %s', (float) $in['amount'] > 0 ? 'added' : 'deducted', number_format(abs((float) $in['amount']), 2), trim((string) $in['note'])));
            $res['account'] = $this->svc()->account($id);
        }

        return $this->result($res);
    }

    /** POST admin/accounts/:id/credit {amount, note, reference?}: load or deduct a driver's credit. */
    public function credit(int $id): ResponseInterface
    {
        if ($r = $this->need('credit.manage')) {
            return $r;
        }
        $d = $this->db->table('drivers d')->select('d.id')->join('users u', "u.id = d.user_id AND u.role = 'driver'")->where('u.id', $id)->get()->getRowArray();
        if (! $d) {
            return $this->error('Driver not found.', 404);
        }
        $in  = $this->input();
        $res = (new DriverCredit($this->db))->adjust($this->actor, $d['id'], $in['amount'] ?? 0, (string) ($in['note'] ?? ''), (string) ($in['reference'] ?? ''));
        if ($res['ok']) {
            $this->svc()->log($this->actor, 'credit.adjust', 'user', (string) $id, sprintf('Credit %s ₱%s for %s: %s', (float) $in['amount'] > 0 ? 'loaded' : 'deducted', number_format(abs((float) $in['amount']), 2), $d['id'], trim((string) $in['note'])));
            $res['account'] = $this->svc()->account($id);
        }

        return $this->result($res);
    }

    /* ---------------- roles ---------------- */

    public function roles(): ResponseInterface
    {
        return $this->need('accounts.view') ?? $this->ok($this->svc()->roles());
    }

    public function createRole(): ResponseInterface
    {
        return $this->need('roles.manage') ?? $this->result($this->svc()->saveRole($this->actor, null, $this->input()));
    }

    public function updateRole(string $key): ResponseInterface
    {
        return $this->need('roles.manage') ?? $this->result($this->svc()->saveRole($this->actor, $key, $this->input()));
    }

    public function deleteRole(string $key): ResponseInterface
    {
        return $this->need('roles.manage') ?? $this->result($this->svc()->deleteRole($this->actor, $key));
    }

    /* ---------------- top-ups ---------------- */

    public function topups(): ResponseInterface
    {
        if ($r = $this->guard('admin')) {
            return $r;
        }
        if (! $this->actor->can('wallet.manage') && ! $this->actor->can('credit.manage')) {
            return $this->error('Your admin role does not allow this.', 403);
        }
        $q = $this->request->getGet();
        // An admin who manages only one kind sees only that kind.
        if (! $this->actor->can('wallet.manage')) {
            $q['kind'] = 'credit';
        } elseif (! $this->actor->can('credit.manage')) {
            $q['kind'] = 'wallet';
        }

        return $this->ok($this->svc()->topups($q));
    }

    /** POST admin/topups/(wallet|credit)/:id/(approve|reject) {note?} */
    public function review(string $kind, int $id, string $decision): ResponseInterface
    {
        $perm = $kind === 'credit' ? 'credit.manage' : 'wallet.manage';
        if ($r = $this->need($perm)) {
            return $r;
        }
        if (! in_array($kind, ['wallet', 'credit'], true) || ! in_array($decision, ['approve', 'reject'], true)) {
            return $this->error('Not found.', 404);
        }
        $note    = (string) ($this->input()['note'] ?? '');
        $approve = $decision === 'approve';
        if (! $approve && mb_strlen(trim($note)) < 3) {
            return $this->error('Please check the highlighted fields.', 422, ['note' => 'Tell the account holder why (at least 3 characters).']);
        }
        $res = $kind === 'credit'
            ? (new DriverCredit($this->db))->review($this->actor, $id, $approve, $note)
            : (new Wallet($this->db))->review($this->actor, $id, $approve, $note);
        if ($res['ok']) {
            $target = $kind === 'credit'
                ? (string) ($this->db->table('drivers')->select('user_id')->where('id', $res['driverId'])->get()->getRow()->user_id ?? '')
                : (string) $res['userId'];
            $this->svc()->log($this->actor, $kind . '.' . $decision, 'user', $target, sprintf('%s %s top-up #%d of ₱%s%s',
                $approve ? 'Approved' : 'Rejected', $kind === 'credit' ? 'driver credit' : 'wallet', $id, number_format((float) $res['amount'], 2), trim($note) !== '' ? ': ' . trim($note) : ''));
        }

        return $this->result($res, ['pending' => $this->svc()->pendingCounts()]);
    }

    /* ---------------- pricing & fares ---------------- */

    /** Rates, vehicle facts, limits and who last changed the fares. */
    private function pricingPayload(): array
    {
        $row     = $this->db->table('fare_rates fr')->select('fr.updated_at, u.first_name, u.last_name')
            ->join('users u', 'u.id = fr.updated_by', 'left')->where('fr.key', 'rates')->get()->getRowArray();
        $vehicles = [];
        foreach (Pricing::VEHICLES as $code => $v) {
            $vehicles[] = ['code' => $code, 'name' => $v['name'], 'seats' => $v['seats'], 'padalaEligible' => in_array($code, FareRates::PADALA_ELIGIBLE, true)];
        }

        return [
            'rates'    => FareRates::forClient($this->db),
            'defaults' => FareRates::DEFAULTS,
            'vehicles' => $vehicles,
            'limits'   => array_map(static fn ($l) => ['min' => $l[0], 'max' => $l[1], 'label' => $l[2]], FareRates::LIMITS),
            'updated'  => $row ? ['at' => strtotime((string) $row['updated_at']) * 1000, 'by' => trim(($row['first_name'] ?? '') . ' ' . ($row['last_name'] ?? '')) ?: null] : null,
        ];
    }

    public function pricing(): ResponseInterface
    {
        return $this->need('accounts.view') ?? $this->ok($this->pricingPayload());
    }

    public function savePricing(): ResponseInterface
    {
        if ($r = $this->need('pricing.manage')) {
            return $r;
        }
        [$errors, $changes] = FareRates::save($this->db, $this->input(), $this->actor->userId);
        if ($errors) {
            return $this->error('Please check the highlighted fields.', 422, $errors);
        }
        if ($changes) {
            Revision::next($this->db); // wakes every open app; they reload the rates
            $this->svc()->log($this->actor, 'pricing.update', 'pricing', 'fares', 'Changed fares: ' . mb_substr(implode('; ', $changes), 0, 900));
        }

        return $this->ok($this->pricingPayload() + ['changed' => count($changes)]);
    }

    /* ---------------- service areas & quick places ---------------- */

    public function map(): ResponseInterface
    {
        return $this->need('accounts.view') ?? $this->ok(ServiceArea::adminPayload($this->db));
    }

    public function saveZone(?string $id = null): ResponseInterface
    {
        if ($r = $this->need('map.manage')) {
            return $r;
        }
        $res = ServiceArea::saveZone($this->db, $id !== null ? (int) $id : null, $this->input(), $this->actor->userId);
        if (! $res['ok']) {
            return $this->result($res);
        }
        $z = $res['zone'];
        $this->svc()->log($this->actor, $id ? 'zone.update' : 'zone.create', 'zone', (string) $z['id'],
            sprintf('%s: centre %.5f, %.5f · radius %s km · %s', $z['name'], $z['lat'], $z['lng'], round($z['radius'] / 1000, 2), $z['active'] ? 'on' : 'off'));

        return $this->ok(ServiceArea::adminPayload($this->db) + ['saved' => $z['id']]);
    }

    public function deleteZone(string $id): ResponseInterface
    {
        if ($r = $this->need('map.manage')) {
            return $r;
        }
        $res = ServiceArea::deleteZone($this->db, (int) $id);
        if (! $res['ok']) {
            return $this->result($res);
        }
        $this->svc()->log($this->actor, 'zone.delete', 'zone', $id, 'Removed service area ' . $res['zone']['name']);

        return $this->ok(ServiceArea::adminPayload($this->db));
    }

    public function savePlace(?string $id = null): ResponseInterface
    {
        if ($r = $this->need('map.manage')) {
            return $r;
        }
        $res = ServiceArea::savePlace($this->db, $id !== null ? (int) $id : null, $this->input());
        if (! $res['ok']) {
            return $this->result($res);
        }
        $this->svc()->log($this->actor, $id ? 'place.update' : 'place.create', 'place', (string) $res['id'], 'Map place ' . $res['name']);

        return $this->ok(ServiceArea::adminPayload($this->db) + ['saved' => $res['id']]);
    }

    public function deletePlace(string $id): ResponseInterface
    {
        if ($r = $this->need('map.manage')) {
            return $r;
        }
        $res = ServiceArea::deletePlace($this->db, (int) $id);
        if (! $res['ok']) {
            return $this->result($res);
        }
        $this->svc()->log($this->actor, 'place.delete', 'place', $id, 'Removed map place ' . $res['name']);

        return $this->ok(ServiceArea::adminPayload($this->db));
    }

    /* ---------------- stores (any store, any detail) ---------------- */

    private function catalog(): Catalog
    {
        return new Catalog($this->db);
    }

    /** One store for the editor, with its audit trail; null when it does not exist. */
    private function storePayload(string $id): ?array
    {
        $s = $this->catalog()->adminStore($id);

        return $s ? ['store' => $s, 'audit' => $this->svc()->audit(['store', $id], 30), 'canEdit' => $this->actor->can('stores.manage')] : null;
    }

    public function stores(): ResponseInterface
    {
        return $this->need('accounts.view') ?? $this->ok(['stores' => $this->catalog()->adminStores(), 'canEdit' => $this->actor->can('stores.manage')]);
    }

    public function store(string $id): ResponseInterface
    {
        if ($r = $this->need('accounts.view')) {
            return $r;
        }
        $p = $this->storePayload($id);

        return $p ? $this->ok($p) : $this->error('Store not found.', 404);
    }

    /** Run a store change, audit it on success, and answer with catalog changes plus the fresh store. */
    private function storeChange(string $id, string $action, callable $fn, callable $detail): ResponseInterface
    {
        if ($r = $this->need('stores.manage')) {
            return $r;
        }
        if (! $this->db->table('stores')->where('id', $id)->countAllResults()) {
            return $this->error('Store not found.', 404);
        }
        $res = $fn($this->catalog());
        if (! $res['ok']) {
            return $this->result($res);
        }
        $this->svc()->log($this->actor, $action, 'store', $id, $detail($res));
        unset($res['store']);

        return $this->ok($res + ($this->storePayload($id) ?? []));
    }

    public function updateStore(string $id): ResponseInterface
    {
        $in = $this->input();

        return $this->storeChange($id, isset($in['suspended']) ? ($in['suspended'] ? 'store.suspend' : 'store.unsuspend') : 'store.update',
            fn (Catalog $c) => $c->updateStore($this->actor, $id, $in),
            static fn ($res) => isset($in['suspended']) ? ($in['suspended'] ? 'Suspended: ' . ($in['suspendReason'] ?? '') : 'Suspension lifted')
                : 'Changed ' . implode(', ', str_replace(['category_key', 'eta_min', 'photo'], ['category', 'prep time', 'cover photo'], $res['changed'] ?? [])));
    }

    public function storeOpen(string $id): ResponseInterface
    {
        $open = ! empty($this->input()['open']);

        return $this->storeChange($id, $open ? 'store.open' : 'store.close', fn (Catalog $c) => $c->setStoreOpen($this->actor, $id, $open),
            static fn () => $open ? 'Opened the store' : 'Closed the store');
    }

    public function storeLocation(string $id): ResponseInterface
    {
        return $this->storeChange($id, 'store.location', fn (Catalog $c) => $c->setStoreLocation($this->actor, $this->input(), $id),
            fn () => sprintf('Moved the pin to %.5f, %.5f', (float) ($this->input()['lat'] ?? 0), (float) ($this->input()['lng'] ?? 0)));
    }

    public function createProduct(string $id): ResponseInterface
    {
        return $this->storeChange($id, 'store.product_create', fn (Catalog $c) => $c->createProduct($this->actor, $this->input(), $id),
            fn ($res) => 'Added product ' . ($res['id'] ?? '') . ' ' . mb_substr((string) ($this->input()['name'] ?? ''), 0, 80));
    }

    public function product(string $id, string $pid): ResponseInterface
    {
        return $this->storeChange($id, 'store.product_update', fn (Catalog $c) => $c->setProduct($this->actor, $pid, $this->input(), $id),
            fn () => "Edited product {$pid} (" . implode(', ', array_keys($this->input())) . ')');
    }

    public function deleteProduct(string $id, string $pid): ResponseInterface
    {
        return $this->storeChange($id, 'store.product_delete', fn (Catalog $c) => $c->deleteProduct($this->actor, $pid, $id), static fn () => "Deleted product {$pid}");
    }

    public function deleteStore(string $id): ResponseInterface
    {
        if ($r = $this->need('stores.manage')) {
            return $r;
        }
        $res = $this->catalog()->deleteStore($id);
        if (! $res['ok']) {
            return $this->result($res);
        }
        $this->svc()->log($this->actor, 'store.delete', 'store', $id, 'Deleted store ' . $res['store']['name'] . ' (' . count($res['removedProducts']) . ' products)');

        return $this->ok($res);
    }

    /* ---------------- products: badges, ratings, reviews ---------------- */

    public function products(): ResponseInterface
    {
        return $this->need('accounts.view') ?? $this->ok(['products' => $this->catalog()->adminProducts(), 'rules' => Catalog::badgeRules($this->db), 'canEdit' => $this->actor->can('stores.manage')]);
    }

    private function productPayload(string $pid): ?array
    {
        foreach ($this->catalog()->adminProducts() as $p) {
            if ($p['id'] === $pid) {
                $r = new Reviews($this->db);

                return ['product' => $p, 'reviews' => $r->list('product', $pid, true, 100), 'breakdown' => $r->breakdown('product', $pid),
                    'audit' => $this->svc()->audit(['product', $pid], 30), 'rules' => Catalog::badgeRules($this->db), 'canEdit' => $this->actor->can('stores.manage')];
            }
        }

        return null;
    }

    public function product1(string $pid): ResponseInterface
    {
        if ($r = $this->need('accounts.view')) {
            return $r;
        }
        $p = $this->productPayload($pid);

        return $p ? $this->ok($p) : $this->error('Product not found.', 404);
    }

    public function productBadges(string $pid): ResponseInterface
    {
        if ($r = $this->need('stores.manage')) {
            return $r;
        }
        $in  = $this->input();
        $res = $this->catalog()->setBadges($pid, $in);
        if (! $res['ok']) {
            return $this->result($res);
        }
        $parts = [];
        if (isset($in['featured'])) {
            $parts[] = $in['featured'] ? 'featured' : 'not featured';
        }
        if (isset($in['featuredSort'])) {
            $parts[] = 'featured order ' . (int) $in['featuredSort'];
        }
        if (array_key_exists('newUntil', $in)) {
            $parts[] = $in['newUntil'] === '' ? '"New" badge removed' : '"New" until ' . ($in['newUntil'] === 'auto' ? 'auto' : $in['newUntil']);
        }
        $this->svc()->log($this->actor, 'product.badges', 'product', $pid, 'Badges: ' . implode(', ', $parts));

        return $this->ok(['changes' => $res['changes'], 'rev' => $res['rev']] + ($this->productPayload($pid) ?? []));
    }

    public function storeFeatured(string $id): ResponseInterface
    {
        $on = ! empty($this->input()['featured']);

        return $this->storeChange($id, $on ? 'store.feature' : 'store.unfeature', fn (Catalog $c) => $c->setStoreFeatured($id, $on),
            static fn () => $on ? 'Featured the store' : 'Removed from featured stores');
    }

    /** GET admin/reviews?type=driver|product&target=ID: every review (hidden too) with the breakdown. */
    public function reviews(): ResponseInterface
    {
        if ($r = $this->need('accounts.view')) {
            return $r;
        }
        $type   = (string) $this->request->getGet('type');
        $target = (string) $this->request->getGet('target');
        if (! in_array($type, ['driver', 'product'], true) || $target === '') {
            return $this->error('Choose a driver or product.', 422);
        }
        $rv = new Reviews($this->db);
        $agg = $type === 'driver' ? $this->db->table('drivers')->select('rating, rating_count')->where('id', $target)->get()->getRow()
            : $this->db->table('products')->select('rating, rating_count')->where('id', $target)->get()->getRow();

        return $this->ok(['reviews' => $rv->list($type, $target, true, 100), 'breakdown' => $rv->breakdown($type, $target),
            'rating' => $agg && $agg->rating !== null ? (float) $agg->rating : null, 'count' => (int) ($agg->rating_count ?? 0), 'canEdit' => $this->actor->can('stores.manage') || $this->actor->can('accounts.manage')]);
    }

    /** Product reviews need stores.manage; rider reviews need accounts.manage. */
    private function reviewGuard(int $id): ?ResponseInterface
    {
        if ($r = $this->guard('admin')) {
            return $r;
        }
        $row = $this->db->table('reviews')->select('target_type')->where('id', $id)->get()->getRow();
        if (! $row) {
            return $this->error('Review not found.', 404);
        }

        return $this->actor->can($row->target_type === 'product' ? 'stores.manage' : 'accounts.manage') ? null : $this->error('Your admin role does not allow this.', 403);
    }

    public function moderateReview(string $id): ResponseInterface
    {
        if ($r = $this->reviewGuard((int) $id)) {
            return $r;
        }
        $in  = $this->input();
        $res = (new Reviews($this->db))->moderate((int) $id, ! empty($in['hidden']), (string) ($in['reason'] ?? ''));
        if (! $res['ok']) {
            return $this->result($res);
        }
        $rv = $res['review'];
        $this->svc()->log($this->actor, ! empty($in['hidden']) ? 'review.hide' : 'review.show', $rv['target_type'], $rv['target_id'],
            sprintf('%s a %d-star review on %s%s', ! empty($in['hidden']) ? 'Hid' : 'Showed again', $rv['stars'], $rv['booking_id'], ! empty($in['hidden']) ? ': ' . $in['reason'] : ''));

        return $this->ok(['ok' => true]);
    }

    public function deleteReview(string $id): ResponseInterface
    {
        if ($r = $this->reviewGuard((int) $id)) {
            return $r;
        }
        $res = (new Reviews($this->db))->delete((int) $id);
        if (! $res['ok']) {
            return $this->result($res);
        }
        $rv = $res['review'];
        $this->svc()->log($this->actor, 'review.delete', $rv['target_type'], $rv['target_id'], sprintf('Deleted a %d-star review on %s', $rv['stars'], $rv['booking_id']));

        return $this->ok(['ok' => true]);
    }

    /** PUT admin/badge-rules: { popularMin, newDays }. */
    public function badgeRules(): ResponseInterface
    {
        if ($r = $this->need('stores.manage')) {
            return $r;
        }
        $in = $this->input();
        [$errors, $changed] = Settings::save($this->db, array_filter(['badge_popular_min' => $in['popularMin'] ?? null, 'badge_new_days' => $in['newDays'] ?? null], static fn ($v) => $v !== null), $this->actor->userId);
        if ($errors) {
            return $this->error('Please check the badge rules.', 422, ['popularMin' => $errors['badge_popular_min'] ?? null, 'newDays' => $errors['badge_new_days'] ?? null]);
        }
        foreach ($changed as $k => [$old, $new]) {
            $this->svc()->log($this->actor, 'settings.update', 'setting', $k, Settings::RULES[$k]['label'] . ": {$old} → {$new}");
        }

        return $this->ok(['rules' => Catalog::badgeRules($this->db)]);
    }

    /** POST admin/products/recalculate: rebuild every ordered count and rating from orders and reviews. */
    public function recalculate(): ResponseInterface
    {
        if ($r = $this->need('stores.manage')) {
            return $r;
        }
        (new Reviews($this->db))->refreshAll();
        $this->svc()->log($this->actor, 'products.recalculate', 'product', '*', 'Recalculated ordered counts and ratings');

        return $this->ok(['ok' => true]);
    }

    /* ---------------- settings & audit ---------------- */

    public function settings(): ResponseInterface
    {
        return $this->need('accounts.view') ?? $this->ok(['settings' => Settings::all($this->db), 'rules' => Settings::RULES]);
    }

    public function saveSettings(): ResponseInterface
    {
        if ($r = $this->need('settings.manage')) {
            return $r;
        }
        [$errors, $changed] = Settings::save($this->db, $this->input(), $this->actor->userId);
        if ($errors) {
            return $this->error('Please check the highlighted fields.', 422, $errors);
        }
        if ($changed) {
            $this->svc()->log($this->actor, 'settings.update', 'settings', 'platform', 'Changed ' . implode('; ', array_map(
                static fn ($k, $v) => sprintf('%s %s → %s', Settings::RULES[$k]['label'], $v[0], $v[1]), array_keys($changed), $changed)));
        }

        return $this->ok(['settings' => Settings::all($this->db), 'rules' => Settings::RULES]);
    }

    public function audit(): ResponseInterface
    {
        return $this->need('accounts.view') ?? $this->ok(['audit' => $this->svc()->audit(null, 100)]);
    }
}
