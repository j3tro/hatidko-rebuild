<?php

namespace App\Database\Migrations;

use CodeIgniter\Database\Migration;

/**
 * Vendor menu management needs deletion without losing history: orders keep
 * product names in their line snapshots, and open apps poll for catalog
 * changes. Soft-delete keeps the row so `changes()` can tell clients to drop
 * the product, and so a mistaken delete can be reversed from the database.
 */
class AddProductSoftDelete extends Migration
{
    public function up(): void
    {
        $this->forge->addColumn('products', [
            'is_deleted' => [
                'type'       => 'TINYINT',
                'constraint' => 1,
                'default'    => 0,
                'after'      => 'is_available',
            ],
        ]);
        $this->db->query('CREATE INDEX products_deleted_rev ON products (is_deleted, rev)');
    }

    public function down(): void
    {
        $this->db->query('DROP INDEX products_deleted_rev ON products');
        $this->forge->dropColumn('products', 'is_deleted');
    }
}
