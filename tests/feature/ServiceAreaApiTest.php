<?php

namespace Tests\Feature;

use App\Database\Seeds\DatabaseSeeder;
use App\Libraries\Auth;
use App\Libraries\Geo;
use App\Libraries\Permissions;
use App\Libraries\ServiceArea;
use App\Libraries\Settings;
use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\DatabaseTestTrait;
use CodeIgniter\Test\FeatureTestTrait;

/**
 * Admin service areas (circles) and quick-search places: who may edit them,
 * validation, and their effect on bookings, store pins, place search and
 * maps/config. Runs on `hatidko_rebuild_test`.
 *
 * @internal
 */
final class ServiceAreaApiTest extends CIUnitTestCase
{
    use DatabaseTestTrait;
    use FeatureTestTrait;

    protected $migrate     = true;
    protected $migrateOnce = false;
    protected $refresh     = true;
    protected $namespace   = 'App';
    protected $seed        = DatabaseSeeder::class;

    private const TANAUAN = [11.1112, 125.0169];

    private const PALO = [11.1580, 124.9910];   // ~5.7 km north of Tanauan centre

    private const TACLOBAN = [11.2440, 125.0040]; // ~14.7 km north

    protected function setUp(): void
    {
        parent::setUp();
        Permissions::flush();
        Settings::flush();
        ServiceArea::flush();
    }

