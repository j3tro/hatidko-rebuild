<?php

namespace App\Database\Migrations;

use App\Libraries\Permissions;
use CodeIgniter\Database\Migration;

/**
 * Admin console: roles with permissions, platform settings, driver credit ledger
 * (prepaid load; the service charge of each completed job is deducted from it),
 * admin review of wallet top-ups, and an audit trail of admin actions.
 */
class AddAdminRolesCredits extends Migration
{
    public function up(): void
    {
        // Roles: named permission sets per account type (customer, driver, vendor, admin).
        $this->forge->addField([
            'key'          => ['type' => 'VARCHAR', 'constraint' => 40],
            'label'        => ['type' => 'VARCHAR', 'constraint' => 60],
            'account_type' => ['type' => 'VARCHAR', 'constraint' => 10],
            'description'  => ['type' => 'VARCHAR', 'constraint' => 200, 'null' => true],
            'permissions'  => ['type' => 'TEXT'],
            'is_system'    => ['type' => 'TINYINT', 'constraint' => 1, 'default' => 0],
            'created_at'   => ['type' => 'DATETIME', 'null' => true],
            'updated_at'   => ['type' => 'DATETIME', 'null' => true],
        ]);
        $this->forge->addPrimaryKey('key');
        $this->forge->addKey('account_type');
        $this->forge->createTable('roles', true, ['ENGINE' => 'InnoDB']);

        $this->forge->addColumn('users', [
            'role_key'      => ['type' => 'VARCHAR', 'constraint' => 40, 'null' => true, 'after' => 'role'],
            'status_note'   => ['type' => 'VARCHAR', 'constraint' => 200, 'null' => true, 'after' => 'status'],
            'last_login_at' => ['type' => 'DATETIME', 'null' => true, 'after' => 'status_note'],
        ]);

        $this->forge->addField([
            'key'        => ['type' => 'VARCHAR', 'constraint' => 60],
            'value'      => ['type' => 'VARCHAR', 'constraint' => 255],
            'updated_by' => ['type' => 'INT', 'unsigned' => true, 'null' => true],
            'updated_at' => ['type' => 'DATETIME', 'null' => true],
        ]);
        $this->forge->addPrimaryKey('key');
        $this->forge->createTable('app_settings', true, ['ENGINE' => 'InnoDB']);

        // Driver credit: + top-ups / loads / adjustments, − service charges. Balance = sum of approved rows.
        $this->forge->addField([
            'id'          => ['type' => 'INT', 'unsigned' => true, 'auto_increment' => true],
            'driver_id'   => ['type' => 'VARCHAR', 'constraint' => 8],
            'type'        => ['type' => 'VARCHAR', 'constraint' => 12],   // opening | topup | load | charge | adjustment
            'amount'      => ['type' => 'DECIMAL', 'constraint' => '10,2'],
            'booking_id'  => ['type' => 'VARCHAR', 'constraint' => 20, 'null' => true],
            'reference'   => ['type' => 'VARCHAR', 'constraint' => 40, 'null' => true],
            'note'        => ['type' => 'VARCHAR', 'constraint' => 200, 'null' => true],
            'status'      => ['type' => 'VARCHAR', 'constraint' => 24],   // Pending verification | Approved | Rejected
            'created_by'  => ['type' => 'INT', 'unsigned' => true, 'null' => true],
            'reviewed_by' => ['type' => 'INT', 'unsigned' => true, 'null' => true],
            'reviewed_ms' => ['type' => 'BIGINT', 'unsigned' => true, 'null' => true],
            'created_ms'  => ['type' => 'BIGINT', 'unsigned' => true],
        ]);
        $this->forge->addPrimaryKey('id');
        $this->forge->addKey(['driver_id', 'status']);
        $this->forge->addKey('status');
        // One service charge per booking, whatever retries happen.
        $this->forge->addUniqueKey(['booking_id', 'type']);
        $this->forge->addForeignKey('driver_id', 'drivers', 'id', 'CASCADE', 'CASCADE');
        $this->forge->createTable('driver_credit_transactions', true, ['ENGINE' => 'InnoDB']);

        $this->forge->addColumn('wallet_transactions', [
            'note'        => ['type' => 'VARCHAR', 'constraint' => 200, 'null' => true, 'after' => 'reference'],
            'created_by'  => ['type' => 'INT', 'unsigned' => true, 'null' => true, 'after' => 'approve_after_ms'],
            'reviewed_by' => ['type' => 'INT', 'unsigned' => true, 'null' => true, 'after' => 'created_by'],
            'reviewed_ms' => ['type' => 'BIGINT', 'unsigned' => true, 'null' => true, 'after' => 'reviewed_by'],
        ]);
        $this->db->query('ALTER TABLE wallet_transactions ADD INDEX wallet_status (status)');

        $this->forge->addColumn('bookings', [
            'service_charge' => ['type' => 'DECIMAL', 'constraint' => '10,2', 'null' => true, 'after' => 'earning'],
        ]);

        $this->forge->addField([
            'id'          => ['type' => 'INT', 'unsigned' => true, 'auto_increment' => true],
            'admin_id'    => ['type' => 'INT', 'unsigned' => true],
            'action'      => ['type' => 'VARCHAR', 'constraint' => 40],
            'target_type' => ['type' => 'VARCHAR', 'constraint' => 20],
            'target_id'   => ['type' => 'VARCHAR', 'constraint' => 40],
            'detail'      => ['type' => 'VARCHAR', 'constraint' => 400],
            'created_ms'  => ['type' => 'BIGINT', 'unsigned' => true],
        ]);
        $this->forge->addPrimaryKey('id');
        $this->forge->addKey('created_ms');
        $this->forge->addKey(['target_type', 'target_id']);
        $this->forge->createTable('admin_audit', true, ['ENGINE' => 'InnoDB']);

        // Built-in roles and default settings, so a fresh install works without seeding.
        $now = date('Y-m-d H:i:s');
        foreach (Permissions::SYSTEM_ROLES as $key => $r) {
            $this->db->table('roles')->ignore(true)->insert([
                'key' => $key, 'label' => $r['label'], 'account_type' => $r['type'], 'description' => $r['description'],
                'permissions' => json_encode($r['permissions']), 'is_system' => 1, 'created_at' => $now, 'updated_at' => $now,
            ]);
        }
        foreach (\App\Libraries\Settings::DEFAULTS as $key => $value) {
            $this->db->table('app_settings')->ignore(true)->insert(['key' => $key, 'value' => (string) $value, 'updated_at' => $now]);
        }
    }

    public function down(): void
    {
        $this->forge->dropTable('admin_audit', true);
        $this->forge->dropColumn('bookings', 'service_charge');
        $this->db->query('ALTER TABLE wallet_transactions DROP INDEX wallet_status');
        $this->forge->dropColumn('wallet_transactions', ['note', 'created_by', 'reviewed_by', 'reviewed_ms']);
        $this->forge->dropTable('driver_credit_transactions', true);
        $this->forge->dropTable('app_settings', true);
        $this->forge->dropColumn('users', ['role_key', 'status_note', 'last_login_at']);
        $this->forge->dropTable('roles', true);
    }
}
