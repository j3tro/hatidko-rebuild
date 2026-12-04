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
 * Admin console: driver credit and service charges, top-up review, roles and
 * permissions, and the admin safety rules. Runs on `hatidko_rebuild_test`
 * (fresh migrate + DatabaseSeeder per test).
 *
 * @internal
 */
final class AdminApiTest extends CIUnitTestCase
{
    use DatabaseTestTrait;
    use FeatureTestTrait;

    protected $migrate     = true;
    protected $migrateOnce = false;
    protected $refresh     = true;
    protected $namespace   = 'App';
    protected $seed        = DatabaseSeeder::class;

    private const RIDE = ['pickup' => 'Cubao Expo, Quezon City', 'dropoff' => 'UP Diliman, Quezon City', 'vehicle' => 'motorcycle', 'passengers' => 1, 'payment' => 'cash'];

    protected function setUp(): void
    {
        parent::setUp();
        Permissions::flush();
        Settings::flush();
    }

    /* ---------------- helpers ---------------- */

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

    private function token(string $role, ?string $driverId = null): string
    {
        $r = $this->api('post', 'demo/actor', null, array_filter(['role' => $role, 'driverId' => $driverId]));
        $this->assertTrue($r['ok'] ?? false, json_encode($r));

        return $r['demoToken'];
    }

    /** A demo identity for any account (non-demo accounts are flagged demo for the test). */
    private function as(int $userId): string
    {
        $this->db->table('users')->where('id', $userId)->update(['is_demo' => 1]);
        $issued = (new Auth($this->db))->issueDemoToken($userId);
        $this->assertNotNull($issued, "token for user {$userId}");

        return $issued[0];
    }

    private function userId(string $email): int
    {
        return (int) $this->db->table('users')->where('email', $email)->get()->getRow()->id;
    }

    private function admin(): string
    {
        return $this->as($this->userId('admin@hatidko.test'));
    }

    private function credit(string $driverId): float
    {
        return (float) $this->db->table('driver_credit_transactions')->selectSum('amount', 'a')
            ->where(['driver_id' => $driverId, 'status' => 'Approved'])->get()->getRow()->a;
    }

    private function bookRide(string $customer): string
    {
        $r = $this->api('post', 'bookings', $customer, ['service' => 'ride', 'data' => self::RIDE]);
        $this->assertSame(201, $r['status'], json_encode($r));

        return $r['booking']['id'];
    }

    private function completeRide(string $driver, string $id): void
    {
        foreach (['arrived', 'in_progress', 'completed'] as $step) {
            $r = $this->api('post', "driver/jobs/{$id}/advance", $driver);
            $this->assertTrue($r['ok'] ?? false, "advance to {$step}: " . json_encode($r));
        }
    }

    /* ---------------- driver credit ---------------- */

    public function testServiceChargeIsDeductedFromDriverCreditWhenAJobIsCompleted(): void
    {
        $pedro = $this->token('driver', 'D001');
        $this->assertTrue($this->api('post', 'driver/online', $pedro, ['online' => true])['ok']);
        $this->assertEqualsWithDelta(500.0, $this->credit('D001'), 0.001, 'seeded opening credit');

        $id = $this->bookRide($this->token('customer'));
        $this->assertTrue($this->api('post', "driver/jobs/{$id}/accept", $pedro)['ok']);
        $this->assertEqualsWithDelta(500.0, $this->credit('D001'), 0.001, 'nothing is charged on accept');
        $this->completeRide($pedro, $id);

        $b      = $this->db->table('bookings')->where('id', $id)->get()->getRowArray();
        $charge = round((float) $b['total'] * 0.20, 2);
        $this->assertEqualsWithDelta($charge, (float) $b['service_charge'], 0.001);
        $this->assertEqualsWithDelta((float) $b['total'] - $charge, (float) $b['earning'], 0.001);
        $this->assertEqualsWithDelta(500 - $charge, $this->credit('D001'), 0.001);

        $row = $this->db->table('driver_credit_transactions')->where(['booking_id' => $id, 'type' => 'charge'])->get()->getResultArray();
        $this->assertCount(1, $row);
        $this->assertEqualsWithDelta(-$charge, (float) $row[0]['amount'], 0.001);

        // The driver app sees the movement; a finished job cannot be charged twice.
        $state = $this->api('get', 'driver/credit', $pedro)['credit'];
        $this->assertSame('charge', $state['logs'][0]['type']);
        $this->assertFalse($this->api('post', "driver/jobs/{$id}/advance", $pedro)['ok']);
        $this->assertCount(1, $this->db->table('driver_credit_transactions')->where(['booking_id' => $id, 'type' => 'charge'])->get()->getResultArray());
    }

