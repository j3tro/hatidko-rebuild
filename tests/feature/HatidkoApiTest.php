<?php

namespace Tests\Feature;

use App\Database\Seeds\DatabaseSeeder;
use App\Libraries\Auth;
use App\Libraries\BookingService;
use App\Libraries\Pricing;
use App\Libraries\Simulator;
use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\DatabaseTestTrait;
use CodeIgniter\Test\FeatureTestTrait;

/**
 * Focused API tests for the HatidKo backend: seeding, ownership, driver
 * dispatch rules and the server-side simulator.
 *
 * Runs against the disposable MySQL database `hatidko_rebuild_test`
 * (see Config\Database::__construct); every test starts from a fresh
 * migrate + DatabaseSeeder.
 *
 * @internal
 */
final class HatidkoApiTest extends CIUnitTestCase
{
    use DatabaseTestTrait;
    use FeatureTestTrait;

    protected $migrate     = true;
    protected $migrateOnce = false;
    protected $refresh     = true;
    protected $namespace   = 'App';
    protected $seed        = DatabaseSeeder::class;

    private const RIDE = ['pickup' => 'Cubao Expo, Quezon City', 'dropoff' => 'UP Diliman, Quezon City', 'vehicle' => 'motorcycle', 'passengers' => 1, 'payment' => 'cash'];

    /* ---------------- helpers ---------------- */

    private function api(string $method, string $path, ?string $token = null, array $body = []): array
    {
        $headers = ['X-HatidKo' => '1', Auth::DEMO_HEADER => $token ?? ''];
        $req     = $this->withHeaders($headers);
        if ($method !== 'get') {
            $req = $req->withBodyFormat('json');
        }
        $res  = $req->call($method, 'api/v1/' . $path, $body);
        $json = json_decode((string) $res->response()->getBody(), true) ?? [];

        return ['status' => $res->response()->getStatusCode()] + $json;
    }

    private function token(string $role, ?string $driverId = null, ?string $storeId = null): string
    {
        $r = $this->api('post', 'demo/actor', null, array_filter(['role' => $role, 'driverId' => $driverId, 'storeId' => $storeId]));
        $this->assertTrue($r['ok'] ?? false, 'demo token for ' . $role . ' ' . $driverId . ': ' . json_encode($r));

        return $r['demoToken'];
    }

    private function online(string $token): void
    {
        $this->assertTrue($this->api('post', 'driver/online', $token, ['online' => true])['ok']);
    }

    private function bookRide(string $token, array $over = []): string
    {
        $r = $this->api('post', 'bookings', $token, ['service' => 'ride', 'data' => $over + self::RIDE]);
        $this->assertSame(201, $r['status'], json_encode($r));

        return $r['booking']['id'];
    }

    private function jobIds(string $token): array
    {
        return array_column($this->api('get', 'driver/jobs', $token)['bookings'] ?? [], 'id');
    }

    private function counts(): array
    {
        $out = [];
        foreach (['categories', 'service_areas', 'tags', 'stores', 'products', 'product_tags', 'users', 'drivers', 'vendor_stores', 'bookings', 'booking_items', 'booking_events', 'wallet_transactions', 'saved_places', 'sim_settings'] as $t) {
            $out[$t] = $this->db->table($t)->countAllResults();
        }

        return $out;
    }

    /** Make the simulator tick run now (it normally runs at most once a second). */
    private function tick(): int
    {
        $this->db->table('sim_settings')->where('id', 1)->update(['last_tick_ms' => 0]);

        return (new Simulator($this->db))->tick();
    }

    /* ---------------- seeding ---------------- */

    public function testSeedMatchesPrototypeAndIsRepeatable(): void
    {
        $first = $this->counts();
        $this->assertSame(50, $first['stores']);
        $this->assertSame(500, $first['products']);
        $this->assertSame(5, $first['drivers']);
        $this->assertSame(7, $first['bookings']);

        $p = $this->db->table('products')->where('id', 'P0001')->get()->getRowArray();
        $this->assertSame('S001', $p['store_id']);
        $this->assertEquals(145, $p['price']);

        // A vendor edit survives a second seed run, and nothing is duplicated.
        $this->db->table('products')->where('id', 'P0001')->update(['price' => 199]);
        $this->seed(DatabaseSeeder::class);
        $this->assertSame($first, $this->counts());
        $this->assertEquals(199, $this->db->table('products')->where('id', 'P0001')->get()->getRow()->price);

        $hash = $this->db->table('users')->where('email', 'demo@hatidko.test')->get()->getRow()->password_hash;
        $this->assertTrue(password_verify('Demo1234', $hash));
        $this->assertStringNotContainsString('Demo1234', $hash);
    }

