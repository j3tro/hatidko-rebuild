<?php

namespace Tests\Feature;

use App\Database\Seeds\DatabaseSeeder;
use App\Libraries\Auth;
use App\Libraries\Permissions;
use App\Libraries\ServiceArea;
use App\Libraries\Settings;
use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\DatabaseTestTrait;
use CodeIgniter\Test\FeatureTestTrait;

/**
 * Store management: vendors edit their own store (profile + cover photo),
 * admins with `stores.manage` edit any store, its products and location, and
 * can suspend or delete it. Runs on `hatidko_rebuild_test`.
 *
 * @internal
 */
final class StoreManageApiTest extends CIUnitTestCase
{
    use DatabaseTestTrait;
    use FeatureTestTrait;

    protected $migrate     = true;
    protected $migrateOnce = false;
    protected $refresh     = true;
    protected $namespace   = 'App';
    protected $seed        = DatabaseSeeder::class;

    /** @var list<string> */
    private array $files = [];

    protected function setUp(): void
    {
        parent::setUp();
        Permissions::flush();
        Settings::flush();
        ServiceArea::flush();
    }

    protected function tearDown(): void
    {
        foreach ($this->db->table('stores')->like('photo', 'uploads/stores/', 'after')->get()->getResultArray() as $s) {
            $this->files[] = $s['photo'];
        }
        foreach (array_unique($this->files) as $f) {
            @unlink(FCPATH . $f);
        }
        parent::tearDown();
    }

    private function api(string $method, string $path, ?string $token = null, array $body = []): array
    {
        $req = $this->withHeaders(['X-HatidKo' => '1', Auth::DEMO_HEADER => $token ?? '']);
        if ($method !== 'get') {
            $req = $req->withBodyFormat('json');
        }
        $res  = $req->call($method, 'api/v1/' . $path, $body);
        $json = json_decode((string) $res->response()->getBody(), true) ?? [];

        return ['status' => $res->response()->getStatusCode()] + $json;
    }

    private function as(int $userId): string
    {
        $this->db->table('users')->where('id', $userId)->update(['is_demo' => 1]);

        return (new Auth($this->db))->issueDemoToken($userId)[0];
    }

    private function admin(): string
    {
        return $this->as((int) $this->db->table('users')->where('email', 'admin@hatidko.test')->get()->getRow()->id);
    }

    private function vendor(string $store): string
    {
        return $this->api('post', 'demo/actor', null, ['role' => 'vendor', 'storeId' => $store])['demoToken'];
    }

    /** A real (tiny) PNG as a data URL. */
    private function png(): string
    {
        $chunk = static fn ($t, $d) => pack('N', strlen($d)) . $t . $d . pack('N', crc32($t . $d));
        $raw   = str_repeat("\x00" . str_repeat("\xC8\x78\x28", 16), 12);
        $bin   = "\x89PNG\r\n\x1a\n" . $chunk('IHDR', pack('NNCCCCC', 16, 12, 8, 2, 0, 0, 0)) . $chunk('IDAT', gzcompress($raw)) . $chunk('IEND', '');

        return 'data:image/png;base64,' . base64_encode($bin);
    }

    private function row(string $id): array
    {
        return $this->db->table('stores')->where('id', $id)->get()->getRowArray();
    }

    public function testVendorEditsOwnStoreProfileAndCover(): void
    {
        $v = $this->vendor('S001');
        $r = $this->api('put', 'vendor/store', $v, ['name' => "Lola Nena's Kusina Tanauan", 'etaMin' => 25, 'description' => 'Home-cooked Waray dishes.', 'phone' => '0917 123 4567', 'cover' => $this->png()]);
        $this->assertSame(200, $r['status'], json_encode($r));
        $s = $this->row('S001');
        $this->assertSame("Lola Nena's Kusina Tanauan", $s['name']);
        $this->assertSame('25', (string) $s['eta_min']);
        $this->assertSame('09171234567', $s['phone']);
        $this->assertMatchesRegularExpression('#^uploads/stores/S001-\d{14}-[0-9a-f]{4}\.png$#', $s['photo']);
        $this->assertFileExists(FCPATH . $s['photo']);
        $this->assertSame('Home-cooked Waray dishes.', $r['changes']['stores']['S001']['description'] ?? $r['store']['description']);

        // A new cover replaces (and removes) the old uploaded file; '' removes it.
        $old = $s['photo'];
        $this->api('put', 'vendor/store', $v, ['cover' => $this->png()]);
        $this->assertFileDoesNotExist(FCPATH . $old);
        $this->assertTrue($this->api('put', 'vendor/store', $v, ['cover' => ''])['ok']);
        $this->assertNull($this->row('S001')['photo']);

        // Validation; a bad photo never changes anything.
        $bad = $this->api('put', 'vendor/store', $v, ['name' => 'Bahay Kubo Eatery', 'etaMin' => 200, 'phone' => '123']);
        $this->assertSame(422, $bad['status']);
        $this->assertSame(['name', 'etaMin', 'phone'], array_keys($bad['fields']));
        $this->assertSame(422, $this->api('put', 'vendor/store', $v, ['cover' => 'data:image/png;base64,AAAA'])['status']);

        // Vendors cannot suspend or change the type, even if they try.
        $this->api('put', 'vendor/store', $v, ['suspended' => true, 'suspendReason' => 'nope nope', 'type' => 'item', 'etaMin' => 30]);
        $s = $this->row('S001');
        $this->assertSame('0', (string) $s['is_suspended']);
        $this->assertSame('food', $s['type']);
    }