    public function testAdminChargePercentageAppliesToTheNextJob(): void
    {
        $admin = $this->admin();
        $r     = $this->api('put', 'admin/settings', $admin, ['driver_service_charge_pct' => 12.5]);
        $this->assertTrue($r['ok'], json_encode($r));
        $this->assertSame(422, $this->api('put', 'admin/settings', $admin, ['driver_service_charge_pct' => 80])['status']);

        $pedro = $this->token('driver', 'D001');
        $this->api('post', 'driver/online', $pedro, ['online' => true]);
        $id = $this->bookRide($this->token('customer'));
        $this->assertTrue($this->api('post', "driver/jobs/{$id}/accept", $pedro)['ok']);
        $this->completeRide($pedro, $id);
        $total = (float) $this->db->table('bookings')->where('id', $id)->get()->getRow()->total;
        $this->assertEqualsWithDelta(500 - round($total * 0.125, 2), $this->credit('D001'), 0.001);
        $this->assertNotEmpty($this->db->table('admin_audit')->where('action', 'settings.update')->get()->getResultArray());
    }

    public function testDriverNeedsEnoughCreditToAcceptAndAdminCanLoadIt(): void
    {
        $admin  = $this->admin();
        $pedroU = $this->userId('driver@hatidko.test');
        $r      = $this->api('post', "admin/accounts/{$pedroU}/credit", $admin, ['amount' => -470, 'note' => 'Test: low balance']);
        $this->assertTrue($r['ok'], json_encode($r));
        $this->assertEqualsWithDelta(30.0, $this->credit('D001'), 0.001);

        $pedro = $this->token('driver', 'D001');
        $this->api('post', 'driver/online', $pedro, ['online' => true]);
        $id = $this->bookRide($this->token('customer'));
        $r  = $this->api('post', "driver/jobs/{$id}/accept", $pedro);
        $this->assertSame(409, $r['status']);
        $this->assertSame('credit', $r['reason'] ?? null);
        $this->assertStringContainsString('Top up', $r['error']);

        $this->assertSame(422, $this->api('post', "admin/accounts/{$pedroU}/credit", $admin, ['amount' => 100, 'note' => ''])['status'], 'a note is required');
        $this->assertTrue($this->api('post', "admin/accounts/{$pedroU}/credit", $admin, ['amount' => 200, 'note' => 'Cash load at the office'])['ok']);
        $this->assertTrue($this->api('post', "driver/jobs/{$id}/accept", $pedro)['ok']);
    }

    /* ---------------- top-ups ---------------- */

    public function testTopUpsWaitForAdminReview(): void
    {
        $admin = $this->admin();
        $juan  = $this->token('customer');
        $pedro = $this->token('driver', 'D001');
        $start = $this->api('get', 'wallet', $juan)['wallet']['balance'];

        $w = $this->api('post', 'wallet/topup', $juan, ['amount' => 300, 'reference' => '1234567890123']);
        $this->assertTrue($w['ok'], json_encode($w));
        $this->assertFalse($w['autoApprove']);
        $this->assertSame(422, $this->api('post', 'wallet/topup', $juan, ['amount' => 300, 'reference' => '1234567890123'])['status'], 'a reference is used once');
        $c = $this->api('post', 'driver/credit/topup', $pedro, ['amount' => 250, 'reference' => '9876543210987']);
        $this->assertTrue($c['ok'], json_encode($c));
        $this->assertEqualsWithDelta(500.0, $this->credit('D001'), 0.001, 'pending top-ups add nothing');

        // Still pending after the old 3-second auto-approval window.
        $this->db->table('wallet_transactions')->where('type', 'topup')->update(['created_ms' => now_ms() - 60000]);
        $this->assertSame($start, $this->api('get', 'wallet', $juan)['wallet']['balance']);

        $queue = $this->api('get', 'admin/topups', $admin);
        $this->assertSame(['wallet' => 1, 'credit' => 1], $queue['pending']);
        $byKind = array_column($queue['list'], null, 'kind');

        $ok = $this->api('post', "admin/topups/wallet/{$byKind['wallet']['id']}/approve", $admin);
        $this->assertTrue($ok['ok'], json_encode($ok));
        $this->assertEquals($start + 300, $this->api('get', 'wallet', $juan)['wallet']['balance']);
        $this->assertSame(409, $this->api('post', "admin/topups/wallet/{$byKind['wallet']['id']}/approve", $admin)['status'], 'reviewed once');

        $this->assertSame(422, $this->api('post', "admin/topups/credit/{$byKind['credit']['id']}/reject", $admin)['status'], 'rejecting needs a reason');
        $this->assertTrue($this->api('post', "admin/topups/credit/{$byKind['credit']['id']}/reject", $admin, ['note' => 'Reference not found in GCash'])['ok']);
        $this->assertEqualsWithDelta(500.0, $this->credit('D001'), 0.001);
        $log = $this->api('get', 'driver/credit', $pedro)['credit']['logs'][0];
        $this->assertSame(['topup', 'Rejected', 'Reference not found in GCash'], [$log['type'], $log['status'], $log['note']]);

        // Customer wallet adjustments by an admin, with a note; never below zero.
        $juanU = $this->userId('demo@hatidko.test');
        $this->assertTrue($this->api('post', "admin/accounts/{$juanU}/wallet", $admin, ['amount' => 50, 'note' => 'Refund for late delivery'])['ok']);
        $this->assertSame(422, $this->api('post', "admin/accounts/{$juanU}/wallet", $admin, ['amount' => -99999, 'note' => 'Too much'])['status']);
    }