    /* ---------------- drivers ---------------- */

    public function testOnlyOneDriverWinsAnAccept(): void
    {
        $pedro  = $this->token('driver', 'D001');
        $nestor = $this->token('driver', 'D005');
        $this->online($pedro);
        $this->online($nestor);
        $id = $this->bookRide($this->token('customer'));

        $this->assertContains($id, $this->jobIds($pedro));
        $this->assertContains($id, $this->jobIds($nestor));

        $win  = $this->api('post', "driver/jobs/{$id}/accept", $pedro);
        $lose = $this->api('post', "driver/jobs/{$id}/accept", $nestor);
        $this->assertTrue($win['ok']);
        $this->assertSame(409, $lose['status']);
        $this->assertSame('taken', $lose['reason'] ?? null);
        $this->assertNotContains($id, $this->jobIds($nestor));
        $this->assertSame('D001', $this->db->table('bookings')->where('id', $id)->get()->getRow()->driver_id);
    }

    public function testAcceptLocksTheBookingRow(): void
    {
        $pedro = $this->token('driver', 'D001');
        $this->online($pedro);
        $id = $this->bookRide($this->token('customer'));

        // A second connection holds the booking row, as a concurrent accept would.
        $other = db_connect('tests', false);
        $other->query('START TRANSACTION');
        $other->query('SELECT id FROM bookings WHERE id = ? FOR UPDATE', [$id]);
        $this->db->query('SET SESSION innodb_lock_wait_timeout = 1');

        $start = microtime(true);

        try {
            $r = $this->api('post', "driver/jobs/{$id}/accept", $pedro);
        } finally {
            $other->query('ROLLBACK');
            $other->close();
            $this->db->query('SET SESSION innodb_lock_wait_timeout = 50');
        }
        // The accept waited on the lock, timed out, rolled back and reported a failure.
        $this->assertGreaterThanOrEqual(0.9, microtime(true) - $start);
        $this->assertSame(500, $r['status'], json_encode($r));
        $this->assertNull($this->db->table('bookings')->where('id', $id)->get()->getRow()->driver_id);

        // Once the lock is released the same connection works normally again.
        $this->assertTrue($this->api('post', "driver/jobs/{$id}/accept", $pedro)['ok']);
    }

    public function testDeclineOnlyAffectsThatDriver(): void
    {
        $pedro  = $this->token('driver', 'D001');
        $nestor = $this->token('driver', 'D005');
        $liza   = $this->token('driver', 'D002');
        $this->online($pedro);
        $this->online($nestor);
        $this->online($liza);
        $id = $this->bookRide($this->token('customer'));

        $this->assertNotContains($id, $this->jobIds($liza), 'a car driver is not offered a motorcycle ride');
        $this->assertSame(409, $this->api('post', "driver/jobs/{$id}/accept", $liza)['status']);

        $this->assertTrue($this->api('post', "driver/jobs/{$id}/decline", $nestor)['ok']);
        $this->assertNotContains($id, $this->jobIds($nestor));
        $this->assertContains($id, $this->jobIds($pedro));
        $this->assertSame('declined', $this->api('post', "driver/jobs/{$id}/accept", $nestor)['reason'] ?? null);
        $this->assertTrue($this->api('post', "driver/jobs/{$id}/accept", $pedro)['ok']);
    }

    public function testDriverCannotAdvanceAnotherDriversJob(): void
    {
        $pedro  = $this->token('driver', 'D001');
        $nestor = $this->token('driver', 'D005');
        $this->online($pedro);
        $this->online($nestor);
        $id = $this->bookRide($this->token('customer'));
        $this->assertTrue($this->api('post', "driver/jobs/{$id}/accept", $pedro)['ok']);

        $r = $this->api('post', "driver/jobs/{$id}/advance", $nestor);
        $this->assertFalse($r['ok']);
        $this->assertSame('accepted', $this->db->table('bookings')->where('id', $id)->get()->getRow()->status);
    }

    /* ---------------- ownership ---------------- */

