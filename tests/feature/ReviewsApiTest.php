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
 * Real ordered counts, customer reviews (rider + products), store and driver
 * averages, admin moderation, product badges (featured / new / popular).
 *
 * @internal
 */
final class ReviewsApiTest extends CIUnitTestCase
{
    use DatabaseTestTrait;
    use FeatureTestTrait;

    protected $migrate     = true;
    protected $migrateOnce = false;
    protected $refresh     = true;
    protected $namespace   = 'App';
    protected $seed        = DatabaseSeeder::class;

    protected function setUp(): void
    {
        parent::setUp();
        Permissions::flush();
        Settings::flush();
        ServiceArea::flush();
    }

    private function api(string $method, string $path, ?string $token = null, array $body = []): array
    {
        $req = $this->withHeaders(['X-HatidKo' => '1', Auth::DEMO_HEADER => $token ?? '']);
        if ($method !== 'get') {
            $req = $req->withBodyFormat('json');
        }
        $res  = $req->call($method, 'api/v1/' . $path, $body);
        $json = json_decode((string) $res->response()->getBody(), true) ?? [];
        Settings::flush();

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

    private function customer(): string
    {
        return $this->api('post', 'demo/actor', null, ['role' => 'customer'])['demoToken'];
    }

    /** Place an order for P0001 x qty (+ P0002 x1), return its id. */
    private function order(string $cust, int $qty = 2): string
    {
        $r = $this->api('post', 'checkout', $cust, ['lines' => [['id' => 'P0001', 'qty' => $qty], ['id' => 'P0002', 'qty' => 1]],
            'form' => ['address' => 'Tanauan Plaza', 'phone' => '09171234567', 'payment' => 'cash']]);
        $this->assertTrue($r['ok'] ?? false, json_encode($r));

        return $r['orders'][0]['id'];
    }

    private function complete(string $id, string $driver = 'D005'): void
    {
        $this->db->table('bookings')->where('id', $id)->update(['status' => 'completed', 'driver_id' => $driver, 'completed_ms' => now_ms()]);
    }

    private function product(string $id): object
    {
        return $this->db->table('products')->where('id', $id)->get()->getRow();
    }

    public function testCatalogShowsRealNumbersNotSeedNumbers(): void
    {
        $p = $this->product('P0001');
        $this->assertGreaterThan(0, (int) $p->seed_sold, 'seed kept for reference');
        $this->assertSame(0, (int) $p->rating_count);
        $this->assertSame('0.0', (string) $p->rating);
        $cat = $this->api('get', 'catalog');
        $one = array_values(array_filter($cat['products'], static fn ($x) => $x['id'] === 'P0001'))[0];
        $this->assertSame(0, $one['ratingCount']);
        $this->assertSame((int) $p->sold, $one['sold']);
        $this->assertSame(['popularMin' => 5, 'newDays' => 14], $cat['badges']);
        $this->assertArrayHasKey('featured', $one);
        $this->assertArrayHasKey('newUntil', $one);
    }

    public function testOrderedCountFollowsOrdersAndCancellations(): void
    {
        $before = (int) $this->product('P0001')->sold;
        $cust   = $this->customer();
        $id     = $this->order($cust, 3);
        $this->assertSame($before + 3, (int) $this->product('P0001')->sold);
        $this->assertTrue($this->api('post', "bookings/{$id}/cancel", $cust, ['reason' => 'Changed my mind'])['ok'] ?? false);
        $this->assertSame($before, (int) $this->product('P0001')->sold, 'cancelled orders do not count');
    }

    public function testCustomerReviewsRiderAndProducts(): void
    {
        $cust = $this->customer();
        $id   = $this->order($cust);
        $this->assertSame(409, $this->api('post', "bookings/{$id}/reviews", $cust, ['driver' => ['stars' => 5]])['status'], 'not completed yet');
        $this->complete($id);

        $bad = $this->api('post', "bookings/{$id}/reviews", $cust, ['products' => [['id' => 'P0300', 'stars' => 5], ['id' => 'P0001', 'stars' => 9]]]);
        $this->assertSame(422, $bad['status']);
        $this->assertSame(['products.P0300', 'products.P0001'], array_keys($bad['fields']));

        $r = $this->api('post', "bookings/{$id}/reviews", $cust, ['driver' => ['stars' => 4, 'comment' => 'Fast <b>rider</b>'],
            'products' => [['id' => 'P0001', 'stars' => 5, 'comment' => 'Masarap!'], ['id' => 'P0002', 'stars' => 3]]]);
        $this->assertSame(200, $r['status'], json_encode($r));
        $this->assertSame(4, $r['booking']['rating']);
        $this->assertSame('Fast rider', $r['booking']['reviews']['driver']['comment']);
        $this->assertSame(5, $r['booking']['reviews']['products']['P0001']['stars']);

        $this->assertSame('5.0', (string) $this->product('P0001')->rating);
        $this->assertSame(1, (int) $this->product('P0001')->rating_count);
        $store = $this->db->table('stores')->where('id', 'S001')->get()->getRow();
        $this->assertSame('4.0', (string) $store->rating, 'store = average of its product reviews (5 and 3)');
        $this->assertSame(2, (int) $store->reviews);

        // Sending again updates (no duplicates).
        $this->api('post', "bookings/{$id}/reviews", $cust, ['products' => [['id' => 'P0001', 'stars' => 2]]]);
        $this->assertSame(1, $this->db->table('reviews')->where(['booking_id' => $id, 'target_id' => 'P0001'])->countAllResults());
        $this->assertSame('2.0', (string) $this->product('P0001')->rating);

        // Driver average, shown on the rider card of bookings.
        $d = $this->db->table('drivers')->where('id', 'D005')->get()->getRow();
        $this->assertSame(1, (int) $d->rating_count);
        $this->assertEquals(4, $r['booking']['driver']['rating']);
        $this->assertSame(1, $r['booking']['driver']['ratingCount']);

        // Public product reviews.
        $pub = $this->api('get', 'products/P0002/reviews');
        $this->assertSame(1, $pub['count']);
        $this->assertSame(1, $pub['breakdown']['3']);
        $this->assertNull($pub['reviews'][0]['bookingId'], 'customers do not see booking ids');

        // Someone else cannot review this booking.
        $this->db->table('users')->insert(['role' => 'customer', 'role_key' => 'customer', 'first_name' => 'Other', 'last_name' => 'Customer', 'email' => 'other@hatidko.test', 'password_hash' => 'x', 'is_demo' => 1, 'status' => 'active']);
        $other = $this->as((int) $this->db->insertID());
        $this->assertSame(404, $this->api('post', "bookings/{$id}/reviews", $other, ['driver' => ['stars' => 1]])['status']);
        // The old rate endpoint still works and becomes a review.
        $this->assertSame(200, $this->api('post', "bookings/{$id}/rate", $cust, ['stars' => 5])['status']);
        $this->assertSame('5.00', (string) $this->db->table('drivers')->where('id', 'D005')->get()->getRow()->rating);
    }

    public function testAdminModeratesReviewsAndAveragesFollow(): void
    {
        $cust = $this->customer();
        $id   = $this->order($cust);
        $this->complete($id);
        $this->api('post', "bookings/{$id}/reviews", $cust, ['driver' => ['stars' => 1, 'comment' => 'rude'], 'products' => [['id' => 'P0001', 'stars' => 1, 'comment' => 'spam spam']]]);
        $rid = (int) $this->db->table('reviews')->where(['booking_id' => $id, 'target_id' => 'P0001'])->get()->getRow()->id;
        $a   = $this->admin();

        $this->assertArrayHasKey('reason', $this->api('put', "admin/reviews/{$rid}", $a, ['hidden' => true])['fields']);
        $this->assertTrue($this->api('put', "admin/reviews/{$rid}", $a, ['hidden' => true, 'reason' => 'Spam'])['ok']);
        $this->assertSame(0, (int) $this->product('P0001')->rating_count, 'hidden reviews do not count');
        $this->assertSame([], $this->api('get', 'products/P0001/reviews')['reviews']);
        $adminView = $this->api('get', 'admin/products/P0001', $a);
        $this->assertTrue($adminView['reviews'][0]['hidden']);
        $this->assertSame('Spam', $adminView['reviews'][0]['hiddenReason']);

        $this->assertTrue($this->api('put', "admin/reviews/{$rid}", $a, ['hidden' => false])['ok']);
        $this->assertSame(1, (int) $this->product('P0001')->rating_count);

        // Rider review: delete.
        $drv = $this->api('get', 'admin/reviews?type=driver&target=D005', $a);
        $this->assertSame(1, $drv['count']);
        $this->assertTrue($this->api('delete', 'admin/reviews/' . $drv['reviews'][0]['id'], $a)['ok']);
        $this->assertSame(0, (int) $this->db->table('drivers')->where('id', 'D005')->get()->getRow()->rating_count);
        $this->assertNull($this->db->table('bookings')->where('id', $id)->get()->getRow()->rating, 'the booking copy is cleared too');

        $actions = array_column($this->db->table('admin_audit')->like('action', 'review.', 'after')->orderBy('id')->get()->getResultArray(), 'action');
        $this->assertSame(['review.hide', 'review.show', 'review.delete'], $actions);
    }

    public function testBadgesFeaturedNewPopular(): void
    {
        $a = $this->admin();
        $r = $this->api('put', 'admin/products/P0010/badges', $a, ['featured' => true, 'featuredSort' => 2, 'newUntil' => date('Y-m-d', time() + 86400 * 5)]);
        $this->assertSame(200, $r['status'], json_encode($r));
        $this->assertTrue($r['product']['featured']);
        $this->assertGreaterThan(time() * 1000, $r['product']['newUntil']);
        $this->assertNotEmpty($r['changes']['products']['P0010']);
        $this->assertSame(422, $this->api('put', 'admin/products/P0010/badges', $a, ['newUntil' => '2020-01-01'])['status']);
        $this->assertNull($this->api('put', 'admin/products/P0010/badges', $a, ['newUntil' => ''])['product']['newUntil']);

        // A vendor's new product is "New" for the configured days.
        $this->assertTrue($this->api('put', 'admin/badge-rules', $a, ['popularMin' => 3, 'newDays' => 7])['ok'] ?? false);
        $this->assertSame(422, $this->api('put', 'admin/badge-rules', $a, ['popularMin' => 0])['status']);
        $vendor = $this->api('post', 'demo/actor', null, ['role' => 'vendor', 'storeId' => 'S001'])['demoToken'];
        $new    = $this->api('post', 'vendor/products', $vendor, ['name' => 'Bagong Ulam', 'price' => 80, 'category' => 'filipino']);
        $until  = strtotime((string) $this->product($new['id'])->new_until);
        $this->assertEqualsWithDelta(time() + 7 * 86400, $until, 120);
        $this->assertSame(3, $this->api('get', 'catalog')['badges']['popularMin']);

        // Featured stores.
        $this->assertTrue($this->api('post', 'admin/stores/S003/featured', $a, ['featured' => true])['ok']);
        $this->assertSame('1', (string) $this->db->table('stores')->where('id', 'S003')->get()->getRow()->is_featured);

        // Only store managers; vendors and customers never.
        $this->db->table('users')->insert(['role' => 'admin', 'role_key' => 'admin_support', 'first_name' => 'Sam', 'last_name' => 'Support', 'email' => 'support@hatidko.test', 'password_hash' => 'x', 'is_demo' => 1, 'status' => 'active']);
        $support = $this->as((int) $this->db->insertID());
        $this->assertSame(200, $this->api('get', 'admin/products', $support)['status']);
        $this->assertSame(403, $this->api('put', 'admin/products/P0010/badges', $support, ['featured' => true])['status']);
        $this->assertSame(403, $this->api('get', 'admin/products', $vendor)['status']);
    }
}
