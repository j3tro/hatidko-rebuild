<?php

namespace App\Database\Migrations;

use CodeIgniter\Database\Migration;

/**
 * Admin simulator (works in production too):
 * - users.is_test: an admin marks an account as a test account. Simulator bots
 *   only act on bookings made by test customers, and "Clear test bookings"
 *   only removes test accounts' data.
 * - demo_actor_tokens.issued_by: pane sign-ins an admin opened from the
 *   simulator (accepted outside demo mode; ordinary demo tokens are not).
 */
class AddAdminSimulator extends Migration
{
    public function up(): void
    {
        if (! $this->hasColumn('users', 'is_test')) {
            $this->forge->addColumn('users', ['is_test' => ['type' => 'TINYINT', 'constraint' => 1, 'default' => 0, 'after' => 'is_demo']]);
            $this->db->query('CREATE INDEX users_is_test ON ' . $this->db->prefixTable('users') . ' (is_test)');
        }
        if (! $this->hasColumn('demo_actor_tokens', 'issued_by')) {
            $this->forge->addColumn('demo_actor_tokens', ['issued_by' => ['type' => 'INT', 'constraint' => 10, 'unsigned' => true, 'null' => true, 'after' => 'store_id']]);
        }
    }

    public function down(): void
    {
        if ($this->hasColumn('demo_actor_tokens', 'issued_by')) {
            $this->forge->dropColumn('demo_actor_tokens', 'issued_by');
        }
        if ($this->hasColumn('users', 'is_test')) {
            $this->db->query('DROP INDEX users_is_test ON ' . $this->db->prefixTable('users'));
            $this->forge->dropColumn('users', 'is_test');
        }
    }

    private function hasColumn(string $table, string $column): bool
    {
        return $this->db->tableExists($table)
            && (bool) $this->db->query('SHOW COLUMNS FROM ' . $this->db->prefixTable($table) . ' LIKE ' . $this->db->escape($column))->getResultArray();
    }
}
