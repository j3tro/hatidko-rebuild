<?php

namespace App\Database\Seeds;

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
    }
}
