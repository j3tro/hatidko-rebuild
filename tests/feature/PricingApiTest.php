<?php

namespace Tests\Feature;

use App\Database\Seeds\DatabaseSeeder;
use App\Libraries\Auth;
use App\Libraries\FareRates;
use App\Libraries\Permissions;
use App\Libraries\Pricing;
use App\Libraries\Settings;
use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\DatabaseTestTrait;
use CodeIgniter\Test\FeatureTestTrait;

/**
 * Admin Pricing & Fare Management: fare rates, peak pricing, minimum fares,
 * vehicles on/off, Pabili/Padala/Marketplace fees, store delivery fees, and the
 * price check on booking. Runs on `hatidko_rebuild_test`.
 *
 * @internal
 */
final class PricingApiTest extends CIUnitTestCase
{
    use DatabaseTestTrait;
    use FeatureTestTrait;

    protected $migrate     = true;
    protected $migrateOnce = false;
    protected $refresh     = true;
    protected $namespace   = 'App';
    protected $seed        = DatabaseSeeder::class;

    private const RIDE = ['pickup' => 'Cubao Expo, Quezon City', 'dropoff' => 'UP Diliman, Quezon City', 'vehicle' => 'motorcycle', 'passengers' => 1, 'payment' => 'cash'];

    private const CHECKOUT_FORM = ['address' => '12 Mabini St, Quezon City', 'phone' => '09171234567', 'payment' => 'cash'];

    protected function setUp(): void
    {
        parent::setUp();
        Permissions::flush();
        Settings::flush();
        FareRates::flush();
    }