    public function testVendorCannotTouchAnotherStore(): void
    {
        $v = $this->vendor('S001');
        $theirs = (string) $this->db->table('products')->where('store_id', 'S002')->get()->getRow()->id;
        $this->assertSame(404, $this->api('post', "vendor/products/{$theirs}", $v, ['price' => 1])['status']);
        $this->assertSame(404, $this->api('delete', "vendor/products/{$theirs}", $v)['status']);
        $this->assertSame(403, $this->api('get', 'admin/stores', $v)['status']);
        $this->assertSame(403, $this->api('put', 'admin/stores/S002', $v, ['name' => 'Hijacked'])['status']);
        $this->assertNotSame('Hijacked', $this->row('S002')['name']);
    }

    public function testAdminFullyManagesAnyStore(): void
    {
        $a = $this->admin();
        $list = $this->api('get', 'admin/stores', $a);
        $this->assertSame(200, $list['status']);
        $this->assertTrue($list['canEdit']);
        $this->assertGreaterThanOrEqual(50, count($list['stores']));

        // Profile + cover.
        $r = $this->api('put', 'admin/stores/S002', $a, ['name' => 'Bahay Kubo Eatery (Main)', 'category' => 'grill', 'cover' => $this->png(), 'description' => 'Updated by HatidKo.']);
        $this->assertSame(200, $r['status'], json_encode($r));
        $this->assertSame('Bahay Kubo Eatery (Main)', $r['store']['name']);
        $this->assertSame('grill', $this->row('S002')['category_key']);
        $this->assertNotEmpty($r['changes']['stores']['S002']);

        // Location (must be inside the service area).
        $this->assertSame(422, $this->api('put', 'admin/stores/S002/location', $a, ['lat' => 11.244, 'lng' => 125.004, 'city' => 'Tacloban'])['status']);
        $this->assertTrue($this->api('put', 'admin/stores/S002/location', $a, ['lat' => 11.1095, 'lng' => 125.0185, 'barangay' => 'Poblacion', 'city' => 'Tanauan'])['ok']);

        // Products: add, edit, delete in that store only.
        $p = $this->api('post', 'admin/stores/S002/products', $a, ['name' => 'Admin Adobo', 'price' => 99, 'category' => 'filipino']);
        $this->assertSame(200, $p['status'], json_encode($p));
        $pid = $p['id'];
        $this->assertSame('S002', $this->db->table('products')->where('id', $pid)->get()->getRow()->store_id);
        $this->assertTrue($this->api('post', "admin/stores/S002/products/{$pid}", $a, ['price' => 120, 'available' => false])['ok']);
        $this->assertSame(404, $this->api('post', "admin/stores/S003/products/{$pid}", $a, ['price' => 1])['status'], 'wrong store in the path');
        $this->assertTrue($this->api('delete', "admin/stores/S002/products/{$pid}", $a)['ok']);

        // Open / close.
        $this->assertTrue($this->api('post', 'admin/stores/S002/open', $a, ['open' => false])['ok']);
        $this->assertSame('0', (string) $this->row('S002')['is_open']);

        // Every change is audited against the store.
        $actions = array_column($this->db->table('admin_audit')->where(['target_type' => 'store', 'target_id' => 'S002'])->orderBy('id')->get()->getResultArray(), 'action');
        $this->assertSame(['store.update', 'store.location', 'store.product_create', 'store.product_update', 'store.product_delete', 'store.close'], $actions);
        $this->assertCount(6, $this->api('get', 'admin/stores/S002', $a)['audit']);
    }

