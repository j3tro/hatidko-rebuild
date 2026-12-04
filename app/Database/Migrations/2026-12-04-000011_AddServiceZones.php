<?php

namespace App\Database\Migrations;

use CodeIgniter\Database\Migration;

/**
 * Service areas and quick-search places, managed by admins on a map.
 *
 * service_zones: circles (centre + radius). A point is "in service" when it is
 * inside any active zone; bookings, store pins and place search all use this.
 * map_places.is_quick: places customers see before they type (one tap).
 *
 * Starts with one zone covering Tanauan, Leyte (the current service town) and
 * a few well-known Tanauan landmarks as quick places.
 */
class AddServiceZones extends Migration
{
    public function up(): void
    {
        $this->forge->addField([
            'id'         => ['type' => 'INT', 'unsigned' => true, 'auto_increment' => true],
            'name'       => ['type' => 'VARCHAR', 'constraint' => 60],
            'lat'        => ['type' => 'DECIMAL', 'constraint' => '10,7'],
            'lng'        => ['type' => 'DECIMAL', 'constraint' => '10,7'],
            'radius_m'   => ['type' => 'INT', 'unsigned' => true],
            'is_active'  => ['type' => 'TINYINT', 'constraint' => 1, 'default' => 1],
            'updated_by' => ['type' => 'INT', 'unsigned' => true, 'null' => true],
            'created_at' => ['type' => 'DATETIME', 'null' => true],
            'updated_at' => ['type' => 'DATETIME', 'null' => true],
        ]);
        $this->forge->addPrimaryKey('id');
        $this->forge->addUniqueKey('name');
        $this->forge->createTable('service_zones', true);

        if (! $this->hasColumn('map_places', 'is_quick')) {
            $this->forge->addColumn('map_places', [
                'is_quick'   => ['type' => 'TINYINT', 'constraint' => 1, 'default' => 0],
                'quick_sort' => ['type' => 'SMALLINT', 'unsigned' => true, 'default' => 0],
            ]);
        }

        $now = date('Y-m-d H:i:s');
        if (! $this->db->table('service_zones')->countAllResults()) {
            $this->db->table('service_zones')->insert(['name' => 'Tanauan, Leyte', 'lat' => 11.1112, 'lng' => 125.0169, 'radius_m' => 8000, 'is_active' => 1, 'created_at' => $now, 'updated_at' => $now]);
        }
        foreach (['Tanauan Public Plaza', 'Tanauan New Public Market', 'J & F Mall (Puregold Tanauan)', 'Tanauan Municipal Hall', 'St. Vincent Ferrer Parish Church', 'Tanauan National High School'] as $i => $name) {
            $this->db->table('map_places')->where('name', $name)->update(['is_quick' => 1, 'quick_sort' => $i + 1]);
        }
    }

    public function down(): void
    {
        $this->forge->dropTable('service_zones', true);
        if ($this->hasColumn('map_places', 'is_quick')) {
            $this->forge->dropColumn('map_places', ['is_quick', 'quick_sort']);
        }
    }

    /** Ask the live table (fieldExists() is cached per connection). */
    private function hasColumn(string $table, string $column): bool
    {
        return $this->db->tableExists($table, false)
            && (bool) $this->db->query('SHOW COLUMNS FROM ' . $this->db->prefixTable($table) . ' LIKE ' . $this->db->escape($column))->getResultArray();
    }
}