    public function testCustomerCannotSeeOrCancelAnotherCustomersBooking(): void
    {
        $juan = $this->token('customer');
        $id   = $this->bookRide($juan);

        // A second, ordinary customer (signed up through the API, session cookie).
        $other = $this->api('post', 'auth/signup', null, ['firstName' => 'Maria', 'lastName' => 'Test', 'contact' => 'maria.test@hatidko.test', 'password' => 'Maria1234', 'confirm' => 'Maria1234', 'terms' => true]);
        $this->assertTrue($other['ok'] ?? false, json_encode($other));
        $mariaId = (int) $this->db->table('users')->where('email', 'maria.test@hatidko.test')->get()->getRow()->id;
        $maria   = (new Auth($this->db))->issueDemoToken($mariaId);
        $this->assertNull($maria, 'demo identities are limited to demo accounts');

        // Give Maria a demo identity only to act as her in this test; ownership rules are the same.
        $this->db->table('users')->where('id', $mariaId)->update(['is_demo' => 1]);
        [$maria] = (new Auth($this->db))->issueDemoToken($mariaId);
        $this->assertSame(404, $this->api('get', "bookings/{$id}", $maria)['status']);
        $this->assertSame(404, $this->api('post', "bookings/{$id}/cancel", $maria)['status']);
        $this->assertSame(404, $this->api('post', "bookings/{$id}/rate", $maria, ['stars' => 5])['status']);
        $this->assertNotContains($id, array_column($this->api('get', 'bookings', $maria)['bookings'] ?? [], 'id'));

        $this->assertSame('pending', $this->db->table('bookings')->where('id', $id)->get()->getRow()->status);
        $this->assertSame(200, $this->api('get', "bookings/{$id}", $juan)['status']);
    }

    public function testRolesAreEnforced(): void
    {
        $juan  = $this->token('customer');
        $pedro = $this->token('driver', 'D001');
        $this->assertSame(401, $this->api('post', 'bookings', null, ['service' => 'ride', 'data' => self::RIDE])['status']);
        $this->assertSame(403, $this->api('get', 'driver/jobs', $juan)['status']);
        $this->assertSame(403, $this->api('get', 'vendor/orders', $pedro)['status']);
        $this->assertSame(403, $this->api('post', 'bookings', $pedro, ['service' => 'ride', 'data' => self::RIDE])['status']);

        // Writes without the CSRF header are refused.
        $res = $this->withHeaders([Auth::DEMO_HEADER => $juan])->withBodyFormat('json')->call('post', 'api/v1/bookings', ['service' => 'ride', 'data' => self::RIDE]);
        $this->assertSame(403, $res->response()->getStatusCode());
    }

    public function testVendorIsScopedToAssignedStores(): void
    {
        // A second demo vendor who manages only S002.
        $this->db->table('users')->insert(['role' => 'vendor', 'first_name' => 'Store', 'last_name' => 'Two', 'email' => 'vendor-s002@hatidko.test', 'mobile' => '09170000002', 'password_hash' => password_hash('Vendor1234', PASSWORD_DEFAULT), 'is_demo' => 1, 'status' => 'active']);
        $uid = (int) $this->db->insertID();
        $this->db->table('vendor_stores')->insert(['user_id' => $uid, 'store_id' => 'S002']);
        $auth = new Auth($this->db);
        $this->assertNull($auth->issueDemoToken($uid, 'S001'), 'cannot pick a store that is not assigned');
        [$s2] = $auth->issueDemoToken($uid, 'S002');

        $r = $this->api('post', 'checkout', $this->token('customer'), ['lines' => [['id' => 'P0001', 'qty' => 2]], 'form' => ['address' => '12 Mabini St, Quezon City', 'phone' => '09171234567', 'payment' => 'cash']]);
        $this->assertTrue($r['ok'] ?? false, json_encode($r));
        $order = $this->db->table('bookings')->where(['service' => 'order', 'store_id' => 'S001', 'status' => 'placed'])->orderBy('created_ms', 'DESC')->get()->getRow()->id;

        $this->assertNotContains($order, array_column($this->api('get', 'vendor/orders', $s2)['bookings'] ?? $this->api('get', 'vendor/orders', $s2)['orders'] ?? [], 'id'));
        $this->assertSame(404, $this->api('post', "vendor/orders/{$order}/accept", $s2, ['minutes' => 15])['status']);
        $this->assertSame(404, $this->api('post', 'vendor/products/P0001', $s2, ['price' => 1])['status']);
        $this->assertEquals(145, $this->db->table('products')->where('id', 'P0001')->get()->getRow()->price);

        // Its own store's product can be edited.
        $p = $this->db->table('products')->where('store_id', 'S002')->get()->getRow()->id;
        $this->assertTrue($this->api('post', "vendor/products/{$p}", $s2, ['available' => false])['ok']);

        // The assigned vendor for S001 can act on the order.
        $carmen = $this->token('vendor', null, 'S001');
        $this->assertTrue($this->api('post', "vendor/orders/{$order}/accept", $carmen, ['minutes' => 15])['ok']);
    }

