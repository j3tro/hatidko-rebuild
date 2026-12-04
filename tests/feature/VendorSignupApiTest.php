<?php

namespace Tests\Feature;

use App\Database\Seeds\DatabaseSeeder;
use App\Libraries\Auth;
use App\Libraries\Permissions;
use App\Libraries\Settings;
use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\DatabaseTestTrait;
use CodeIgniter\Test\FeatureTestTrait;

/**
 * Vendor self sign-up and store creation: a new vendor has no store until they
 * create one; a store starts closed and opens only with a location and a
 * product; vendors switch between their own stores only. Runs on
 * `hatidko_rebuild_test`.
 *
 * @internal
 */
final class VendorSignupApiTest extends CIUnitTestCase
{
    use DatabaseTestTrait;
    use FeatureTestTrait;

    protected $migrate     = true;
    protected $migrateOnce = false;
    protected $refresh     = true;
    protected $namespace   = 'App';
    protected $seed        = DatabaseSeeder::class;

    private const SIGNUP = ['role' => 'vendor', 'firstName' => 'Nena', 'lastName' => 'Reyes', 'contact' => 'nena@example.com', 'password' => 'Secret1234', 'confirm' => 'Secret1234', 'terms' => true];

    protected function setUp(): void
    {
        parent::setUp();
        Permissions::flush();
        Settings::flush();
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

    /** Sign up a vendor, then act as them through a demo token (tests run without cookies). */
    private function newVendor(array $over = []): array
    {
        $res = $this->api('post', 'auth/signup', null, $over + self::SIGNUP);
        $this->assertSame(201, $res['status'], json_encode($res));
        $uid = (int) $this->db->table('users')->where('email', ($over['contact'] ?? self::SIGNUP['contact']))->get()->getRow()->id;
        $this->db->table('users')->where('id', $uid)->update(['is_demo' => 1]);

        return [$uid, (new Auth($this->db))->issueDemoToken($uid)[0], $res];
    }

    private function storeBody(array $over = []): array
    {
        return $over + ['name' => 'Aling Nena Carinderia', 'type' => 'food', 'category' => $this->db->table('categories')->where('type', 'food')->get()->getRow()->key, 'etaMin' => 20];
    }

    public function testVendorSignupCreatesAVendorWithoutAStore(): void
    {
        [$uid, $token, $res] = $this->newVendor();
        $this->assertTrue($res['ok']);
        $this->assertSame('vendor', $res['session']['role']);
        $this->assertNull($res['session']['storeId'] ?? null);
        $this->assertSame('vendor', $this->db->table('users')->where('id', $uid)->get()->getRow()->role);
        $this->assertSame(0, $this->db->table('vendor_stores')->where('user_id', $uid)->countAllResults());

        // Sync and orders work with no store and show nothing.
        $sync = $this->api('get', 'sync', $token);
        $this->assertSame('vendor', $sync['session']['role']);
        $this->assertSame([], $sync['bookings']);
        // Second sync: the storeless vendor is now online (presence) and the simulator tick must not fail.
        $this->assertSame(200, $this->api('get', 'sync', $token)['status']);
        $this->assertNotContains(null, (new \App\Libraries\Presence($this->db))->liveStores());
        $this->assertSame([], $this->api('get', 'vendor/stores', $token)['stores']);

        // Customer sign-up is unchanged: no session, sent to sign in.
        $cust = $this->api('post', 'auth/signup', null, ['role' => 'customer', 'contact' => 'cust@example.com'] + self::SIGNUP);
        $this->assertSame(201, $cust['status']);
        $this->assertArrayNotHasKey('session', $cust);
        // Nobody can sign themselves up as a driver or admin.
        $this->api('post', 'auth/signup', null, ['role' => 'admin', 'contact' => 'x@example.com'] + self::SIGNUP);
        $this->assertSame('customer', $this->db->table('users')->where('email', 'x@example.com')->get()->getRow()->role);
    }

    public function testVendorCreatesAStoreAndManagesIt(): void
    {
        [$uid, $token] = $this->newVendor();

        $bad = $this->api('post', 'vendor/stores', $token, ['name' => 'X', 'type' => 'food', 'category' => 'nope', 'etaMin' => 200]);
        $this->assertSame(422, $bad['status']);
        $this->assertArrayHasKey('name', $bad['fields']);
        $this->assertArrayHasKey('category', $bad['fields']);
        $this->assertArrayHasKey('etaMin', $bad['fields']);
        $taken = $this->api('post', 'vendor/stores', $token, $this->storeBody(['name' => $this->db->table('stores')->where('id', 'S001')->get()->getRow()->name]));
        $this->assertArrayHasKey('name', $taken['fields']);

        $res = $this->api('post', 'vendor/stores', $token, $this->storeBody());
        $this->assertSame(201, $res['status'], json_encode($res));
        $id = $res['store']['id'];
        $this->assertSame('S051', $id);
        $this->assertFalse($res['store']['isOpen']);
        $this->assertSame($id, $res['session']['storeId']);
        $this->assertSame(1, $this->db->table('vendor_stores')->where(['user_id' => $uid, 'store_id' => $id])->countAllResults());

        // The demo token now acts on the new store, and customers see it in the catalog.
        $this->assertSame($id, $this->api('get', 'sync', $token)['session']['storeId']);
        $this->assertContains($id, array_column($this->api('get', 'catalog')['stores'], 'id'));

        // It cannot open until it has a location and a product.
        $open = $this->api('post', 'vendor/store/open', $token, ['open' => true]);
        $this->assertSame(422, $open['status']);
        $this->assertSame('no_location', $open['reason']);
        $loc = $this->api('put', 'vendor/store/location', $token, ['lat' => 11.1090, 'lng' => 125.0170, 'street' => '1 Rizal St', 'barangay' => 'Poblacion', 'city' => 'Tanauan', 'province' => 'Leyte', 'postalCode' => '6502']);
        $this->assertTrue($loc['ok'], json_encode($loc));
        $this->assertSame('Poblacion, Tanauan', $this->db->table('stores')->where('id', $id)->get()->getRow()->area);
        $this->assertSame('no_products', $this->api('post', 'vendor/store/open', $token, ['open' => true])['reason']);
        $prod = $this->api('post', 'vendor/products', $token, ['name' => 'Chicken Adobo', 'price' => 95, 'category' => $this->storeBody()['category'], 'available' => true]);
        $this->assertTrue($prod['ok'], json_encode($prod));
        $this->assertTrue($this->api('post', 'vendor/store/open', $token, ['open' => true])['ok']);
        $this->assertSame(1, (int) $this->db->table('stores')->where('id', $id)->get()->getRow()->is_open);

        // A second store; switching works only between the vendor's own stores.
        $two = $this->api('post', 'vendor/stores', $token, $this->storeBody(['name' => 'Nena Sari-Sari', 'type' => 'item', 'category' => $this->db->table('categories')->where('type', 'item')->get()->getRow()->key]));
        $this->assertSame('S052', $two['store']['id']);
        $this->assertCount(2, $this->api('get', 'vendor/stores', $token)['stores']);
        $this->assertSame($id, $this->api('post', 'vendor/stores/switch', $token, ['storeId' => $id])['session']['storeId']);
        $this->assertSame(404, $this->api('post', 'vendor/stores/switch', $token, ['storeId' => 'S001'])['status']);
        $this->assertSame($id, $this->api('get', 'sync', $token)['session']['storeId']);

        // Customers and drivers cannot create stores.
        $cust = $this->api('post', 'demo/actor', null, ['role' => 'customer'])['demoToken'];
        $this->assertSame(403, $this->api('post', 'vendor/stores', $cust, $this->storeBody(['name' => 'Sneaky Store']))['status']);
    }

    public function testStoreStaffCannotCreateStoresAndThereIsALimit(): void
    {
        [$uid, $token] = $this->newVendor();
        for ($i = 1; $i <= 5; $i++) {
            $this->assertSame(201, $this->api('post', 'vendor/stores', $token, $this->storeBody(['name' => "Nena Branch {$i}"]))['status']);
        }
        $sixth = $this->api('post', 'vendor/stores', $token, $this->storeBody(['name' => 'Nena Branch 6']));
        $this->assertSame(422, $sixth['status']);
        $this->assertStringContainsString('up to 5', $sixth['error']);

        $this->db->table('users')->where('id', $uid)->update(['role_key' => 'vendor_staff']);
        Permissions::flush();
        $this->assertSame(403, $this->api('post', 'vendor/stores', $token, $this->storeBody(['name' => 'Staff Store']))['status']);
    }

    public function testVendorSignsInToTheirOwnStore(): void
    {
        [$uid] = $this->newVendor();
        $this->api('post', 'vendor/stores', (new Auth($this->db))->issueDemoToken($uid)[0], $this->storeBody());
        $auth = new Auth($this->db);
        [$actor] = $auth->verify('nena@example.com', 'Secret1234', 'vendor', null);
        $this->assertSame('S051', $actor->storeId);
        [$none, $err] = $auth->verify('nena@example.com', 'Secret1234', 'vendor', 'S001');
        $this->assertNull($none);
        $this->assertNotSame('', $err);
    }
}
