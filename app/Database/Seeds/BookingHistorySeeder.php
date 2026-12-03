<?php

namespace App\Database\Seeds;

use App\Libraries\BookingService;
use App\Libraries\DemoAccounts;
use App\Libraries\Pricing;
use CodeIgniter\Database\Seeder;

/**
 * The sample history the UI shows on first open (prototype seedHistory()):
 * RD-SEED1, PD-SEED2, PB-SEED3 (cancelled) for Juan; RD-SEED4, PD-SEED5,
 * MK-SEED6, MK-SEED7 for other customers, so driver earnings and vendor sales
 * are not empty. Times are relative to the first seed run; existing IDs are skipped.
 */
class BookingHistorySeeder extends Seeder
{
    private const DAY  = 86400000;
    private const HOUR = 3600000;

    public function run(): void
    {
        $now   = now_ms();
        $juan  = $this->uid(DemoAccounts::CUSTOMER['email']);
        $other = $this->uid(DemoAccounts::SEED_CUSTOMER['email']);

        $seed = [
            ['id' => 'RD-SEED1', 'service' => 'ride', 'status' => 'completed', 'at' => $now - self::DAY, 'customer' => $juan, 'driver' => 'D001', 'vehicle' => 'motorcycle', 'payment' => 'cash', 'total' => 64,
                'details' => ['customerName' => 'Juan D.', 'pickup' => 'SM North EDSA, Quezon City', 'dropoff' => 'Trinoma Mall, Quezon City', 'km' => 2.4]],
            ['id' => 'PD-SEED2', 'service' => 'padala', 'status' => 'completed', 'at' => $now - 3 * self::DAY, 'customer' => $juan, 'bot' => true, 'vehicle' => 'motorcycle', 'payment' => 'gcash', 'total' => 136,
                'details' => ['customerName' => 'Juan D.', 'pickup' => 'Kapitolyo, Pasig City', 'dropoff' => 'BGC, Taguig City', 'km' => 5.6,
                    'parcel' => ['description' => 'Documents in envelope', 'size' => 'small', 'weight' => 0.5, 'fragile' => false], 'recipient' => ['name' => 'Demo recipient']]],
            ['id' => 'PB-SEED3', 'service' => 'pabili', 'status' => 'cancelled', 'at' => $now - 6 * self::DAY, 'customer' => $juan, 'payment' => 'cash', 'total' => 406, 'budget' => 300,
                'details' => ['customerName' => 'Juan D.', 'pickup' => 'Puregold, Cubao', 'dropoff' => 'Tandang Sora, Quezon City', 'km' => 4.1,
                    'items' => ['Rice 5kg', 'Eggs (1 tray)', 'Cooking oil 1L'], 'charges' => ['delivery' => 76, 'service' => 30, 'budget' => 300, 'total' => 406]],
                'items' => [['name' => 'Rice 5kg', 'qty' => 1], ['name' => 'Eggs (1 tray)', 'qty' => 1], ['name' => 'Cooking oil 1L', 'qty' => 1]]],
            ['id' => 'RD-SEED4', 'service' => 'ride', 'status' => 'completed', 'at' => $now - 2 * self::HOUR, 'customer' => $other, 'driver' => 'D001', 'vehicle' => 'motorcycle', 'payment' => 'gcash', 'total' => 82,
                'details' => ['customerName' => 'Ana R.', 'pickup' => 'Cubao Expo, Quezon City', 'dropoff' => 'UP Diliman, Quezon City', 'km' => 4.2]],
            ['id' => 'PD-SEED5', 'service' => 'padala', 'status' => 'completed', 'at' => $now - self::DAY - self::HOUR, 'customer' => $other, 'driver' => 'D001', 'vehicle' => 'motorcycle', 'payment' => 'gcash', 'total' => 121,
                'details' => ['customerName' => 'Ben C.', 'pickup' => 'Ortigas Center, Pasig City', 'dropoff' => 'Eastwood City, Quezon City', 'km' => 6.1,
                    'parcel' => ['description' => 'Phone case', 'size' => 'small', 'weight' => 0.3, 'fragile' => false], 'recipient' => ['name' => 'Demo recipient']]],
            $this->order('MK-SEED6', $now - 4 * self::HOUR, [['P0001', 2], ['P0003', 1]], 'Malate, Manila', 'Rosa M.', $other, 'D001'),
            $this->order('MK-SEED7', $now - self::DAY - 2 * self::HOUR, [['P0002', 1]], 'Ermita, Manila', 'Leo T.', $other, null),
        ];

        $this->db->transStart();
        foreach ($seed as $b) {
            if ($this->db->table('bookings')->where('id', $b['id'])->countAllResults()) {
                continue; // repeatable: never overwrite an existing booking
            }
            $done    = $b['at'] + 1800000;
            $bot     = ! empty($b['bot']) || ($b['service'] === 'order' && $b['driver'] === null);
            $hasRide = $bot || ! empty($b['driver']);
            $earning = $b['status'] === 'completed' && $hasRide
                ? Pricing::driverEarning($b['details'] + ['service' => $b['service'], 'total' => $b['total']]) : null;

            $this->db->table('bookings')->insert([
                'id' => $b['id'], 'service' => $b['service'], 'status' => $b['status'], 'customer_id' => $b['customer'],
                'driver_id' => $b['driver'] ?? null, 'bot_driver' => $bot ? json_encode(BookingService::botRider($b['id'], $b['vehicle'] ?? null)) : null,
                'store_id' => $b['store'] ?? null, 'vehicle' => $b['vehicle'] ?? null, 'payment' => $b['payment'], 'total' => $b['total'],
                'budget' => $b['budget'] ?? null, 'earning' => $earning, 'prep_minutes' => $b['prep'] ?? null,
                'rating' => $b['status'] === 'completed' ? 5 : null, 'details' => json_encode($b['details'], JSON_UNESCAPED_UNICODE),
                'rev' => 0, 'dispatch_ms' => $b['at'], 'created_ms' => $b['at'], 'updated_ms' => $b['at'],
                'completed_ms' => $b['status'] === 'completed' ? $done : null,
            ]);
            $first = BookingService::FLOWS[$b['service']][0];
            $this->db->table('booking_events')->insertBatch([
                ['booking_id' => $b['id'], 'status' => $first, 'event' => 'status', 'actor_type' => 'customer', 'actor_ref' => 'C' . $b['customer'], 'note' => 'seed', 'at_ms' => $b['at']],
                ['booking_id' => $b['id'], 'status' => $b['status'], 'event' => 'status', 'actor_type' => 'system', 'actor_ref' => null, 'note' => 'seed', 'at_ms' => $done],
            ]);
            foreach (array_values($b['items'] ?? []) as $i => $it) {
                $this->db->table('booking_items')->insert(['booking_id' => $b['id'], 'sort' => $i] + $it);
            }
        }
        $this->db->transComplete();
    }