    public function testCheckoutUsesServerPrices(): void
    {
        $this->db->table('products')->where('id', 'P0001')->update(['price' => 100]);
        $r = $this->api('post', 'checkout', $this->token('customer'), ['lines' => [['id' => 'P0001', 'qty' => 2, 'price' => 1]], 'form' => ['address' => '12 Mabini St, Quezon City', 'phone' => '09171234567', 'payment' => 'cash']]);
        $this->assertTrue($r['ok'] ?? false, json_encode($r));
        $order = $this->db->table('bookings')->where(['service' => 'order', 'status' => 'placed'])->orderBy('created_ms', 'DESC')->get()->getRow();
        $line  = $this->db->table('booking_items')->where('booking_id', $order->id)->get()->getRow();
        $this->assertEquals(100, $line->price);
        $this->assertEquals(2, $line->qty);
    }

    /* ---------------- simulator ---------------- */

    public function testBotWaitsWhileAnEligibleHumanIsOnline(): void
    {
        $pedro = $this->token('driver', 'D001');
        $this->online($pedro);
        $this->api('get', 'driver/jobs', $pedro); // presence heartbeat
        $id = $this->bookRide($this->token('customer'));
        $this->db->table('bookings')->where('id', $id)->update(['updated_ms' => now_ms() - 60000, 'dispatch_ms' => now_ms() - 60000]);

        $this->tick();
        $row = $this->db->table('bookings')->where('id', $id)->get()->getRow();
        $this->assertNull($row->bot_driver, 'bot must not take a job a live human can take');

        // Pedro takes it; a late bot (guard rechecked inside the lock) cannot override him.
        $this->assertTrue($this->api('post', "driver/jobs/{$id}/accept", $pedro)['ok']);
        $late = (new BookingService($this->db))->acceptBot($id);
        $this->assertSame('taken', $late['reason'] ?? null);
        $row = $this->db->table('bookings')->where('id', $id)->get()->getRow();
        $this->assertSame('D001', $row->driver_id);
        $this->assertNull($row->bot_driver);
    }

    public function testBotTakesJobWhenNoEligibleHumanIsOnline(): void
    {
        $id = $this->bookRide($this->token('customer'));
        $this->db->table('drivers')->update(['last_seen_ms' => 0]);
        $this->db->table('bookings')->where('id', $id)->update(['updated_ms' => now_ms() - 60000, 'dispatch_ms' => now_ms() - 60000]);

        $this->assertGreaterThan(0, $this->tick());
        $row = $this->db->table('bookings')->where('id', $id)->get()->getRow();
        $this->assertNotNull($row->bot_driver);
        $this->assertSame('accepted', $row->status);
    }

    public function testNoRiderTimeout(): void
    {
        (new Simulator($this->db))->update(['autoDriver' => false, 'noRiderSec' => 30]);
        $id = $this->bookRide($this->token('customer'));
        $this->db->table('bookings')->where('id', $id)->update(['dispatch_ms' => now_ms() - 31000, 'created_ms' => now_ms() - 31000]);

        $this->tick();
        $this->assertSame('no_rider_found', $this->db->table('bookings')->where('id', $id)->get()->getRow()->status);
    }

    /* ---------------- pricing ---------------- */

    /* ---------------- maps and live location ---------------- */

    public function testSeedPinsStoresAndDrivers(): void
    {
        $this->assertSame(0, $this->db->table('stores')->where('lat IS NULL')->countAllResults());
        $this->assertSame(0, $this->db->table('drivers')->where('lat IS NULL')->countAllResults());
        $this->assertGreaterThanOrEqual(20, $this->db->table('map_places')->countAllResults());
        // The service town is Tanauan, Leyte: every store and demo driver starts there.
        $this->assertSame(50, $this->db->table('stores')->where('lat >=', 11.03)->where('lat <=', 11.17)->where('lng >=', 124.93)->where('lng <=', 125.06)->where('city', 'Tanauan')->countAllResults());
        $this->assertSame(5, $this->db->table('drivers')->where('lat >=', 11.03)->where('lat <=', 11.17)->countAllResults());
        $this->assertSame(0, $this->db->table('map_places')->where('lat >', 12.5)->countAllResults());
        // Seeded pins are approximate until the vendor confirms them.
        $this->assertSame(50, $this->db->table('stores')->where('location_updated_at IS NULL')->countAllResults());
    }

