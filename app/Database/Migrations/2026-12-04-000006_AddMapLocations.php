<?php

namespace App\Database\Migrations;

use CodeIgniter\Database\Migration;

/**
 * Map support: store locations (set by vendors), live driver positions,
 * coordinates on saved places, a local place gazetteer for search, and caches
 * for road routes and geocoder answers. Adds columns and tables only; no
 * existing data is changed.
 */
class AddMapLocations extends Migration
{
    private const COORD = ['type' => 'DECIMAL', 'constraint' => '10,7', 'null' => true];

    public function up(): void
    {
        $this->forge->addColumn('stores', [
            'lat'                 => self::COORD,
            'lng'                 => self::COORD,
            'street_address'      => ['type' => 'VARCHAR', 'constraint' => 160, 'null' => true],
            'barangay'            => ['type' => 'VARCHAR', 'constraint' => 80, 'null' => true],
            'city'                => ['type' => 'VARCHAR', 'constraint' => 80, 'null' => true],
            'province'            => ['type' => 'VARCHAR', 'constraint' => 80, 'null' => true],
            'postal_code'         => ['type' => 'VARCHAR', 'constraint' => 10, 'null' => true],
            'landmark'            => ['type' => 'VARCHAR', 'constraint' => 120, 'null' => true],
            'location_updated_at' => ['type' => 'DATETIME', 'null' => true],
        ]);

        $this->forge->addColumn('drivers', [
            'lat'         => self::COORD,
            'lng'         => self::COORD,
            'heading'     => ['type' => 'SMALLINT', 'null' => true],
            'speed'       => ['type' => 'FLOAT', 'null' => true],
            'accuracy'    => ['type' => 'FLOAT', 'null' => true],
            'location_ms' => ['type' => 'BIGINT', 'unsigned' => true, 'null' => true],
        ]);
        $this->db->query('CREATE INDEX drivers_location ON drivers (is_online, location_ms)');

        $this->forge->addColumn('saved_places', ['lat' => self::COORD, 'lng' => self::COORD]);

        // Local gazetteer: landmarks and districts searched before any external geocoder.
        $this->forge->addField([
            'id'      => ['type' => 'INT', 'unsigned' => true, 'auto_increment' => true],
            'name'    => ['type' => 'VARCHAR', 'constraint' => 120],
            'kind'    => ['type' => 'VARCHAR', 'constraint' => 12],
            'address' => ['type' => 'VARCHAR', 'constraint' => 190],
            'lat'     => ['type' => 'DECIMAL', 'constraint' => '10,7'],
            'lng'     => ['type' => 'DECIMAL', 'constraint' => '10,7'],
            'sort'    => ['type' => 'SMALLINT', 'unsigned' => true, 'default' => 0],
        ]);
        $this->forge->addKey('id', true);
        $this->forge->addUniqueKey('name');
        $this->forge->createTable('map_places', true, ['ENGINE' => 'InnoDB']);

        foreach (['route_cache', 'geocode_cache'] as $table) {
            $this->forge->addField([
                'key'        => ['type' => 'CHAR', 'constraint' => 40],
                'provider'   => ['type' => 'VARCHAR', 'constraint' => 20],
                'payload'    => ['type' => 'MEDIUMTEXT'],
                'created_ms' => ['type' => 'BIGINT', 'unsigned' => true],
            ]);
            $this->forge->addKey('key', true);
            $this->forge->addKey('created_ms');
            $this->forge->createTable($table, true, ['ENGINE' => 'InnoDB']);
        }
    }

    public function down(): void
    {
        $this->forge->dropTable('geocode_cache', true);
        $this->forge->dropTable('route_cache', true);
        $this->forge->dropTable('map_places', true);
        $this->forge->dropColumn('saved_places', ['lat', 'lng']);
        $this->db->query('DROP INDEX drivers_location ON drivers');
        $this->forge->dropColumn('drivers', ['lat', 'lng', 'heading', 'speed', 'accuracy', 'location_ms']);
        $this->forge->dropColumn('stores', ['lat', 'lng', 'street_address', 'barangay', 'city', 'province', 'postal_code', 'landmark', 'location_updated_at']);
    }
}