    /* ---------------- roles & permissions ---------------- */

    public function testRolesLimitWhatAccountsCanDo(): void
    {
        $admin = $this->admin();
        $r     = $this->api('post', 'admin/roles', $admin, ['type' => 'driver', 'label' => 'Deliveries only', 'permissions' => ['job.padala', 'job.order', 'credit.topup', 'not.a.permission']]);
        $this->assertTrue($r['ok'], json_encode($r));
        $key  = $r['key'];
        $role = array_column($r['roles'], null, 'key')[$key];
        $this->assertSame(['job.padala', 'job.order', 'credit.topup'], $role['permissions'], 'unknown permissions are dropped');

        $pedroU = $this->userId('driver@hatidko.test');
        $this->assertTrue($this->api('post', "admin/accounts/{$pedroU}", $admin, ['roleKey' => $key])['ok']);

        $pedro = $this->token('driver', 'D001');
        $this->api('post', 'driver/online', $pedro, ['online' => true]);
        $id = $this->bookRide($this->token('customer'));
        $this->assertNotContains($id, array_column($this->api('get', 'driver/jobs', $pedro)['bookings'], 'id'), 'ride jobs are not offered');
        $r = $this->api('post', "driver/jobs/{$id}/accept", $pedro);
        $this->assertSame(403, $r['status']);
        $this->assertSame('permission', $r['reason'] ?? null);
        $this->assertSame(403, $this->api('post', 'driver/withdraw', $pedro, ['amount' => 100])['status']);

        // A customer role without rides; deleting the role restores the default.
        $c = $this->api('post', 'admin/roles', $admin, ['type' => 'customer', 'label' => 'Marketplace only', 'permissions' => ['market.order']]);
        $juanU = $this->userId('demo@hatidko.test');
        $this->assertTrue($this->api('post', "admin/accounts/{$juanU}", $admin, ['roleKey' => $c['key']])['ok']);
        $juan = $this->token('customer');
        $this->assertSame(403, $this->api('post', 'bookings', $juan, ['service' => 'ride', 'data' => self::RIDE])['status']);
        $this->assertSame(403, $this->api('post', 'wallet/topup', $juan, ['amount' => 100, 'reference' => '1111111111111'])['status']);
        $this->assertTrue($this->api('delete', 'admin/roles/' . $c['key'], $admin)['ok']);
        $this->bookRide($juan);

        // Store staff: orders yes, menu no.
        $carmenU = $this->userId('vendor@hatidko.test');
        $this->assertTrue($this->api('post', "admin/accounts/{$carmenU}", $admin, ['roleKey' => 'vendor_staff'])['ok']);
        $carmen = $this->as($carmenU);
        $this->assertSame(403, $this->api('post', 'vendor/products', $carmen, ['name' => 'Test', 'price' => 10, 'category' => 'grill'])['status']);
        $this->assertSame(409, $this->api('delete', 'admin/roles/vendor_staff', $admin)['status'], 'built-in roles stay');
    }

    /* ---------------- accounts & safety ---------------- */