    public function testDriverLocationValidation(): void
    {
        $pedro = $this->token('driver', 'D001');
        $now   = (int) floor(microtime(true) * 1000);
        $this->assertSame(422, $this->api('post', 'driver/location', $pedro, ['lat' => 'x', 'lng' => 121])['status']);
        $this->assertSame(422, $this->api('post', 'driver/location', $pedro, ['lat' => 35.68, 'lng' => 139.69, 'at' => $now])['status'], 'outside the Philippines');
        $this->assertSame(422, $this->api('post', 'driver/location', $pedro, ['lat' => 14.6, 'lng' => 121.0, 'at' => $now - 600000])['status'], 'old fix');
        $this->assertTrue($this->api('post', 'driver/location', $pedro, ['lat' => 14.6001, 'lng' => 121.0001, 'heading' => 370, 'at' => $now])['ok']);
        $r = $this->api('post', 'driver/location', $pedro, ['lat' => 14.7, 'lng' => 121.1, 'at' => $now - 5000]);
        $this->assertSame('stale', $r['ignored'] ?? null, 'an out-of-order fix is ignored');
        $row = $this->db->table('drivers')->where('id', 'D001')->get()->getRow();
        $this->assertEqualsWithDelta(14.6001, (float) $row->lat, 1e-6);
        $this->assertSame(10, (int) $row->heading);
        // Customers and vendors cannot report a driver position.
        $this->assertSame(403, $this->api('post', 'driver/location', $this->token('customer'), ['lat' => 14.6, 'lng' => 121.0])['status']);
    }

    public function testPreciseDriverLocationOnlyReachesTheBookingCustomer(): void
    {
        $pedro = $this->token('driver', 'D001');
        $this->online($pedro);
        $ana  = $this->token('customer');
        // A second, separate customer (the demo customer token is always Juan).
        $this->db->table('users')->insert(['role' => 'customer', 'first_name' => 'Ben', 'last_name' => 'Test', 'email' => 'ben.test@hatidko.test', 'mobile' => '09170000009', 'password_hash' => password_hash('Ben12345', PASSWORD_DEFAULT), 'is_demo' => 1, 'status' => 'active']);
        [$ben] = (new Auth($this->db))->issueDemoToken((int) $this->db->insertID());
        $mine = $this->bookRide($ana);
        $this->bookRide($ben);
        $this->assertTrue($this->api('post', "driver/jobs/{$mine}/accept", $pedro)['ok']);
        $this->assertTrue($this->api('post', 'driver/location', $pedro, ['lat' => 14.6205, 'lng' => 121.0532, 'at' => (int) floor(microtime(true) * 1000)])['ok']);

        $own = array_column($this->api('get', 'sync', $ana)['bookings'], null, 'id')[$mine];
        $this->assertEqualsWithDelta(14.6205, $own['driverLoc']['lat'], 1e-6);
        $this->assertFalse($own['driverLoc']['stale']);
        foreach ($this->api('get', 'sync', $ben)['bookings'] as $b) {
            $this->assertArrayNotHasKey('driverLoc', $b, 'another customer never sees the rider position');
        }

        // Nearby riders are anonymous and approximate.
        $near = $this->api('get', 'maps/nearby-drivers?lat=14.62&lng=121.05', $ben)['drivers'];
        $real = array_values(array_filter($near, static fn ($d) => ! $d['sim']));
        $this->assertCount(1, $real);
        $this->assertArrayNotHasKey('id', $real[0]);
        $this->assertTrue($real[0]['busy']);
        $this->assertNotEquals(14.6205, $real[0]['lat']);
    }

    public function testVendorStoreLocation(): void
    {
        $carmen = $this->token('vendor', null, 'S001');
        $bad    = $this->api('put', 'vendor/store/location', $carmen, ['lat' => 35.68, 'lng' => 139.69, 'city' => '', 'postalCode' => '12']);
        $this->assertSame(422, $bad['status']);
        $this->assertSame(['lat', 'city', 'postalCode'], array_keys($bad['fields']));

        $ok = $this->api('put', 'vendor/store/location', $carmen, ['lat' => 11.1095, 'lng' => 125.0185, 'street' => '45 Rizal St', 'barangay' => 'Poblacion', 'city' => 'Tanauan', 'province' => 'Leyte', 'postalCode' => '6502']);
        $this->assertTrue($ok['ok'] ?? false, json_encode($ok));
        $row = $this->db->table('stores')->where('id', 'S001')->get()->getRow();
        $this->assertEqualsWithDelta(11.1095, (float) $row->lat, 1e-6);
        $this->assertNotNull($row->location_updated_at);

        // Customers see the confirmed pin; other stores are untouched.
        $loc = $this->api('get', 'vendor/store/location', $carmen);
        $this->assertTrue($loc['store']['locationSetByVendor'] ?? $loc['locationSetByVendor'] ?? false, json_encode($loc));
        $this->assertNull($this->db->table('stores')->where('id', 'S002')->get()->getRow()->location_updated_at);
        $this->assertSame(403, $this->api('put', 'vendor/store/location', $this->token('customer'), ['lat' => 14.6, 'lng' => 121.0, 'city' => 'Manila'])['status']);
    }