    public function testSuspendedStoreStaysClosedForTheVendor(): void
    {
        $a = $this->admin();
        $this->assertArrayHasKey('suspendReason', $this->api('put', 'admin/stores/S005', $a, ['suspended' => true])['fields']);
        $r = $this->api('put', 'admin/stores/S005', $a, ['suspended' => true, 'suspendReason' => 'Food safety complaint under review']);
        $this->assertTrue($r['store']['suspended']);
        $this->assertFalse($r['store']['isOpen']);

        $v   = $this->vendor('S005');
        $try = $this->api('post', 'vendor/store/open', $v, ['open' => true]);
        $this->assertSame(422, $try['status']);
        $this->assertSame('suspended', $try['reason']);
        $this->assertSame(422, $this->api('post', 'admin/stores/S005/open', $a, ['open' => true])['status'], 'admins lift it first');

        // Customers cannot order from it.
        $cust = $this->api('post', 'demo/actor', null, ['role' => 'customer'])['demoToken'];
        $pid  = (string) $this->db->table('products')->where('store_id', 'S005')->get()->getRow()->id;
        $q    = $this->api('post', 'checkout/quote', $cust, ['lines' => [['id' => $pid, 'qty' => 1]], 'form' => ['address' => 'Tanauan', 'addressLL' => [11.1112, 125.0169]]]);
        $this->assertSame(409, $q['status']);

        $this->assertFalse($this->api('put', 'admin/stores/S005', $a, ['suspended' => false])['store']['suspended']);
        $this->assertTrue($this->api('post', 'vendor/store/open', $v, ['open' => true])['ok']);
    }

    public function testDeleteOnlyStoresWithoutOrdersAndPermission(): void
    {
        $a = $this->admin();
        // A store with orders cannot be deleted.
        $withOrders = (string) $this->db->table('bookings')->where('store_id IS NOT NULL')->get()->getRow()?->store_id;
        if ($withOrders !== '') {
            $this->assertSame('has_orders', $this->api('delete', "admin/stores/{$withOrders}", $a)['reason']);
        }
        // A fresh store without orders can (the demo vendor already has the 5-store maximum).
        $sid = 'S999';
        $this->db->table('stores')->insert(['id' => $sid, 'name' => 'Delete Me Store', 'type' => 'food', 'category_key' => 'filipino', 'area' => 'Tanauan', 'rating' => 0, 'eta_min' => 20, 'delivery_fee' => 0, 'is_open' => 0]);
        $this->db->table('vendor_stores')->insert(['user_id' => (int) $this->db->table('vendor_stores')->get()->getRow()->user_id, 'store_id' => $sid]);
        $support = $this->as((int) $this->db->table('users')->insert(['role' => 'admin', 'role_key' => 'admin_support', 'first_name' => 'Sam', 'last_name' => 'Support',
            'email' => 'support@hatidko.test', 'password_hash' => 'x', 'is_demo' => 1, 'status' => 'active']) ? $this->db->insertID() : 0);
        $this->assertSame(200, $this->api('get', "admin/stores/{$sid}", $support)['status'], 'support can view');
        $this->assertSame(403, $this->api('delete', "admin/stores/{$sid}", $support)['status']);
        $this->assertSame(403, $this->api('put', "admin/stores/{$sid}", $support, ['name' => 'Nope Store'])['status']);

        $this->assertTrue($this->api('delete', "admin/stores/{$sid}", $a)['ok']);
        $this->assertSame(0, $this->db->table('stores')->where('id', $sid)->countAllResults());
        $this->assertSame(0, $this->db->table('vendor_stores')->where('store_id', $sid)->countAllResults());
        $this->assertSame(404, $this->api('get', "admin/stores/{$sid}", $a)['status']);
    }
    public function testAdminCreatesStoreWithOrWithoutVendor(): void
    {
        $admin  = $this->admin();
        $vendor = $this->vendor('S001'); // before the vendor links change below

        $food  = (string) $this->db->table('categories')->where('type', 'food')->get()->getRow()->key;
        $item  = (string) $this->db->table('categories')->where('type', 'item')->get()->getRow()->key;

        // Without an owner: closed, no vendor link, audited.
        $r = $this->api('post', 'admin/stores', $admin, ['name' => 'HatidKo Test Kitchen', 'type' => 'food', 'category' => $food, 'etaMin' => 25]);
        $this->assertSame(201, $r['status'], json_encode($r));
        $id = $r['store']['id'];
        $this->assertSame('0', (string) $this->row($id)['is_open']);
        $this->assertSame(0, $this->db->table('vendor_stores')->where('store_id', $id)->countAllResults());
        $this->assertSame(1, $this->db->table('admin_audit')->where(['action' => 'store.create', 'target_id' => $id])->countAllResults());
        $this->assertArrayHasKey($id, $r['changes']['stores']);

        // With a vendor owner: linked to that vendor.
        $first = $this->api('get', 'admin/vendor-options', $admin)['vendors'][0];
        $this->db->table('vendor_stores')->where('user_id', $first['id'])->delete(); // make room (seeded vendors are at the limit)
        $opts = $this->api('get', 'admin/vendor-options', $admin);
        $this->assertSame(200, $opts['status']);
        $v = $opts['vendors'][0];
        $this->assertSame(0, $v['stores']);
        $r = $this->api('post', 'admin/stores', $admin, ['name' => 'HatidKo Test Mart', 'type' => 'item', 'category' => $item, 'etaMin' => 15, 'ownerId' => $v['id']]);
        $this->assertSame(201, $r['status'], json_encode($r));
        $this->assertSame(1, $this->db->table('vendor_stores')->where(['store_id' => $r['store']['id'], 'user_id' => $v['id']])->countAllResults());

        // Validation: duplicate name, a non-vendor owner, a vendor at the limit.
        $dup = $this->api('post', 'admin/stores', $admin, ['name' => 'HatidKo Test Mart', 'type' => 'item', 'category' => $item, 'etaMin' => 15]);
        $this->assertSame(422, $dup['status']);
        $this->assertArrayHasKey('name', $dup['fields']);
        $customer = (int) $this->db->table('users')->where('role', 'customer')->get()->getRow()->id;
        $this->assertSame(422, $this->api('post', 'admin/stores', $admin, ['name' => 'Another Shop', 'type' => 'item', 'category' => $item, 'ownerId' => $customer])['status']);
        $have = $this->db->table('vendor_stores')->where('user_id', $v['id'])->countAllResults();
        for ($n = $have; $n < 5; $n++) {
            $this->db->table('stores')->insert(['id' => 'SX' . $n, 'name' => 'Filler ' . $n, 'type' => 'item', 'category_key' => $item, 'area' => 'Tanauan', 'rating' => 0, 'reviews' => 0, 'eta_min' => 10, 'delivery_fee' => 0, 'is_open' => 0, 'rev' => 1]);
            $this->db->table('vendor_stores')->insert(['user_id' => $v['id'], 'store_id' => 'SX' . $n]);
        }
        $full = $this->api('post', 'admin/stores', $admin, ['name' => 'One Too Many', 'type' => 'item', 'category' => $item, 'ownerId' => $v['id']]);
        $this->assertSame(422, $full['status']);
        $this->assertArrayHasKey('ownerId', $full['fields']);

        // Only `stores.manage` may create; a vendor never may.
        $this->assertSame(403, $this->api('post', 'admin/stores', $vendor, ['name' => 'Sneaky Store'])['status']);
    }