    protected function tearDown(): void
    {
        ServiceArea::flush();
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
        ServiceArea::flush(); // the next request reads the zones again, like a new PHP request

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

    private function support(): string
    {
        $this->db->table('users')->insert(['role' => 'admin', 'role_key' => 'admin_support', 'first_name' => 'Sam', 'last_name' => 'Support', 'email' => 'support@hatidko.test',
            'password_hash' => password_hash('Support1234', PASSWORD_DEFAULT), 'is_demo' => 1, 'status' => 'active']);

        return $this->as((int) $this->db->insertID());
    }

    public function testDefaultZoneCoversTanauanOnly(): void
    {
        $this->assertSame(1, $this->db->table('service_zones')->countAllResults());
        $this->assertTrue(Geo::inService(self::TANAUAN));
        $this->assertTrue(Geo::inService(self::PALO));
        $this->assertFalse(Geo::inService(self::TACLOBAN));
        $this->assertFalse(Geo::inService([14.6, 121.0]), 'Manila is not served');

        $cfg = $this->api('get', 'maps/config')['map'];
        $this->assertCount(1, $cfg['zones']);
        $this->assertSame(8000, $cfg['zones'][0]['radius']);
        $this->assertNotEmpty($cfg['quickPlaces']);
        $this->assertSame('Tanauan Public Plaza', $cfg['quickPlaces'][0]['name']);
        $this->assertTrue($this->api('get', 'maps/reverse?lat=' . self::TACLOBAN[0] . '&lng=' . self::TACLOBAN[1])['inService'] === false);
    }

    public function testAdminManagesZonesAndTheyApplyAtOnce(): void
    {
        $admin = $this->admin();
        $this->assertSame(200, $this->api('get', 'admin/map', $admin)['status']);

        // Validation.
        $bad = $this->api('post', 'admin/map/zones', $admin, ['name' => 'X', 'lat' => 35.6, 'lng' => 139.7, 'radius' => 100]);
        $this->assertSame(422, $bad['status']);
        $this->assertSame(['name', 'lat', 'radius'], array_keys($bad['fields']));
        $dup = $this->api('post', 'admin/map/zones', $admin, ['name' => 'Tanauan, Leyte', 'lat' => self::TACLOBAN[0], 'lng' => self::TACLOBAN[1], 'radius' => 5000]);
        $this->assertArrayHasKey('name', $dup['fields']);

        // Tacloban is out until an admin adds a circle around it.
        $this->assertFalse(Geo::inService(self::TACLOBAN));
        $new = $this->api('post', 'admin/map/zones', $admin, ['name' => 'Tacloban City', 'lat' => self::TACLOBAN[0], 'lng' => self::TACLOBAN[1], 'radius' => 5000]);
        $this->assertSame(200, $new['status'], json_encode($new));
        $this->assertCount(2, $new['zones']);
        $this->assertTrue(Geo::inService(self::TACLOBAN));
        $this->assertCount(2, $this->api('get', 'maps/config')['map']['zones']);

        // Turning it off removes it from service (but keeps it for later).
        $id  = $new['saved'];
        $off = $this->api('put', "admin/map/zones/{$id}", $admin, ['active' => false]);
        $this->assertTrue($off['ok']);
        $this->assertFalse(Geo::inService(self::TACLOBAN));
        $this->assertCount(1, $this->api('get', 'maps/config')['map']['zones']);

        // The last active area cannot be turned off or deleted.
        $tanauan = (int) $this->db->table('service_zones')->where('name', 'Tanauan, Leyte')->get()->getRow()->id;
        $this->assertArrayHasKey('active', $this->api('put', "admin/map/zones/{$tanauan}", $admin, ['active' => false])['fields']);
        $this->assertSame(422, $this->api('delete', "admin/map/zones/{$tanauan}", $admin)['status']);
        $this->assertTrue($this->api('delete', "admin/map/zones/{$id}", $admin)['ok']);
        $this->assertSame(1, $this->db->table('service_zones')->countAllResults());

        // Every change is audited.
        $actions = array_column($this->db->table('admin_audit')->where('target_type', 'zone')->get()->getResultArray(), 'action');
        $this->assertSame(['zone.create', 'zone.update', 'zone.delete'], $actions);
    }

    public function testOnlyMapManagersCanEdit(): void
    {
        $support = $this->support();
        $this->assertSame(200, $this->api('get', 'admin/map', $support)['status'], 'support can view');
        $this->assertSame(403, $this->api('post', 'admin/map/zones', $support, ['name' => 'Palo', 'lat' => self::PALO[0], 'lng' => self::PALO[1], 'radius' => 3000])['status']);
        $this->assertSame(403, $this->api('post', 'admin/map/places', $support, ['name' => 'Somewhere', 'lat' => self::TANAUAN[0], 'lng' => self::TANAUAN[1]])['status']);
        $cust = $this->api('post', 'demo/actor', null, ['role' => 'customer'])['demoToken'];
        $this->assertSame(403, $this->api('get', 'admin/map', $cust)['status']);
    }

    public function testQuickPlacesAndSearchStayInsideTheArea(): void
    {
        $admin = $this->admin();
        $cust  = $this->api('post', 'demo/actor', null, ['role' => 'customer'])['demoToken'];

        // A place outside every area is refused.
        $out = $this->api('post', 'admin/map/places', $admin, ['name' => 'Tacloban Astrodome', 'kind' => 'landmark', 'lat' => self::TACLOBAN[0], 'lng' => self::TACLOBAN[1]]);
        $this->assertArrayHasKey('lat', $out['fields']);

        $new = $this->api('post', 'admin/map/places', $admin, ['name' => 'Tanauan Bus Terminal', 'kind' => 'landmark', 'address' => 'Real St, Tanauan', 'lat' => 11.1080, 'lng' => 125.0190, 'quick' => true, 'quickSort' => 0]);
        $this->assertSame(200, $new['status'], json_encode($new));
        $quick = $this->api('get', 'maps/config')['map']['quickPlaces'];
        $this->assertSame('Tanauan Bus Terminal', $quick[0]['name'], 'order 0 comes first');

        // Local search finds it; nothing outside the area is ever returned.
        $found = $this->api('get', 'maps/search?q=bus%20terminal&local=1', $cust)['places'];
        $this->assertSame('Tanauan Bus Terminal', $found[0]['name']);
        $this->db->table('map_places')->insert(['name' => 'Far Away Mall', 'kind' => 'landmark', 'address' => 'Manila', 'lat' => 14.6, 'lng' => 121.0, 'sort' => 999]);
        $this->assertSame([], $this->api('get', 'maps/search?q=far%20away&local=1', $cust)['places']);

        // Unstar / delete.
        $pid = $new['saved'];
        $this->assertTrue($this->api('put', "admin/map/places/{$pid}", $admin, ['quick' => false])['ok']);
        $this->assertNotContains('Tanauan Bus Terminal', array_column($this->api('get', 'maps/config')['map']['quickPlaces'], 'name'));
        $this->assertTrue($this->api('delete', "admin/map/places/{$pid}", $admin)['ok']);
        $this->assertSame(0, $this->db->table('map_places')->where('name', 'Tanauan Bus Terminal')->countAllResults());
    }

    public function testBookingsAndStorePinsFollowTheArea(): void
    {
        $cust = $this->api('post', 'demo/actor', null, ['role' => 'customer'])['demoToken'];
        $ride = ['pickup' => 'Tanauan Plaza', 'dropoff' => 'Tacloban', 'vehicle' => 'motorcycle', 'passengers' => 1, 'payment' => 'cash'];
        $far  = $this->api('post', 'bookings', $cust, ['service' => 'ride', 'data' => $ride + ['pickupLL' => self::TANAUAN, 'dropoffLL' => self::TACLOBAN]]);
        $this->assertSame(422, $far['status']);
        $this->assertArrayHasKey('dropoff', $far['fields']);

        $vendor = $this->api('post', 'demo/actor', null, ['role' => 'vendor', 'storeId' => 'S001'])['demoToken'];
        $loc    = $this->api('put', 'vendor/store/location', $vendor, ['lat' => self::TACLOBAN[0], 'lng' => self::TACLOBAN[1], 'city' => 'Tacloban']);
        $this->assertSame(422, $loc['status']);
        $this->assertArrayHasKey('lat', $loc['fields']);

        // Marketplace: a delivery pin outside the area cannot be quoted or ordered.
        $quote = $this->api('post', 'checkout/quote', $cust, ['lines' => [['id' => 'P0001', 'qty' => 1]], 'form' => ['address' => 'Tacloban City', 'addressLL' => self::TACLOBAN]]);
        $this->assertSame(422, $quote['status']);
    }
}