    public function testBookingPinsAreValidatedBeforeRouting(): void
    {
        $ana  = $this->token('customer');
        $same = $this->api('post', 'bookings', $ana, ['service' => 'ride', 'data' => ['pickupLL' => [14.6, 121.0], 'dropoffLL' => [14.60001, 121.00001]] + self::RIDE]);
        $this->assertSame(422, $same['status']);
        $this->assertArrayHasKey('dropoff', $same['fields'] ?? $same['errors'] ?? []);
        $far = $this->api('post', 'bookings', $ana, ['service' => 'ride', 'data' => ['pickupLL' => [14.6, 121.0], 'dropoffLL' => [35.68, 139.69]] + self::RIDE]);
        $this->assertSame(422, $far['status']);
        // Text-only bookings (no pins) still work with the simulated distance.
        $id = $this->bookRide($ana);
        $this->assertSame('simulated', json_decode($this->db->table('bookings')->where('id', $id)->get()->getRow()->details, true)['routeSource']);
    }

    /* ---------------- chat and calls ---------------- */

    /** A second customer, separate from demo Juan. */
    private function otherCustomer(): string
    {
        $this->db->table('users')->insert(['role' => 'customer', 'first_name' => 'Ben', 'last_name' => 'Test', 'email' => 'ben.chat@hatidko.test', 'mobile' => '09170000019', 'password_hash' => password_hash('Ben12345', PASSWORD_DEFAULT), 'is_demo' => 1, 'status' => 'active']);

        return (new Auth($this->db))->issueDemoToken((int) $this->db->insertID())[0];
    }

    /** LiveKit settings for tests: no network (no room API URL). */
    private function fakeLiveKit(): void
    {
        $lk            = config(\Config\LiveKit::class);
        $lk->url       = 'wss://livekit.test';
        $lk->apiUrl    = '';
        $lk->apiKey    = 'test-key';
        $lk->apiSecret = 'test-secret-test-secret-test-secret';
    }

    public function testChatIsPrivateToTheBookingParties(): void
    {
        $juan  = $this->token('customer');
        $pedro = $this->token('driver', 'D001');
        $this->online($pedro);
        $id = $this->bookRide($juan);

        $early = $this->api('post', "comms/{$id}/messages", $juan, ['body' => 'Hello?']);
        $this->assertSame(409, $early['status'], 'no chat before a rider accepts');
        $this->assertTrue($this->api('post', "driver/jobs/{$id}/accept", $pedro)['ok']);

        $this->assertSame(422, $this->api('post', "comms/{$id}/messages", $juan, ['body' => '   '])['status']);
        $this->assertSame(422, $this->api('post', "comms/{$id}/messages", $juan, ['body' => str_repeat('a', 501)])['status']);
        $sent = $this->api('post', "comms/{$id}/messages", $juan, ['body' => "Blue gate po\u{0007}"]);
        $this->assertTrue($sent['ok'], json_encode($sent));
        $this->assertSame('Blue gate po', $sent['message']['body'], 'control characters are stripped');

        $this->assertSame(1, $this->api('get', 'sync', $pedro)['comms']['chat'][$id]['unread']);
        $thread = $this->api('get', "comms/{$id}/messages", $pedro);
        $this->assertSame('driver', $thread['me']);
        $this->assertSame(['Blue gate po'], array_column($thread['messages'], 'body'));
        $this->assertArrayNotHasKey($id, (array) $this->api('get', 'sync', $pedro)['comms']['chat'], 'reading clears the badge');
        $this->assertTrue($this->api('post', "comms/{$id}/messages", $pedro, ['body' => 'Papunta na po'])['ok']);
        $this->assertGreaterThanOrEqual($sent['message']['id'], $this->api('get', "comms/{$id}/messages", $juan)['reads']['driver'] ?? 0, 'the rider has seen it');

        // Outsiders: another customer, another driver, a vendor.
        $ben    = $this->otherCustomer();
        $nestor = $this->token('driver', 'D005');
        foreach ([$ben, $nestor, $this->token('vendor', null, 'S001')] as $t) {
            $this->assertSame(404, $this->api('get', "comms/{$id}/messages", $t)['status']);
            $this->assertSame(404, $this->api('post', "comms/{$id}/messages", $t, ['body' => 'hi'])['status']);
        }

        // Ended booking: history stays readable, sending is closed.
        $this->db->table('bookings')->where('id', $id)->update(['status' => 'completed']);
        $this->assertSame(409, $this->api('post', "comms/{$id}/messages", $juan, ['body' => 'Thanks'])['status']);
        $this->assertCount(2, $this->api('get', "comms/{$id}/messages", $juan)['messages']);
    }

