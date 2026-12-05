<?php

namespace Tests\Feature;

use App\Database\Seeds\DatabaseSeeder;
use App\Libraries\Auth;
use App\Libraries\Permissions;
use App\Libraries\Settings;
use App\Libraries\Simulator;
use CodeIgniter\Test\CIUnitTestCase;
use CodeIgniter\Test\DatabaseTestTrait;
use CodeIgniter\Test\FeatureTestTrait;

/**
 * Admin simulator (works on the live site): pane sign-ins opened by an admin,
 * bots limited to test accounts' bookings, "Clear test bookings", and the
 * Test account flag. Most tests run with demo mode OFF, as on hatidko.store.
 *
 * @internal
 */
final class AdminSimulatorApiTest extends CIUnitTestCase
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

    protected function tearDown(): void
    {
        config('Hatidko')->demoMode = true;
        parent::tearDown();
    }

    /* ---------------- helpers ---------------- */

    private function live(): void
    {
        config('Hatidko')->demoMode = false;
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

    private function userId(string $email): int
    {
        return (int) $this->db->table('users')->where('email', $email)->get()->getRow()->id;
    }

    /** The admin's own sign-in (an admin-issued token stands in for the cookie session). */
    private function admin(string $email = 'admin@hatidko.test'): string
    {
        $auth  = new Auth($this->db);
        $actor = $auth->loadActor($this->userId($email), null, 'session');
        $token = bin2hex(random_bytes(24));
        $this->db->table('demo_actor_tokens')->insert([
            'token_hash' => hash('sha256', $token), 'user_id' => $actor->userId, 'role' => 'admin',
            'store_id' => null, 'issued_by' => $actor->userId, 'created_ms' => now_ms(), 'last_used_ms' => now_ms(),
        ]);

        return $token;
    }

    private function pane(string $admin, int $userId, ?string $storeId = null): string
    {
        $r = $this->api('post', 'admin/sim/pane', $admin, array_filter(['userId' => $userId, 'storeId' => $storeId]));
        $this->assertTrue($r['ok'] ?? false, json_encode($r));

        return $r['token'];
    }

    private function markTest(int ...$ids): void
    {
        $this->db->table('users')->whereIn('id', $ids)->update(['is_test' => 1]);
    }

    private function driverUser(string $driverId): int
    {
        return (int) $this->db->table('drivers')->where('id', $driverId)->get()->getRow()->user_id;
    }

    private function tick(): int
    {
        $this->db->table('sim_settings')->where('id', 1)->update(['last_tick_ms' => 0]);

        return (new Simulator($this->db))->tick();
    }

    /* ---------------- panes ---------------- */

    public function testAdminOpensAnyAccountInAPaneOnTheLiveSite(): void
    {
        $this->live();
        $admin    = $this->admin();
        $customer = $this->userId('demo@hatidko.test');

        // ordinary demo sign-ins are off on the live site
        $this->assertSame(404, $this->api('post', 'demo/actor', null, ['role' => 'customer'])['status']);

        $tok = $this->pane($admin, $customer);
        $me  = $this->api('get', 'sync', $tok);
        $this->assertSame('customer', $me['session']['role']);
        $this->assertSame('Juan', $me['session']['firstName']);
        $this->assertSame(1, $this->db->table('admin_audit')->where('action', 'sim.open')->where('target_id', (string) $customer)->countAllResults());

        // a vendor pane gets the chosen store; a store they do not manage is refused
        $vendor = $this->userId('vendor@hatidko.test');
        $store  = $this->db->table('vendor_stores')->where('user_id', $vendor)->orderBy('store_id', 'DESC')->get(1)->getRow()->store_id;
        $this->assertSame($store, $this->api('get', 'sync', $this->pane($admin, $vendor, $store))['session']['storeId']);
        $notMine = $this->db->table('stores')->whereNotIn('id', array_column($this->db->table('vendor_stores')->where('user_id', $vendor)->get()->getResultArray(), 'store_id'))->get(1)->getRow();
        if ($notMine) {
            $this->assertSame(422, $this->api('post', 'admin/sim/pane', $admin, ['userId' => $vendor, 'storeId' => $notMine->id])['status']);
        }

        // admins cannot be opened in a pane
        $this->assertSame(422, $this->api('post', 'admin/sim/pane', $admin, ['userId' => $this->userId('admin@hatidko.test')])['status']);
    }

    public function testPaneSignOutAndSignInNeverTouchTheAdminSession(): void
    {
        $this->live();
        $admin = $this->admin();
        $tok   = $this->pane($admin, $this->userId('demo@hatidko.test'));

        // "signed-out" (any non-token value) is a guest, never a fallback to the cookie session
        $this->assertNull($this->api('get', 'sync', 'signed-out')['session'] ?? null);

        // signing in or up from inside a pane is refused
        $r = $this->api('post', 'auth/signin', 'signed-out', ['contact' => 'demo@hatidko.test', 'password' => 'Demo1234', 'role' => 'customer', 'context' => 'demo']);
        $this->assertSame(409, $r['status']);
        $this->assertSame(409, $this->api('post', 'auth/signup', 'signed-out', ['role' => 'customer', 'context' => 'demo'])['status']);

        // pane sign-out revokes only that pane
        $this->assertTrue($this->api('post', 'auth/signout', $tok)['ok']);
        $this->assertNull($this->api('get', 'sync', $tok)['session'] ?? null);
        $this->assertSame('admin', $this->api('get', 'sync', $admin)['session']['role']);
    }

    public function testOrdinaryDemoTokensDoNotWorkOnTheLiveSite(): void
    {
        [$token] = (new Auth($this->db))->issueDemoToken($this->userId('demo@hatidko.test'));
        $this->assertSame('customer', $this->api('get', 'sync', $token)['session']['role']);
        $this->live();
        $this->assertNull($this->api('get', 'sync', $token)['session'] ?? null);
    }

    public function testSimulatorNeedsThePermission(): void
    {
        $this->live();
        $super = $this->admin();
        // a Support admin (no simulator.use)
        $made = $this->api('post', 'admin/accounts', $super, ['firstName' => 'Sam', 'lastName' => 'Support', 'email' => 'sam@example.com', 'password' => 'Secret123', 'type' => 'admin', 'roleKey' => 'admin_support']);
        $this->assertTrue($made['ok'], json_encode($made));
        $other   = (object) ['id' => $made['account']['id']];
        $support = $this->admin('sam@example.com');
        foreach ([['get', 'admin/sim'], ['put', 'admin/sim/settings'], ['post', 'admin/sim/pane'], ['post', 'admin/sim/clear']] as [$m, $path]) {
            $this->assertSame(403, $this->api($m, $path, $support, ['userId' => 1])['status'], $path);
        }

        // a pane stops working (within a minute) when its admin loses the permission
        $paneTok = $this->pane($super, $this->userId('demo@hatidko.test'));
        $this->db->table('demo_actor_tokens')->where('token_hash', hash('sha256', $paneTok))->update(['issued_by' => $other->id, 'last_used_ms' => now_ms() - 120000]);
        $this->assertNull($this->api('get', 'sync', $paneTok)['session'] ?? null);
    }

    /* ---------------- bots and clearing ---------------- */

    public function testBotsOnlyMoveTestCustomersBookingsOnTheLiveSite(): void
    {
        $this->live();
        $admin = $this->admin();
        $this->assertTrue($this->api('put', 'admin/sim/settings', $admin, ['autoDriver' => true, 'noRiderSec' => 0])['ok']);
        $this->assertSame(1, $this->db->table('admin_audit')->where('action', 'sim.settings')->countAllResults());

        $realId = $this->userId('demo@hatidko.test');
        $testId = (int) $this->db->table('users')->where('role', 'customer')->where('id !=', $realId)->get(1)->getRow()->id;
        $this->markTest($testId);

        $real = $this->api('post', 'bookings', $this->pane($admin, $realId), ['service' => 'ride', 'data' => self::RIDE]);
        $test = $this->api('post', 'bookings', $testTok = $this->pane($admin, $testId), ['service' => 'ride', 'data' => self::RIDE]);
        $this->assertSame(201, $real['status'], json_encode($real));
        $this->assertSame(201, $test['status'], json_encode($test));

        // both bookings have waited long enough for a bot rider
        $this->db->table('bookings')->whereIn('id', [$real['booking']['id'], $test['booking']['id']])->update(['updated_ms' => now_ms() - 60000, 'dispatch_ms' => now_ms() - 60000]);
        $this->tick();
        $row = fn ($id) => $this->db->table('bookings')->where('id', $id)->get()->getRowArray();
        $this->assertNotNull($row($test['booking']['id'])['bot_driver'], 'a bot took the test booking');
        $this->assertNull($row($real['booking']['id'])['bot_driver'], 'bots never touch a real customer');
        $this->assertSame('pending', $row($real['booking']['id'])['status']);

        // the board marks which bookings are test bookings
        $board = $this->api('get', 'admin/sim?accounts=1', $admin);
        $flags = array_column($board['active'], 'test', 'id');
        $this->assertTrue($flags[$test['booking']['id']]);
        $this->assertFalse($flags[$real['booking']['id']]);
        $this->assertTrue($board['accounts']['customer'][0]['test'], 'test accounts are listed first');

        // "Skip ahead" works for the test customer only
        $this->assertNotSame(409, $this->api('post', 'bookings/' . $test['booking']['id'] . '/skip', $testTok)['status']);
        $this->assertSame(409, $this->api('post', 'bookings/' . $real['booking']['id'] . '/skip', $this->pane($admin, $realId))['status']);
    }

    public function testClearRemovesOnlyTestAccountsData(): void
    {
        $this->live();
        $admin = $this->admin();
        $this->assertSame(422, $this->api('post', 'admin/sim/clear', $admin)['status'], 'nothing is marked as test yet');

        $realId = $this->userId('demo@hatidko.test');
        $testId = (int) $this->db->table('users')->where('role', 'customer')->where('id !=', $realId)->get(1)->getRow()->id;
        $driver = 'D002';
        $this->markTest($testId, $this->driverUser($driver));
        $this->db->table('driver_credit_transactions')->insert(['driver_id' => $driver, 'type' => 'topup', 'amount' => 100, 'status' => 'Approved', 'created_ms' => now_ms()]);

        $realBookings = $this->db->table('bookings')->where('customer_id', $realId)->countAllResults();
        $r1 = $this->api('post', 'bookings', $this->pane($admin, $realId), ['service' => 'ride', 'data' => self::RIDE]);
        $r2 = $this->api('post', 'bookings', $this->pane($admin, $testId), ['service' => 'ride', 'data' => self::RIDE]);
        $this->assertSame(201, $r2['status'], json_encode($r2));
        $testBookings = $this->db->table('bookings')->where('customer_id', $testId)->countAllResults();
        $this->assertGreaterThan(0, $testBookings);

        $res = $this->api('post', 'admin/sim/clear', $admin);
        $this->assertTrue($res['ok'], json_encode($res));
        $this->assertSame($testBookings, $res['cleared']['bookings']);
        $this->assertSame(0, $this->db->table('bookings')->where('customer_id', $testId)->countAllResults());
        $this->assertSame(0, $this->db->table('booking_events')->where('booking_id', $r2['booking']['id'])->countAllResults());
        $this->assertSame($realBookings + 1, $this->db->table('bookings')->where('customer_id', $realId)->countAllResults(), 'real bookings stay');
        $this->assertSame(1, $this->db->table('bookings')->where('id', $r1['booking']['id'])->countAllResults());
        $this->assertSame(0, $this->db->table('driver_credit_transactions')->where('driver_id', $driver)->where('type !=', 'opening')->countAllResults());
        $this->assertSame(1, $this->db->table('admin_audit')->where('action', 'sim.clear')->countAllResults());
    }

    /* ---------------- test account flag ---------------- */

    public function testAdminMarksAccountsAsTest(): void
    {
        $this->live();
        $admin = $this->admin();
        $id    = $this->userId('demo@hatidko.test');
        $acc   = $this->api('get', "admin/accounts/{$id}", $admin)['account'];
        $this->assertFalse($acc['test']);

        $body = ['firstName' => $acc['firstName'], 'lastName' => $acc['lastName'], 'email' => $acc['email'], 'mobile' => $acc['mobile'] ?? '', 'type' => 'customer', 'roleKey' => $acc['roleKey'], 'status' => 'active', 'isTest' => true];
        $r    = $this->api('post', "admin/accounts/{$id}", $admin, $body);
        $this->assertTrue($r['ok'], json_encode($r));
        $this->assertTrue($this->api('get', "admin/accounts/{$id}", $admin)['account']['test']);
        $this->assertSame(1, $this->db->table('admin_audit')->like('detail', 'marked as test account')->countAllResults());

        $list = $this->api('get', 'admin/accounts?type=customer&test=1', $admin);
        $this->assertSame([$id], array_map('intval', array_column($list['list'], 'id')));

        // new accounts can be created as test accounts; admins never are
        $new = $this->api('post', 'admin/accounts', $admin, ['firstName' => 'Tess', 'lastName' => 'Tester', 'email' => 'tess@example.com', 'password' => 'Secret123', 'type' => 'driver', 'roleKey' => 'driver', 'isTest' => true,
            'driver' => ['vehicle' => 'motorcycle', 'model' => 'Honda Click', 'color' => 'Red', 'plate' => 'TST 1234']]);
        $this->assertTrue($new['ok'], json_encode($new));
        $this->assertTrue($new['account']['test']);
        $adm = $this->api('post', 'admin/accounts', $admin, ['firstName' => 'Ada', 'lastName' => 'Admin', 'email' => 'ada@example.com', 'password' => 'Secret123', 'type' => 'admin', 'roleKey' => 'admin_support', 'isTest' => true]);
        $this->assertTrue($adm['ok'], json_encode($adm));
        $this->assertFalse($adm['account']['test']);
    }
}
