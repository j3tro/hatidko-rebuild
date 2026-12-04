<?php

namespace App\Database\Seeds;

use App\Libraries\Reviews;
use CodeIgniter\Database\Seeder;

/**
 * php spark db:seed DatabaseSeeder
 *
 * Repeatable: every seeder inserts only missing rows (by public ID or email), so
 * running it again neither duplicates rows nor overwrites edits made since
 * (vendor prices/availability, passwords, bookings).
 */
class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        $this->call(CatalogSeeder::class);
        $this->call(AccountSeeder::class);
        $this->call(BookingHistorySeeder::class);
        $this->call(SimulatorSeeder::class);
        $this->call(MapSeeder::class);
        $this->call(AdminSeeder::class);

        // Keep the demo's made-up ratings/sold counts for reference, then show only
        // real numbers (from orders and customer reviews).
        if ($this->db->query("SHOW COLUMNS FROM products LIKE 'seed_rating'")->getResultArray()) {
            $this->db->query('UPDATE products SET seed_rating = rating, seed_sold = sold WHERE seed_rating IS NULL');
            $this->db->query('UPDATE stores SET seed_rating = rating, seed_reviews = reviews WHERE seed_rating IS NULL');
            $this->db->query("INSERT IGNORE INTO reviews (booking_id, customer_id, target_type, target_id, store_id, stars, is_hidden, created_ms, updated_ms)
                SELECT id, customer_id, 'driver', driver_id, NULL, rating, 0, COALESCE(completed_ms, updated_ms), COALESCE(completed_ms, updated_ms)
                FROM bookings WHERE rating IS NOT NULL AND driver_id IS NOT NULL");
            (new Reviews($this->db))->refreshAll();
        }
    }
}
