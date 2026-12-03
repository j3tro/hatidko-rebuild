<?php

namespace App\Database\Migrations;

use CodeIgniter\Database\Migration;

/**
 * Accounts for the three app roles (customer, vendor, driver) and driver profiles.
 * Legacy uses "merchant" for vendor; the rebuild stores "vendor" (see DECISIONS).
 */
class CreateUsersAndDrivers extends Migration
{
    public function up(): void
    {
        $this->forge->addField([
            'id'            => ['type' => 'INT', 'unsigned' => true, 'auto_increment' => true],
            'role'          => ['type' => 'VARCHAR', 'constraint' => 10],
            'first_name'    => ['type' => 'VARCHAR', 'constraint' => 60],
            'last_name'     => ['type' => 'VARCHAR', 'constraint' => 60],
            'email'         => ['type' => 'VARCHAR', 'constraint' => 190, 'null' => true],
            'mobile'        => ['type' => 'VARCHAR', 'constraint' => 20, 'null' => true],
            'password_hash' => ['type' => 'VARCHAR', 'constraint' => 255],
            'is_demo'       => ['type' => 'TINYINT', 'constraint' => 1, 'default' => 0],
            'status'        => ['type' => 'VARCHAR', 'constraint' => 20, 'default' => 'active'],
            'created_at'    => ['type' => 'DATETIME', 'null' => true],
            'updated_at'    => ['type' => 'DATETIME', 'null' => true],
        ]);
        $this->forge->addPrimaryKey('id');
        $this->forge->addUniqueKey('email');
        $this->forge->addUniqueKey('mobile');
        $this->forge->addKey('role');
        $this->forge->createTable('users', true, ['ENGINE' => 'InnoDB']);

        $this->forge->addField([
            'id'           => ['type' => 'VARCHAR', 'constraint' => 8],
            'user_id'      => ['type' => 'INT', 'unsigned' => true],
            'vehicle'      => ['type' => 'VARCHAR', 'constraint' => 12],
            'model'        => ['type' => 'VARCHAR', 'constraint' => 60],
            'color'        => ['type' => 'VARCHAR', 'constraint' => 30],
            'plate'        => ['type' => 'VARCHAR', 'constraint' => 20],
            'lgu'          => ['type' => 'VARCHAR', 'constraint' => 30],
            'since_label'  => ['type' => 'VARCHAR', 'constraint' => 30, 'null' => true],
            'is_online'    => ['type' => 'TINYINT', 'constraint' => 1, 'default' => 0],
            'pref_ride'    => ['type' => 'TINYINT', 'constraint' => 1, 'default' => 1],
            'pref_padala'  => ['type' => 'TINYINT', 'constraint' => 1, 'default' => 1],
            'pref_pabili'  => ['type' => 'TINYINT', 'constraint' => 1, 'default' => 1],
            'pref_order'   => ['type' => 'TINYINT', 'constraint' => 1, 'default' => 1],
            'last_seen_ms' => ['type' => 'BIGINT', 'unsigned' => true, 'null' => true],
            'created_at'   => ['type' => 'DATETIME', 'null' => true],
            'updated_at'   => ['type' => 'DATETIME', 'null' => true],
        ]);
        $this->forge->addPrimaryKey('id');
        $this->forge->addUniqueKey('user_id');
        $this->forge->addForeignKey('user_id', 'users', 'id', 'CASCADE', 'CASCADE');
        $this->forge->createTable('drivers', true, ['ENGINE' => 'InnoDB']);
    }

    public function down(): void
    {
        $this->forge->dropTable('drivers', true);
        $this->forge->dropTable('users', true);
    }
}
