<?php

namespace App\Database\Migrations;

use CodeIgniter\Database\Migration;

/**
 * Store profile fields that vendors (own stores) and admins (any store) edit:
 * a short description and a contact number shown on the storefront, plus an
 * admin suspension. A suspended store is closed and hidden from customers, and
 * its vendor cannot reopen it until an admin lifts the suspension.
 * The cover picture uses the existing `stores.photo` column.
 */
class AddStoreProfile extends Migration
{
    public function up(): void
    {
        if (! $this->hasColumn('stores', 'description')) {
            $this->forge->addColumn('stores', [
                'description'    => ['type' => 'VARCHAR', 'constraint' => 300, 'null' => true],
                'phone'          => ['type' => 'VARCHAR', 'constraint' => 20, 'null' => true],
                'is_suspended'   => ['type' => 'TINYINT', 'constraint' => 1, 'default' => 0],
                'suspend_reason' => ['type' => 'VARCHAR', 'constraint' => 190, 'null' => true],
            ]);
        }
    }

    public function down(): void
    {
        if ($this->hasColumn('stores', 'description')) {
            $this->forge->dropColumn('stores', ['description', 'phone', 'is_suspended', 'suspend_reason']);
        }
    }

    private function hasColumn(string $table, string $column): bool
    {
        return $this->db->tableExists($table)
            && (bool) $this->db->query('SHOW COLUMNS FROM ' . $this->db->prefixTable($table) . ' LIKE ' . $this->db->escape($column))->getResultArray();
    }
}