    /** Port of the prototype's seedOrder(): prices and store come from the seeded catalog. */
    private function order(string $id, int $at, array $items, string $dropoff, string $name, int $customer, ?string $driver): array
    {
        $lines = [];
        $store = null;
        foreach ($items as [$pid, $qty]) {
            $p = $this->db->table('products')->where('id', $pid)->get()->getRowArray();
            $store ??= $this->db->table('stores')->where('id', $p['store_id'])->get()->getRowArray();
            $lines[] = ['product_id' => $pid, 'name' => $p['name'], 'qty' => $qty, 'price' => (float) $p['price'], 'total' => (float) $p['price'] * $qty];
        }
        $subtotal = array_sum(array_column($lines, 'total'));
        $delivery = (float) $store['delivery_fee'];

        return [
            'id' => $id, 'service' => 'order', 'status' => 'completed', 'at' => $at, 'customer' => $customer, 'driver' => $driver,
            'store' => $store['id'], 'payment' => 'cash', 'total' => $subtotal + $delivery + 15, 'prep' => 15,
            'details' => [
                'customerName' => $name, 'vendorNames' => [$store['name']], 'subtotal' => Pricing::num($subtotal),
                'pickup' => $store['name'] . ', ' . $store['area'], 'dropoff' => $dropoff, 'delivery' => Pricing::num($delivery), 'service_fee' => 15,
            ],
            'items' => $lines,
        ];
    }

    private function uid(string $email): int
    {
        return (int) $this->db->table('users')->select('id')->where('email', $email)->get()->getRow()->id;
    }
}
