<?php

namespace App\Database\Migrations;

use App\Libraries\Reviews;
use CodeIgniter\Database\Migration;

/**
 * Real ratings, ordered counts and product badges.
 *
 * reviews: one customer review per completed booking and target (the rider,
 * or a product of a Marketplace order); admins can hide or delete them.
 * products: rating_count, is_featured + featured_sort, new_until (the "New"
 * badge). stores: is_featured. drivers: rating + rating_count.
 *
 * The demo seed numbers (made-up ratings and sold counts) are kept in seed_*
 * columns, then every product, store and driver is recalculated from real
 * orders and reviews. Existing rider ratings on bookings become reviews.
 */
class AddReviewsAndBadges extends Migration
{
    public function up(): void
    {
        $this->forge->addField([
            'id'            => ['type' => 'INT', 'unsigned' => true, 'auto_increment' => true],
            'booking_id'    => ['type' => 'VARCHAR', 'constraint' => 24],
            'customer_id'   => ['type' => 'INT', 'unsigned' => true],
            'target_type'   => ['type' => 'VARCHAR', 'constraint' => 8],
            'target_id'     => ['type' => 'VARCHAR', 'constraint' => 8],
            'store_id'      => ['type' => 'VARCHAR', 'constraint' => 8, 'null' => true],
            'stars'         => ['type' => 'TINYINT', 'unsigned' => true],
            'comment'       => ['type' => 'VARCHAR', 'constraint' => 300, 'null' => true],
            'is_hidden'     => ['type' => 'TINYINT', 'constraint' => 1, 'default' => 0],
            'hidden_reason' => ['type' => 'VARCHAR', 'constraint' => 190, 'null' => true],
            'created_ms'    => ['type' => 'BIGINT', 'unsigned' => true],
            'updated_ms'    => ['type' => 'BIGINT', 'unsigned' => true],
        ]);
        $this->forge->addPrimaryKey('id');
        $this->forge->addUniqueKey(['booking_id', 'target_type', 'target_id']);
        $this->forge->addKey(['target_type', 'target_id']);
        $this->forge->addKey('store_id');
        $this->forge->createTable('reviews', true);

        if (! $this->hasColumn('products', 'rating_count')) {
            $this->forge->addColumn('products', [
                'rating_count'  => ['type' => 'INT', 'unsigned' => true, 'default' => 0],
                'is_featured'   => ['type' => 'TINYINT', 'constraint' => 1, 'default' => 0],
                'featured_sort' => ['type' => 'SMALLINT', 'unsigned' => true, 'default' => 0],
                'new_until'     => ['type' => 'DATETIME', 'null' => true],
                'seed_rating'   => ['type' => 'DECIMAL', 'constraint' => '2,1', 'null' => true],
                'seed_sold'     => ['type' => 'INT', 'unsigned' => true, 'null' => true],
            ]);
            $this->db->query('UPDATE products SET seed_rating = rating, seed_sold = sold');
            // Products vendors added recently are "New" for 14 days from when they were added.
            $this->db->query("UPDATE products SET new_until = DATE_ADD(created_at, INTERVAL 14 DAY) WHERE id > 'P0500' AND created_at IS NOT NULL");
        }
        if (! $this->hasColumn('stores', 'is_featured')) {
            $this->forge->addColumn('stores', [
                'is_featured'  => ['type' => 'TINYINT', 'constraint' => 1, 'default' => 0],
                'seed_rating'  => ['type' => 'DECIMAL', 'constraint' => '2,1', 'null' => true],
                'seed_reviews' => ['type' => 'INT', 'unsigned' => true, 'null' => true],
            ]);
            $this->db->query('UPDATE stores SET seed_rating = rating, seed_reviews = reviews');
        }
        if (! $this->hasColumn('drivers', 'rating_count')) {
            $this->forge->addColumn('drivers', [
                'rating'       => ['type' => 'DECIMAL', 'constraint' => '3,2', 'null' => true],
                'rating_count' => ['type' => 'INT', 'unsigned' => true, 'default' => 0],
            ]);
        }

        // Rider ratings customers already gave become reviews.
        $this->db->query("INSERT IGNORE INTO reviews (booking_id, customer_id, target_type, target_id, store_id, stars, is_hidden, created_ms, updated_ms)
            SELECT id, customer_id, 'driver', driver_id, NULL, rating, 0, COALESCE(completed_ms, updated_ms), COALESCE(completed_ms, updated_ms)
            FROM bookings WHERE rating IS NOT NULL AND driver_id IS NOT NULL");

        (new Reviews($this->db))->refreshAll();
    }

    public function down(): void
    {
        if ($this->hasColumn('products', 'seed_rating')) {
            $this->db->query('UPDATE products SET rating = COALESCE(seed_rating, rating), sold = COALESCE(seed_sold, sold)');
            $this->forge->dropColumn('products', ['rating_count', 'is_featured', 'featured_sort', 'new_until', 'seed_rating', 'seed_sold']);
        }
        if ($this->hasColumn('stores', 'seed_rating')) {
            $this->db->query('UPDATE stores SET rating = COALESCE(seed_rating, rating), reviews = COALESCE(seed_reviews, reviews)');
            $this->forge->dropColumn('stores', ['is_featured', 'seed_rating', 'seed_reviews']);
        }
        if ($this->hasColumn('drivers', 'rating_count')) {
            $this->forge->dropColumn('drivers', ['rating', 'rating_count']);
        }
        $this->forge->dropTable('reviews', true);
    }

    private function hasColumn(string $table, string $column): bool
    {
        return $this->db->tableExists($table)
            && (bool) $this->db->query('SHOW COLUMNS FROM ' . $this->db->prefixTable($table) . ' LIKE ' . $this->db->escape($column))->getResultArray();
    }
}
