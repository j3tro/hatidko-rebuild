<?php

namespace App\Database\Migrations;

use CodeIgniter\Database\Migration;

/**
 * Marketplace catalog: categories, areas, tags, stores (S001..), products (P0001..),
 * and explicit vendor-to-store assignments. `rev` carries the global sync revision
 * of the last change so open apps can pull vendor edits.
 */
class CreateCatalog extends Migration
{
    public function up(): void
    {
        $this->forge->addField([
            'key'   => ['type' => 'VARCHAR', 'constraint' => 32],
            'label' => ['type' => 'VARCHAR', 'constraint' => 60],
            'icon'  => ['type' => 'VARCHAR', 'constraint' => 30],
            'type'  => ['type' => 'VARCHAR', 'constraint' => 8],
            'sort'  => ['type' => 'SMALLINT', 'unsigned' => true, 'default' => 0],
        ]);
        $this->forge->addPrimaryKey('key');
        $this->forge->createTable('categories', true, ['ENGINE' => 'InnoDB']);

        $this->forge->addField([
            'id'   => ['type' => 'INT', 'unsigned' => true, 'auto_increment' => true],
            'name' => ['type' => 'VARCHAR', 'constraint' => 80],
            'sort' => ['type' => 'SMALLINT', 'unsigned' => true, 'default' => 0],
        ]);
        $this->forge->addPrimaryKey('id');
        $this->forge->addUniqueKey('name');
        $this->forge->createTable('service_areas', true, ['ENGINE' => 'InnoDB']);

        $this->forge->addField([
            'id'        => ['type' => 'INT', 'unsigned' => true, 'auto_increment' => true],
            'tag'       => ['type' => 'VARCHAR', 'constraint' => 60],
            'tag_group' => ['type' => 'VARCHAR', 'constraint' => 8],
            'sort'      => ['type' => 'SMALLINT', 'unsigned' => true, 'default' => 0],
        ]);
        $this->forge->addPrimaryKey('id');
        $this->forge->addUniqueKey(['tag', 'tag_group']);
        $this->forge->createTable('tags', true, ['ENGINE' => 'InnoDB']);

        $this->forge->addField([
            'id'           => ['type' => 'VARCHAR', 'constraint' => 8],
            'name'         => ['type' => 'VARCHAR', 'constraint' => 120],
            'type'         => ['type' => 'VARCHAR', 'constraint' => 8],
            'category_key' => ['type' => 'VARCHAR', 'constraint' => 32],
            'area'         => ['type' => 'VARCHAR', 'constraint' => 80],
            'rating'       => ['type' => 'DECIMAL', 'constraint' => '2,1'],
            'reviews'      => ['type' => 'INT', 'unsigned' => true, 'default' => 0],
            'eta_min'      => ['type' => 'SMALLINT', 'unsigned' => true],
            'delivery_fee' => ['type' => 'DECIMAL', 'constraint' => '8,2'],
            'is_open'      => ['type' => 'TINYINT', 'constraint' => 1, 'default' => 1],
            'photo'        => ['type' => 'VARCHAR', 'constraint' => 190, 'null' => true],
            'rev'          => ['type' => 'BIGINT', 'unsigned' => true, 'default' => 0],
            'created_at'   => ['type' => 'DATETIME', 'null' => true],
            'updated_at'   => ['type' => 'DATETIME', 'null' => true],
        ]);
        $this->forge->addPrimaryKey('id');
        $this->forge->addKey('rev');
        $this->forge->addForeignKey('category_key', 'categories', 'key', 'CASCADE', 'RESTRICT');
        $this->forge->createTable('stores', true, ['ENGINE' => 'InnoDB']);

        $this->forge->addField([
            'id'           => ['type' => 'VARCHAR', 'constraint' => 8],
            'store_id'     => ['type' => 'VARCHAR', 'constraint' => 8],
            'name'         => ['type' => 'VARCHAR', 'constraint' => 160],
            'type'         => ['type' => 'VARCHAR', 'constraint' => 8],
            'category_key' => ['type' => 'VARCHAR', 'constraint' => 32],
            'price'        => ['type' => 'DECIMAL', 'constraint' => '10,2'],
            'is_available' => ['type' => 'TINYINT', 'constraint' => 1, 'default' => 1],
            'image'        => ['type' => 'VARCHAR', 'constraint' => 190, 'null' => true],
            'rating'       => ['type' => 'DECIMAL', 'constraint' => '2,1'],
            'sold'         => ['type' => 'INT', 'unsigned' => true, 'default' => 0],
            'description'  => ['type' => 'TEXT', 'null' => true],
            'sort'         => ['type' => 'SMALLINT', 'unsigned' => true, 'default' => 0],
            'rev'          => ['type' => 'BIGINT', 'unsigned' => true, 'default' => 0],
            'created_at'   => ['type' => 'DATETIME', 'null' => true],
            'updated_at'   => ['type' => 'DATETIME', 'null' => true],
        ]);
        $this->forge->addPrimaryKey('id');
        $this->forge->addKey('store_id');
        $this->forge->addKey('rev');
        $this->forge->addForeignKey('store_id', 'stores', 'id', 'CASCADE', 'CASCADE');
        $this->forge->addForeignKey('category_key', 'categories', 'key', 'CASCADE', 'RESTRICT');
        $this->forge->createTable('products', true, ['ENGINE' => 'InnoDB']);

        $this->forge->addField([
            'product_id' => ['type' => 'VARCHAR', 'constraint' => 8],
            'tag_id'     => ['type' => 'INT', 'unsigned' => true],
            'sort'       => ['type' => 'SMALLINT', 'unsigned' => true, 'default' => 0],
        ]);
        $this->forge->addPrimaryKey(['product_id', 'tag_id']);
        $this->forge->addForeignKey('product_id', 'products', 'id', 'CASCADE', 'CASCADE');
        $this->forge->addForeignKey('tag_id', 'tags', 'id', 'CASCADE', 'CASCADE');
        $this->forge->createTable('product_tags', true, ['ENGINE' => 'InnoDB']);

        $this->forge->addField([
            'user_id'  => ['type' => 'INT', 'unsigned' => true],
            'store_id' => ['type' => 'VARCHAR', 'constraint' => 8],
        ]);
        $this->forge->addPrimaryKey(['user_id', 'store_id']);
        $this->forge->addForeignKey('user_id', 'users', 'id', 'CASCADE', 'CASCADE');
        $this->forge->addForeignKey('store_id', 'stores', 'id', 'CASCADE', 'CASCADE');
        $this->forge->createTable('vendor_stores', true, ['ENGINE' => 'InnoDB']);
    }

    public function down(): void
    {
        foreach (['vendor_stores', 'product_tags', 'products', 'stores', 'tags', 'service_areas', 'categories'] as $t) {
            $this->forge->dropTable($t, true);
        }
    }
}
