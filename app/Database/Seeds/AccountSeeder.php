<?php

namespace App\Database\Seeds;

use App\Libraries\DemoAccounts;
use CodeIgniter\Database\Seeder;
use Config\Hatidko;

/**
 * Demo accounts: customer Juan, seed customer Ana (owner of the "other customer"
 * history), vendor Carmen with explicit assignments to all 50 demo stores, and
 * drivers D001–D005. Existing accounts (matched by email) are left untouched.
 */
class AccountSeeder extends Seeder
{
    public function run(): void
    {
        $this->db->transStart();

        $juan = $this->user(DemoAccounts::CUSTOMER);
        $ana  = $this->user(DemoAccounts::SEED_CUSTOMER);
        $this->user(DemoAccounts::VENDOR);
        $carmen = $this->idOf(DemoAccounts::VENDOR['email']);

        // Vendor access for the simulator stores: explicit demo assignments.
        $stores = array_column($this->db->table('stores')->select('id')->orderBy('id')->get()->getResultArray(), 'id');
        $this->db->table('vendor_stores')->ignore(true)->insertBatch(array_map(static fn ($s) => ['user_id' => $carmen, 'store_id' => $s], $stores));

        foreach (DemoAccounts::DRIVERS as $d) {
            $uid = $this->user(['role' => 'driver'] + $d);
            $this->db->table('drivers')->ignore(true)->insert([
                'id' => $d['driver_id'], 'user_id' => $uid, 'vehicle' => $d['vehicle'], 'model' => $d['model'], 'color' => $d['color'],
                'plate' => $d['plate'], 'lgu' => $d['lgu'], 'since_label' => $d['since'], 'created_at' => date('Y-m-d H:i:s'), 'updated_at' => date('Y-m-d H:i:s'),
            ]);
        }

        // Prototype wallet: ₱250 opening balance; Profile shows two saved places.
        $credit = config(Hatidko::class)->demoWalletCredit;
        foreach ([$juan, $ana] as $uid) {
            if (! $this->db->table('wallet_transactions')->where(['user_id' => $uid, 'type' => 'opening'])->countAllResults()) {
                $this->db->table('wallet_transactions')->insert(['user_id' => $uid, 'type' => 'opening', 'amount' => $credit, 'status' => 'Approved', 'created_ms' => now_ms()]);
            }
        }
        if (! $this->db->table('saved_places')->where('user_id', $juan)->countAllResults()) {
            foreach (DemoAccounts::PLACES as $p) {
                $this->db->table('saved_places')->insert($p + ['user_id' => $juan, 'created_at' => date('Y-m-d H:i:s')]);
            }
        }

        $this->db->transComplete();
    }

    private function user(array $a): int
    {
        $id = $this->idOf($a['email']);
        if ($id) {
            return $id;
        }
        $this->db->table('users')->insert([
            'role' => $a['role'], 'first_name' => $a['first_name'], 'last_name' => $a['last_name'], 'email' => $a['email'],
            'password_hash' => password_hash($a['password'], PASSWORD_DEFAULT), 'is_demo' => 1, 'status' => 'active',
            'created_at' => date('Y-m-d H:i:s'), 'updated_at' => date('Y-m-d H:i:s'),
        ]);

        return (int) $this->db->insertID();
    }

    private function idOf(string $email): ?int
    {
        $row = $this->db->table('users')->select('id')->where('email', $email)->get()->getRowArray();

        return $row ? (int) $row['id'] : null;
    }
}
