<?php

namespace App\Database\Seeds;

use App\Libraries\DemoAccounts;
use App\Libraries\DriverCredit;
use App\Libraries\Permissions;
use App\Libraries\Settings;
use CodeIgniter\Database\Seeder;

/**
 * Admin console data: built-in roles, default settings, the demo super admin,
 * and opening credit for the demo drivers so they can accept jobs right away.
 * Repeatable: existing rows are left untouched.
 */
class AdminSeeder extends Seeder
{
    public const DEMO_DRIVER_CREDIT = 500;

    public function run(): void
    {
        $now = date('Y-m-d H:i:s');
        $this->db->transStart();

        foreach (Permissions::SYSTEM_ROLES as $key => $r) {
            $this->db->table('roles')->ignore(true)->insert([
                'key' => $key, 'label' => $r['label'], 'account_type' => $r['type'], 'description' => $r['description'],
                'permissions' => json_encode($r['permissions']), 'is_system' => 1, 'created_at' => $now, 'updated_at' => $now,
            ]);
        }
        foreach (Settings::DEFAULTS as $key => $value) {
            $this->db->table('app_settings')->ignore(true)->insert(['key' => $key, 'value' => (string) $value, 'updated_at' => $now]);
        }

        $a = DemoAccounts::ADMIN;
        if (! $this->db->table('users')->where('email', $a['email'])->countAllResults()) {
            $this->db->table('users')->insert([
                'role' => 'admin', 'role_key' => Permissions::SUPER_ROLE, 'first_name' => $a['first_name'], 'last_name' => $a['last_name'], 'email' => $a['email'],
                'password_hash' => password_hash($a['password'], PASSWORD_DEFAULT), 'is_demo' => 1, 'status' => 'active', 'created_at' => $now, 'updated_at' => $now,
            ]);
        }

        foreach (DemoAccounts::DRIVERS as $d) {
            if ($this->db->table('drivers')->where('id', $d['driver_id'])->countAllResults()
                && ! $this->db->table('driver_credit_transactions')->where(['driver_id' => $d['driver_id'], 'type' => 'opening'])->countAllResults()) {
                $this->db->table('driver_credit_transactions')->insert([
                    'driver_id' => $d['driver_id'], 'type' => 'opening', 'amount' => self::DEMO_DRIVER_CREDIT, 'note' => 'Demo opening credit',
                    'status' => DriverCredit::STATUS_APPROVED, 'created_ms' => now_ms(),
                ]);
            }
        }
        $this->db->transComplete();
        Permissions::flush();
        Settings::flush();
    }
}
