<?php

namespace App\Database\Migrations;

use CodeIgniter\Database\Migration;

/**
 * Pricing & Fare Management: one JSON rates document that admins edit
 * (vehicle fares, peak multiplier, Pabili, Padala and Marketplace fees).
 * No row means the built-in defaults in App\Libraries\FareRates.
 */
class AddFareRates extends Migration
{
    public function up(): void
    {
        $this->forge->addField([
            'key'        => ['type' => 'VARCHAR', 'constraint' => 40],
            'value'      => ['type' => 'TEXT'],
            'version'    => ['type' => 'INT', 'unsigned' => true, 'default' => 0],
            'updated_by' => ['type' => 'INT', 'unsigned' => true, 'null' => true],
            'updated_at' => ['type' => 'DATETIME', 'null' => true],
        ]);
        $this->forge->addPrimaryKey('key');
        $this->forge->createTable('fare_rates', true, ['ENGINE' => 'InnoDB']);
    }

    public function down(): void
    {
        $this->forge->dropTable('fare_rates', true);
    }
}