    public function testDashboardInsightsCountRealBookings(): void
    {
        $admin = $this->admin();
        $all   = $this->api('get', 'admin/insights?period=all', $admin);
        $this->assertSame(200, $all['status'], json_encode($all));
        $this->assertSame('all', $all['period']);

        // Every service listed, ranked, totals match the bookings table (cancelled excluded).
        $this->assertSame(['order', 'pabili', 'padala', 'ride'], (function ($k) { sort($k); return $k; })(array_column($all['services'], 'key')));
        $vals = array_column($all['services'], 'value');
        $sorted = $vals;
        rsort($sorted);
        $this->assertSame($sorted, $vals);
        $real = (int) $this->db->query("SELECT COUNT(*) AS n FROM bookings WHERE status NOT IN ('cancelled','no_rider_found')")->getRow()->n;
        $this->assertSame($real, array_sum($vals));
        foreach (['stores', 'drivers', 'customers'] as $k) {
            $this->assertLessThanOrEqual(8, count($all[$k]));
            $v = array_column($all[$k], 'value');
            $s = $v;
            rsort($s);
            $this->assertSame($s, $v, $k . ' ranked');
        }
        $this->assertNotEmpty($all['stores']);

        // Cancelling an order takes it off the store's count.
        $top    = $all['stores'][0];
        $booking = $this->db->table('bookings')->where(['store_id' => $top['key'], 'service' => 'order'])->whereNotIn('status', ['cancelled', 'no_rider_found'])->get()->getRow();
        $this->db->table('bookings')->where('id', $booking->id)->update(['status' => 'cancelled']);
        $after = $this->api('get', 'admin/insights?period=all', $admin);
        $count = array_column($after['stores'], 'value', 'key')[$top['key']] ?? 0;
        $this->assertSame($top['value'] - 1, $count);

        // A shorter period never counts more; unknown periods fall back to 30 days.
        $week = $this->api('get', 'admin/insights?period=7d', $admin);
        $this->assertLessThanOrEqual(array_sum($vals), array_sum(array_column($week['services'], 'value')));
        $this->assertSame('30d', $this->api('get', 'admin/insights?period=forever', $admin)['period']);
        $this->assertSame(403, $this->api('get', 'admin/insights', $this->vendor('S001'))['status']);
    }
}