    public function testChatPhotosArePrivateToTheBookingParties(): void
    {
        // A real 1×1 PNG.
        $png   = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
        $juan  = $this->token('customer');
        $pedro = $this->token('driver', 'D001');
        $this->online($pedro);
        $id = $this->bookRide($juan);
        $this->assertSame(409, $this->api('post', "comms/{$id}/messages", $juan, ['photo' => $png])['status'], 'no chat before a rider accepts');
        $this->assertTrue($this->api('post', "driver/jobs/{$id}/accept", $pedro)['ok']);

        // Not an image, a fake type, or text pretending to be a PNG.
        foreach (['hello', 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', 'data:image/png;base64,' . base64_encode(str_repeat('not a png ', 20))] as $bad) {
            $this->assertSame(422, $this->api('post', "comms/{$id}/messages", $juan, ['photo' => $bad])['status']);
        }

        $sent = $this->api('post', "comms/{$id}/messages", $juan, ['body' => 'Dito po ako', 'photo' => $png]);
        $this->assertTrue($sent['ok'], json_encode($sent));
        $this->assertSame('photo', $sent['message']['kind']);
        $this->assertTrue($sent['message']['photo']);
        $mid = $sent['message']['id'];
        $this->assertTrue($this->api('post', "comms/{$id}/messages", $pedro, ['photo' => $png])['ok'], 'a photo without a caption');

        $thread = $this->api('get', "comms/{$id}/messages", $pedro);
        $this->assertSame(['photo', 'photo'], array_column($thread['messages'], 'kind'));
        $this->assertSame('Dito po ako', $thread['messages'][0]['body']);
        $this->assertTrue($thread['messages'][0]['photo']);
        $this->assertSame(1, $this->api('get', 'sync', $juan)['comms']['chat'][$id]['unread'], 'photos count as unread');

        // The file is outside the web root and served only to the parties.
        $file = $this->db->table('booking_messages')->where('id', $mid)->get()->getRow()->photo;
        $this->assertFileExists(WRITEPATH . "uploads/chat/{$id}/{$file}");
        $this->assertFileDoesNotExist(FCPATH . "uploads/chat/{$id}/{$file}");
        $get = fn (string $t) => $this->withHeaders(['X-HatidKo' => '1', Auth::DEMO_HEADER => $t])->call('get', "api/v1/comms/{$id}/photos/{$mid}")->response();
        $res = $get($pedro);
        $this->assertSame(200, $res->getStatusCode());
        $this->assertSame('image/png', $res->getHeaderLine('Content-Type'));
        $this->assertStringStartsWith("\x89PNG", (string) $res->getBody());
        $this->assertStringContainsString('private', $res->getHeaderLine('Cache-Control'));
        $this->assertSame(200, $get($juan)->getStatusCode());
        foreach ([$this->otherCustomer(), $this->token('driver', 'D005'), $this->token('vendor', null, 'S001')] as $t) {
            $this->assertSame(404, $get($t)->getStatusCode());
        }
        $this->assertSame(401, $get('')->getStatusCode());
        $this->assertSame(404, $this->api('get', "comms/{$id}/photos/999999", $juan)['status']);

        // Text messages still need text.
        $this->assertSame(422, $this->api('post', "comms/{$id}/messages", $juan, ['body' => ' '])['status']);
        array_map('unlink', glob(WRITEPATH . "uploads/chat/{$id}/*") ?: []);
        @rmdir(WRITEPATH . "uploads/chat/{$id}");
    }

    public function testCallLifecycleAndTokens(): void
    {
        $this->fakeLiveKit();
        $juan  = $this->token('customer');
        $pedro = $this->token('driver', 'D001');
        $this->online($pedro);
        $id = $this->bookRide($juan);
        $this->assertTrue($this->api('post', "driver/jobs/{$id}/accept", $pedro)['ok']);

        $start = $this->api('post', "comms/{$id}/calls", $pedro, ['to' => 'customer']);
        $this->assertTrue($start['ok'], json_encode($start));
        $this->assertSame('ringing', $start['call']['status']);
        $this->assertSame('wss://livekit.test', $start['join']['url']);
        $callId = $start['call']['id'];
        $this->assertSame(409, $this->api('post', "comms/{$id}/calls", $juan)['status'], 'one call at a time');

        // The token is a LiveKit JWT signed with the API secret, for this room only, microphone only.
        [$h, $p, $sig] = explode('.', $start['join']['token']);
        $b64 = static fn ($s) => rtrim(strtr(base64_encode($s), '+/', '-_'), '=');
        $this->assertSame($sig, $b64(hash_hmac('sha256', "{$h}.{$p}", 'test-secret-test-secret-test-secret', true)));
        $claims = json_decode(base64_decode(strtr($p, '-_', '+/')), true);
        $this->assertSame('test-key', $claims['iss']);
        $this->assertStringStartsWith('hk-' . strtolower($id), $claims['video']['room']);
        $this->assertSame(['microphone'], $claims['video']['canPublishSources']);
        $this->assertStringNotContainsString('test-secret', json_encode($start));

        $incoming = $this->api('get', 'sync', $juan)['comms']['call'];
        $this->assertSame(['id' => $callId, 'status' => 'ringing', 'direction' => 'in'], array_intersect_key($incoming, array_flip(['id', 'status', 'direction'])));
        $this->assertSame(403, $this->api('post', "comms/calls/{$callId}/answer", $pedro)['status'], 'the caller cannot answer');
        $this->assertSame(404, $this->api('post', "comms/calls/{$callId}/answer", $this->otherCustomer())['status']);

        $ans = $this->api('post', "comms/calls/{$callId}/answer", $juan);
        $this->assertTrue($ans['ok']);
        $this->assertSame('active', $ans['call']['status']);
        $this->assertSame(409, $this->api('post', "comms/calls/{$callId}/answer", $juan)['status']);
        $this->assertTrue($this->api('get', "comms/calls/{$callId}/token", $pedro)['ok'], 'rejoin while live');

        $end = $this->api('post', "comms/calls/{$callId}/hangup", $juan);
        $this->assertSame('ended', $end['call']['status']);
        $this->assertSame(409, $this->api('get', "comms/calls/{$callId}/token", $pedro)['status']);
        $log = array_values(array_filter($this->api('get', "comms/{$id}/messages", $juan)['messages'], static fn ($m) => $m['kind'] === 'call'));
        $this->assertMatchesRegularExpression('/^Voice call · \d+:\d{2}$/', $log[0]['body']);
        $this->assertSame('driver', $log[0]['from']);

        // Unanswered calls become missed after the ring time.
        $miss = $this->api('post', "comms/{$id}/calls", $juan, ['to' => 'driver'])['call']['id'];
        $this->db->table('booking_calls')->where('id', $miss)->update(['created_ms' => now_ms() - 120000]);
        $this->assertSame('missed', $this->api('get', 'sync', $pedro)['comms']['call']['status']);
        $this->assertSame('missed', $this->db->table('booking_calls')->where('id', $miss)->get()->getRow()->status);
    }

    public function testSimulatedRiderChatsButCannotTakeCalls(): void
    {
        $this->fakeLiveKit();
        $juan = $this->token('customer');
        $id   = $this->bookRide($juan);
        $this->db->table('sim_settings')->where('id', 1)->update(['auto_driver' => 1]);
        $this->db->table('bookings')->where('id', $id)->update(['dispatch_ms' => now_ms() - 60000]);
        $this->tick();
        $this->assertNotNull($this->db->table('bookings')->where('id', $id)->get()->getRow()->bot_driver, 'a bot rider took the job');

        $this->assertTrue($this->api('post', "comms/{$id}/messages", $juan, ['body' => 'Nasaan na po kayo?'])['ok']);
        $this->db->table('booking_messages')->where('kind', 'bot')->update(['created_ms' => now_ms() - 1]);
        $bot = array_values(array_filter($this->api('get', "comms/{$id}/messages", $juan)['messages'], static fn ($m) => $m['kind'] === 'bot'));
        $this->assertCount(1, $bot, 'a labelled simulated reply');

        $call = $this->api('post', "comms/{$id}/calls", $juan, ['to' => 'driver']);
        $this->assertSame(409, $call['status']);
        $this->assertSame('simulated', $call['reason']);
    }

    public function testPricingMatchesThePrototype(): void
    {
        // Values computed with public/app/models/pricing.js and core/format.js.
        $this->assertSame(2166136261, Pricing::hash(''));
        $this->assertSame(Pricing::hash('abc'), 440920331);
        $this->assertSame(3.0, Pricing::jsRound(2.5));
        $this->assertSame(-2.0, Pricing::jsRound(-2.5));

        $route = Pricing::simulateRoute('Cubao Expo, Quezon City', 'UP Diliman, Quezon City');
        $this->assertGreaterThanOrEqual(2.0, $route['km']);
        $this->assertLessThanOrEqual(14.0, $route['km']);
        $this->assertSame($route, Pricing::simulateRoute('  cubao expo, quezon city ', 'UP DILIMAN, QUEZON CITY'));

        $this->assertSame(['base' => 40, 'distance' => 50.0, 'total' => 90], Pricing::rideFare('motorcycle', 5));
        $this->assertSame(201, Pricing::padalaCharges('motorcycle', 10, 'medium', 5, true)['total']);
    }
}
