<?php

namespace App\Database\Seeds;

use CodeIgniter\Database\Seeder;

/** Simulator defaults (bots on, legacy 90-second no-rider timeout) and the sync counter. */
class SimulatorSeeder extends Seeder
{
    public function run(): void
    {
        $this->db->table('sim_settings')->ignore(true)->insert(['id' => 1, 'auto_driver' => 1, 'auto_vendor' => 1, 'no_rider_sec' => 90, 'last_tick_ms' => 0]);
        $this->db->table('sync_state')->ignore(true)->insert(['k' => 'rev', 'v' => 1]);
    }
}