    protected function tearDown(): void
    {
        FareRates::flush();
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

    private function token(string $role): string
    {
        return $this->api('post', 'demo/actor', null, ['role' => $role])['demoToken'];
    }

    private function customer(): string
    {
        $r = $this->api('post', 'demo/actor', null, ['role' => 'customer']);

        return $r['demoToken'];
    }

    /** Save a patch over the current rates as the super admin. */
    private function setRates(array $patch, ?string $admin = null): array
    {
        $rates = array_replace_recursive(FareRates::DEFAULTS, $this->api('get', 'admin/pricing', $admin ?? $this->admin())['rates'] ?? [], $patch);
        unset($rates['rev']);
        $r = $this->api('put', 'admin/pricing', $admin ?? $this->admin(), $rates);
        FareRates::flush();

        return $r;
    }

    public function testDefaultsMatchTheOriginalSampleFares(): void
    {
        $this->assertSame(['base' => 40, 'distance' => 50.0, 'total' => 90], Pricing::rideFare('motorcycle', 5));
        $this->assertSame(201, Pricing::padalaCharges('motorcycle', 10, 'medium', 5, true)['total']);
        $this->assertSame(['delivery' => 76, 'service' => 30, 'budget' => 0, 'total' => 106], Pricing::pabiliCharges(5, 0));
        $this->assertSame(15, Pricing::marketServiceFee());
        $this->assertSame(['delivery' => 49], Pricing::marketDelivery(1.5));
        $this->assertSame(['delivery' => 73], Pricing::marketDelivery(5));
    }

    public function testAdminChangesFaresAndOnlyNewBookingsUseThem(): void
    {
        $juan   = $this->customer();
        $before = $this->api('post', 'bookings', $juan, ['service' => 'ride', 'data' => self::RIDE]);
        $this->assertSame(201, $before['status'], json_encode($before));
        $km = (float) $before['booking']['km'];

        $r = $this->setRates(['vehicles' => ['motorcycle' => ['base' => 50, 'perKm' => 12]]]);
        $this->assertTrue($r['ok'] ?? false, json_encode($r));
        $this->assertSame(2, $r['changed'], 'two values changed');

        $after = $this->api('post', 'bookings', $juan, ['service' => 'ride', 'data' => self::RIDE]);
        $this->assertSame(201, $after['status'], json_encode($after));
        $this->assertEquals(Pricing::roundTo(50 + 12 * $km, 1), $after['booking']['total']);
        $this->assertEquals($before['booking']['total'], $this->db->table('bookings')->where('id', $before['booking']['id'])->get()->getRow()->total, 'old booking keeps its price');

        $audit = $this->db->table('admin_audit')->where('action', 'pricing.update')->get()->getRow();
        $this->assertNotNull($audit);
        $this->assertStringContainsString('vehicles.motorcycle.base 40 → 50', $audit->detail);
    }

    public function testSyncSendsRatesOnlyWhenTheAppsCopyIsOld(): void
    {
        $first = $this->api('get', 'sync?pricingRev=');
        $this->assertSame(40, $first['pricing']['vehicles']['motorcycle']['base']);
        $rev = (string) $first['pricing']['rev'];
        $this->assertNull($this->api('get', 'sync?pricingRev=' . $rev)['pricing']);

        $this->setRates(['market' => ['serviceFee' => 20]]);
        $next = $this->api('get', 'sync?pricingRev=' . $rev);
        $this->assertNotNull($next['pricing']);
        $this->assertSame(20, $next['pricing']['market']['serviceFee']);
    }

    public function testPeakMultiplierAndMinimumFare(): void
    {
        $r = $this->setRates(['surge' => ['multiplier' => 1.5, 'label' => 'Rainy day'], 'vehicles' => ['car' => ['minFare' => 250]]]);
        $this->assertTrue($r['ok'] ?? false, json_encode($r));

        $ride = Pricing::rideFare('motorcycle', 5); // 90 → 135
        $this->assertSame(45, $ride['surge']);
        $this->assertSame(135, $ride['total']);

        $car = Pricing::rideFare('car', 2); // 90 + 36 = 126, ×1.5 = 189, minimum 250
        $this->assertSame(63, $car['surge']);
        $this->assertSame(61, $car['minFare']);
        $this->assertSame(250, $car['total']);

        $pabili = Pricing::pabiliCharges(5, 100); // delivery 76 → +38 peak; service fee not multiplied
        $this->assertSame(38, $pabili['surge']);
        $this->assertSame(76 + 38 + 30 + 100, $pabili['total']);
        $this->assertEquals(76 + 38 + 30, Pricing::jobFare(['service' => 'pabili', 'charges' => $pabili]), 'driver service charge base includes the peak');

        $padala = Pricing::padalaCharges('motorcycle', 10, 'medium', 5, true); // 140 → +70; fees not multiplied
        $this->assertSame(70, $padala['surge']);
        $this->assertSame(140 + 70 + 25 + 16 + 20, $padala['total']);
    }

    public function testVehiclesCanBeTurnedOffAndRatesAreValidated(): void
    {
        $juan = $this->customer();
        $this->assertTrue($this->setRates(['vehicles' => ['tricycle' => ['ride' => false]]])['ok']);
        $r = $this->api('post', 'bookings', $juan, ['service' => 'ride', 'data' => ['vehicle' => 'tricycle'] + self::RIDE]);
        $this->assertSame(422, $r['status']);
        $this->assertArrayHasKey('vehicle', $r['fields']);

        $off = ['ride' => false];
        $r   = $this->setRates(['vehicles' => ['ebike' => $off, 'motorcycle' => $off, 'tricycle' => $off, 'car' => $off]]);
        $this->assertSame(422, $r['status']);
        $this->assertArrayHasKey('vehicles', $r['fields']);

        $r = $this->setRates(['vehicles' => ['car' => ['base' => -5]], 'surge' => ['multiplier' => 9], 'pabili' => ['maxItems' => 2.5]]);
        $this->assertSame(422, $r['status']);
        $this->assertSame(['vehicles.car.base', 'surge.multiplier', 'pabili.maxItems'], array_keys($r['fields']));

        // Tricycles never carry Padala, even if asked.
        $this->assertTrue($this->setRates(['vehicles' => ['tricycle' => ['padala' => true]]])['ok']);
        $this->assertFalse(FareRates::get()['vehicles']['tricycle']['padala']);

        $this->assertTrue($this->setRates(['pabili' => ['maxItems' => 2]])['ok']);
        $r = $this->api('post', 'bookings', $juan, ['service' => 'pabili', 'data' => [
            'pickup' => 'Robinsons Tanauan', 'dropoff' => 'Tanauan Plaza', 'payment' => 'cash',
            'itemsList' => [['name' => 'Rice', 'qty' => 1], ['name' => 'Eggs', 'qty' => 1], ['name' => 'Milk', 'qty' => 1]],
        ]]);
        $this->assertSame(422, $r['status']);
        $this->assertStringContainsString('up to 2 items', $r['fields']['items']);
    }

    public function testBookingIsRefusedWhenTheFareChangedAfterReview(): void
    {
        $juan  = $this->customer();
        $quote = Pricing::rideFare('motorcycle', Pricing::simulateRoute(self::RIDE['pickup'], self::RIDE['dropoff'])['km'])['total'];
        $this->setRates(['vehicles' => ['motorcycle' => ['base' => 60]]]);

        $r = $this->api('post', 'bookings', $juan, ['service' => 'ride', 'data' => self::RIDE + ['total' => $quote]]);
        $this->assertSame(409, $r['status'], json_encode($r));
        $this->assertSame('price_changed', $r['reason']);
        $this->assertEquals($quote + 20, $r['total']);
        $this->assertStringContainsString('updated its fares', $r['error']);

        $ok = $this->api('post', 'bookings', $juan, ['service' => 'ride', 'data' => self::RIDE + ['total' => $r['total']]]);
        $this->assertSame(201, $ok['status'], json_encode($ok));
    }

    public function testMarketplaceDeliveryIsPricedByDistanceAndPaidByTheCustomer(): void
    {
        $juan    = $this->customer();
        $store   = $this->db->table('stores')->where('id', 'S001')->get()->getRow();
        $other   = $this->db->table('products')->where('store_id !=', 'S001')->where('is_available', 1)->get()->getRow();
        $this->db->table('stores')->where('id', $other->store_id)->update(['is_open' => 1]);
        $this->db->table('stores')->where('id', 'S001')->update(['is_open' => 1]);
        $this->db->table('products')->where('id', 'P0001')->update(['is_available' => 1]);
        $pin     = [(float) $store->lat + 0.012, (float) $store->lng + 0.004];
        $form    = self::CHECKOUT_FORM + ['addressLL' => $pin];
        $lines   = [['id' => 'P0001', 'qty' => 1], ['id' => $other->id, 'qty' => 2]];

        // Quote: each store's delivery from the distance formula; service fee once.
        $q = $this->api('post', 'checkout/quote', $juan, ['lines' => $lines, 'form' => $form]);
        $this->assertTrue($q['ok'] ?? false, json_encode($q));
        $s1 = $q['quote']['stores']['S001'];
        $this->assertEquals(Pricing::marketDelivery($s1['km'])['delivery'], $s1['delivery']);
        $this->assertNotSame('simulated', $s1['routeSource'], 'both pins: road distance');
        $this->assertEquals(15, $s1['serviceFee']);
        $this->assertEquals(0, $q['quote']['stores'][$other->store_id]['serviceFee'], 'service fee only once');
        $this->assertEquals($q['quote']['subtotal'] + $q['quote']['delivery'] + 15, $q['quote']['total']);

        // A stale total is refused; the quoted total goes through and is what gets charged.
        $r = $this->api('post', 'checkout', $juan, ['lines' => $lines, 'form' => $form + ['quotedTotal' => $q['quote']['total'] - 10]]);
        $this->assertSame(409, $r['status'], json_encode($r));
        $this->assertSame('price_changed', $r['reason']);
        $r = $this->api('post', 'checkout', $juan, ['lines' => $lines, 'form' => $form + ['quotedTotal' => $q['quote']['total']]]);
        $this->assertTrue($r['ok'] ?? false, json_encode($r));
        $order = $this->db->table('bookings')->where(['service' => 'order', 'store_id' => 'S001'])->orderBy('created_ms', 'DESC')->get()->getRowArray();
        $d     = json_decode($order['details'], true);
        $this->assertEquals($s1['delivery'], $d['delivery']);
        $this->assertEquals($s1['km'], $d['km']);
        $this->assertEquals($d['subtotal'] + $d['delivery'] + 15, $order['total'], 'customer pays items + delivery + service fee');
        $this->assertEquals($d['delivery'], Pricing::jobFare(['service' => 'order'] + $d), 'rider fare = delivery fee');

        // Admin raises the per-km rate: the next quote uses it. Without a pin, the simulated distance is used.
        $this->assertTrue($this->setRates(['market' => ['deliveryBase' => 60, 'includedKm' => 1, 'perKm' => 10]])['ok']);
        $q2 = $this->api('post', 'checkout/quote', $juan, ['lines' => [['id' => 'P0001', 'qty' => 1]], 'form' => self::CHECKOUT_FORM]);
        $s  = $q2['quote']['stores']['S001'];
        $km = Pricing::simulateRoute($store->name . ', ' . $store->area, self::CHECKOUT_FORM['address'])['km'];
        $this->assertSame('simulated', $s['routeSource']);
        $this->assertEquals($km, $s['km']);
        $this->assertEquals(Pricing::roundTo(60 + 10 * max(0, $km - 1), 1), $s['delivery']);

        $this->assertSame(422, $this->api('post', 'checkout/quote', $juan, ['lines' => $lines, 'form' => ['address' => '']])['status'], 'needs an address');
        $this->assertSame(403, $this->api('post', 'checkout/quote', $this->token('driver'), ['lines' => $lines, 'form' => $form])['status']);
    }

    public function testOnlyAdminsWithThePricingPermissionCanChangeFares(): void
    {
        $support = (int) $this->db->table('users')->where('role', 'customer')->get()->getRow()->id;
        $this->db->table('users')->where('id', $support)->update(['role' => 'admin', 'role_key' => 'admin_support']);
        $token = $this->as($support);

        $this->assertTrue($this->api('get', 'admin/pricing', $token)['ok'] ?? false, 'support can view');
        $this->assertSame(403, $this->api('put', 'admin/pricing', $token, ['market' => ['serviceFee' => 1]])['status']);
        $this->assertSame(403, $this->api('get', 'admin/pricing', $this->customer())['status']);
        $this->assertContains('pricing.manage', Permissions::roles($this->db)['admin']['permissions'], 'super admin has it');
    }
}
