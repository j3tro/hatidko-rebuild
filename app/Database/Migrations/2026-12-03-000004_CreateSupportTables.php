<?php

namespace App\Database\Migrations;

use CodeIgniter\Database\Migration;

/**
 * Customer cart, wallet ledger, saved places; simulator settings; the global
 * sync revision counter; live presence; and demo actor tokens that let several
 * demo identities (e.g. two driver panes) coexist in one browser.
 */
class CreateSupportTables extends Migration
{
    public function up(): void
    {
        $this->forge->addField([
            'user_id'    => ['type' => 'INT', 'unsigned' => true],
            'product_id' => ['type' => 'VARCHAR', 'constraint' => 8],
            'qty'        => ['type' => 'SMALLINT', 'unsigned' => true],
            'updated_ms' => ['type' => 'BIGINT', 'unsigned' => true],
        ]);
        $this->forge->addPrimaryKey(['user_id', 'product_id']);
        $this->forge->addForeignKey('user_id', 'users', 'id', 'CASCADE', 'CASCADE');
        $this->forge->addForeignKey('product_id', 'products', 'id', 'CASCADE', 'CASCADE');
        $this->forge->createTable('cart_items', true, ['ENGINE' => 'InnoDB']);

        $this->forge->addField([
            'id'               => ['type' => 'INT', 'unsigned' => true, 'auto_increment' => true],
            'user_id'          => ['type' => 'INT', 'unsigned' => true],
            'type'             => ['type' => 'VARCHAR', 'constraint' => 12],
            'amount'           => ['type' => 'DECIMAL', 'constraint' => '10,2'],
            'reference'        => ['type' => 'VARCHAR', 'constraint' => 20, 'null' => true],
            'status'           => ['type' => 'VARCHAR', 'constraint' => 24],
            'approve_after_ms' => ['type' => 'BIGINT', 'unsigned' => true, 'null' => true],
            'created_ms'       => ['type' => 'BIGINT', 'unsigned' => true],
        ]);
        $this->forge->addPrimaryKey('id');
        $this->forge->addKey('user_id');
        $this->forge->addForeignKey('user_id', 'users', 'id', 'CASCADE', 'CASCADE');
        $this->forge->createTable('wallet_transactions', true, ['ENGINE' => 'InnoDB']);

        $this->forge->addField([
            'id'         => ['type' => 'INT', 'unsigned' => true, 'auto_increment' => true],
            'user_id'    => ['type' => 'INT', 'unsigned' => true],
            'label'      => ['type' => 'VARCHAR', 'constraint' => 40],
            'address'    => ['type' => 'VARCHAR', 'constraint' => 190],
            'created_at' => ['type' => 'DATETIME', 'null' => true],
        ]);
        $this->forge->addPrimaryKey('id');
        $this->forge->addKey('user_id');
        $this->forge->addForeignKey('user_id', 'users', 'id', 'CASCADE', 'CASCADE');
        $this->forge->createTable('saved_places', true, ['ENGINE' => 'InnoDB']);

        $this->forge->addField([
            'id'           => ['type' => 'TINYINT', 'unsigned' => true],
            'auto_driver'  => ['type' => 'TINYINT', 'constraint' => 1, 'default' => 1],
            'auto_vendor'  => ['type' => 'TINYINT', 'constraint' => 1, 'default' => 1],
            'no_rider_sec' => ['type' => 'SMALLINT', 'unsigned' => true, 'default' => 90],
            'last_tick_ms' => ['type' => 'BIGINT', 'unsigned' => true, 'default' => 0],
        ]);
        $this->forge->addPrimaryKey('id');
        $this->forge->createTable('sim_settings', true, ['ENGINE' => 'InnoDB']);

        $this->forge->addField([
            'k' => ['type' => 'VARCHAR', 'constraint' => 20],
            'v' => ['type' => 'BIGINT', 'unsigned' => true, 'default' => 0],
        ]);
        $this->forge->addPrimaryKey('k');
        $this->forge->createTable('sync_state', true, ['ENGINE' => 'InnoDB']);

        $this->forge->addField([
            'actor_key'    => ['type' => 'VARCHAR', 'constraint' => 64],
            'user_id'      => ['type' => 'INT', 'unsigned' => true],
            'role'         => ['type' => 'VARCHAR', 'constraint' => 10],
            'store_id'     => ['type' => 'VARCHAR', 'constraint' => 8, 'null' => true],
            'driver_id'    => ['type' => 'VARCHAR', 'constraint' => 8, 'null' => true],
            'last_seen_ms' => ['type' => 'BIGINT', 'unsigned' => true],
        ]);
        $this->forge->addPrimaryKey('actor_key');
        $this->forge->addKey('last_seen_ms');
        $this->forge->addForeignKey('user_id', 'users', 'id', 'CASCADE', 'CASCADE');
        $this->forge->createTable('presence', true, ['ENGINE' => 'InnoDB']);

        $this->forge->addField([
            'token_hash'   => ['type' => 'CHAR', 'constraint' => 64],
            'user_id'      => ['type' => 'INT', 'unsigned' => true],
            'role'         => ['type' => 'VARCHAR', 'constraint' => 10],
            'store_id'     => ['type' => 'VARCHAR', 'constraint' => 8, 'null' => true],
            'created_ms'   => ['type' => 'BIGINT', 'unsigned' => true],
            'last_used_ms' => ['type' => 'BIGINT', 'unsigned' => true],
        ]);
        $this->forge->addPrimaryKey('token_hash');
        $this->forge->addKey('user_id');
        $this->forge->addForeignKey('user_id', 'users', 'id', 'CASCADE', 'CASCADE');
        $this->forge->createTable('demo_actor_tokens', true, ['ENGINE' => 'InnoDB']);
    }

    public function down(): void
    {
        foreach (['demo_actor_tokens', 'presence', 'sync_state', 'sim_settings', 'saved_places', 'wallet_transactions', 'cart_items'] as $t) {
            $this->forge->dropTable($t, true);
        }
    }
}