    public function testAdminManagesAccountsAndTypes(): void
    {
        $admin = $this->admin();
        $r     = $this->api('post', 'admin/accounts', $admin, ['type' => 'customer', 'firstName' => 'Rosa', 'lastName' => 'Diaz', 'email' => 'rosa@hatidko.test', 'password' => 'Rosa12345']);
        $this->assertTrue($r['ok'], json_encode($r));
        $id = $r['account']['id'];
        $this->assertSame(422, $this->api('post', 'admin/accounts', $admin, ['type' => 'customer', 'firstName' => 'Dup', 'lastName' => 'Dup', 'email' => 'rosa@hatidko.test', 'password' => 'Rosa12345'])['status']);

        // Customer → driver needs vehicle details, then gets a driver profile.
        $this->assertSame(422, $this->api('post', "admin/accounts/{$id}", $admin, ['type' => 'driver'])['status']);
        $r = $this->api('post', "admin/accounts/{$id}", $admin, ['type' => 'driver', 'driver' => ['vehicle' => 'tricycle', 'model' => 'Honda TMX', 'color' => 'Blue', 'plate' => 'abc 123']]);
        $this->assertTrue($r['ok'], json_encode($r));
        $this->assertSame('driver', $r['account']['type']);
        $this->assertSame('ABC 123', $r['account']['driver']['plate']);
        $this->assertSame('D006', $r['account']['driver']['id']);

        $rosa = $this->as($id);
        $this->assertSame('driver', $this->api('get', 'auth/me', $rosa)['session']['role']);

        // Suspension needs a reason and signs the account out.
        $this->assertSame(422, $this->api('post', "admin/accounts/{$id}", $admin, ['status' => 'suspended'])['status']);
        $this->assertTrue($this->api('post', "admin/accounts/{$id}", $admin, ['status' => 'suspended', 'statusNote' => 'Expired licence'])['ok']);
        $this->assertNull($this->api('get', 'auth/me', $rosa)['session'] ?? null);
        $this->assertSame(401, $this->api('post', 'auth/signin', null, ['contact' => 'rosa@hatidko.test', 'password' => 'Rosa12345', 'role' => 'driver'])['status']);

        $list = $this->api('get', 'admin/accounts?type=driver&status=suspended', $admin);
        $this->assertSame([$id], array_column($list['list'], 'id'));
        $this->assertGreaterThanOrEqual(3, count($this->api('get', "admin/accounts/{$id}", $admin)['account']['audit']));
    }

    public function testAdminSafetyRules(): void
    {
        $super  = $this->admin();
        $superU = $this->userId('admin@hatidko.test');
        $this->assertSame(409, $this->api('post', "admin/accounts/{$superU}", $super, ['status' => 'suspended', 'statusNote' => 'self'])['status'], 'no self-suspension');

        // A support admin cannot create admins, review money or change settings.
        $r = $this->api('post', 'admin/accounts', $super, ['type' => 'admin', 'roleKey' => 'admin_support', 'firstName' => 'Sam', 'lastName' => 'Support', 'email' => 'sam@hatidko.test', 'password' => 'Sam123456']);
        $this->assertTrue($r['ok'], json_encode($r));
        $sam = $this->as($r['account']['id']);
        $this->assertSame(200, $this->api('get', 'admin/accounts?type=customer', $sam)['status']);
        $this->assertSame(403, $this->api('post', 'admin/accounts', $sam, ['type' => 'admin', 'firstName' => 'Eve', 'lastName' => 'Evil', 'email' => 'eve@hatidko.test', 'password' => 'Eve123456'])['status']);
        $this->assertSame(403, $this->api('post', "admin/accounts/{$superU}", $sam, ['status' => 'suspended', 'statusNote' => 'take over'])['status']);
        $this->assertSame(403, $this->api('get', 'admin/topups', $sam)['status']);
        $this->assertSame(403, $this->api('put', 'admin/settings', $sam, ['driver_min_credit' => 0])['status']);
        $this->assertSame(403, $this->api('post', 'admin/roles/admin_support', $sam, ['permissions' => ['roles.manage']])['status']);

        // Non-admins get nothing.
        $this->assertSame(403, $this->api('get', 'admin/overview', $this->token('customer'))['status']);
        $this->assertSame(401, $this->api('get', 'admin/overview')['status']);

        // The super admin role cannot be reduced; the last super admin cannot be demoted.
        $this->api('post', 'admin/roles/admin', $super, ['permissions' => ['accounts.view']]);
        $this->assertCount(count(Permissions::CATALOG['admin']), array_column($this->api('get', 'admin/roles', $super)['roles'], null, 'key')['admin']['permissions']);
        $b = $this->api('post', 'admin/accounts', $super, ['type' => 'admin', 'firstName' => 'Bea', 'lastName' => 'Boss', 'email' => 'bea@hatidko.test', 'password' => 'Bea123456']);
        $bea = $this->as($b['account']['id']);
        $this->assertTrue($this->api('post', "admin/accounts/{$superU}", $bea, ['status' => 'suspended', 'statusNote' => 'Left the company'])['ok']);
        $this->assertSame(401, $this->api('get', 'admin/overview', $super)['status'], 'suspended admin is signed out');
        $this->assertSame(409, $this->api('post', 'admin/accounts/' . $b['account']['id'], $bea, ['roleKey' => 'admin_support'])['status']);
    }
}
