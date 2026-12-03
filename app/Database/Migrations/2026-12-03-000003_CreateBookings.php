<?php

namespace App\Database\Migrations;

use CodeIgniter\Database\Migration;

/**
 * Bookings for all four services (ride, padala, pabili, marketplace order).
 * Shared fields are columns; service-specific fields (route, parcel, recipient,
 * shopping list, charges, order header) live in `details` JSON so each service
 * keeps the exact fields the UI collects. Times are epoch milliseconds (the
 * UI's native unit). `rev` is the global sync revision of the last change.
 */
class CreateBookings extends Migration
{
    public function up(): void
    {
        $this->forge->addField([
            'id'           => ['type' => 'VARCHAR', 'constraint' => 24],
            'service'      => ['type' => 'VARCHAR', 'constraint' => 8],
            'status'       => ['type' => 'VARCHAR', 'constraint' => 16],
            'customer_id'  => ['type' => 'INT', 'unsigned' => true],
            'driver_id'    => ['type' => 'VARCHAR', 'constraint' => 8, 'null' => true],
            'bot_driver'   => ['type' => 'JSON', 'null' => true],
            'store_id'     => ['type' => 'VARCHAR', 'constraint' => 8, 'null' => true],
            'vehicle'      => ['type' => 'VARCHAR', 'constraint' => 12, 'null' => true],
            'payment'      => ['type' => 'VARCHAR', 'constraint' => 10],
            'total'        => ['type' => 'DECIMAL', 'constraint' => '10,2', 'default' => 0],
            'budget'       => ['type' => 'DECIMAL', 'constraint' => '10,2', 'null' => true],
            'receipt'      => ['type' => 'DECIMAL', 'constraint' => '10,2', 'null' => true],
            'earning'      => ['type' => 'DECIMAL', 'constraint' => '10,2', 'null' => true],
            'prep_minutes' => ['type' => 'SMALLINT', 'unsigned' => true, 'null' => true],
            'rating'       => ['type' => 'TINYINT', 'unsigned' => true, 'null' => true],
            'proof'        => ['type' => 'VARCHAR', 'constraint' => 120, 'null' => true],
            'cancelled_by' => ['type' => 'VARCHAR', 'constraint' => 10, 'null' => true],
            'cancel_reason' => ['type' => 'VARCHAR', 'constraint' => 120, 'null' => true],
            'details'      => ['type' => 'JSON'],
            'rev'          => ['type' => 'BIGINT', 'unsigned' => true, 'default' => 0],
            'dispatch_ms'  => ['type' => 'BIGINT', 'unsigned' => true, 'null' => true],
            'created_ms'   => ['type' => 'BIGINT', 'unsigned' => true],
            'updated_ms'   => ['type' => 'BIGINT', 'unsigned' => true],
            'completed_ms' => ['type' => 'BIGINT', 'unsigned' => true, 'null' => true],
        ]);
        $this->forge->addPrimaryKey('id');
        $this->forge->addKey(['customer_id', 'created_ms']);
        $this->forge->addKey(['driver_id', 'status']);
        $this->forge->addKey(['store_id', 'status']);
        $this->forge->addKey(['status', 'service']);
        $this->forge->addKey('rev');
        $this->forge->addForeignKey('customer_id', 'users', 'id', 'CASCADE', 'RESTRICT');
        $this->forge->addForeignKey('driver_id', 'drivers', 'id', 'CASCADE', 'SET NULL');
        $this->forge->addForeignKey('store_id', 'stores', 'id', 'CASCADE', 'RESTRICT');
        $this->forge->createTable('bookings', true, ['ENGINE' => 'InnoDB']);

        $this->forge->addField([
            'id'         => ['type' => 'INT', 'unsigned' => true, 'auto_increment' => true],
            'booking_id' => ['type' => 'VARCHAR', 'constraint' => 24],
            'product_id' => ['type' => 'VARCHAR', 'constraint' => 8, 'null' => true],
            'name'       => ['type' => 'VARCHAR', 'constraint' => 160],
            'qty'        => ['type' => 'SMALLINT', 'unsigned' => true],
            'price'      => ['type' => 'DECIMAL', 'constraint' => '10,2', 'null' => true],
            'total'      => ['type' => 'DECIMAL', 'constraint' => '10,2', 'null' => true],
            'sort'       => ['type' => 'SMALLINT', 'unsigned' => true, 'default' => 0],
        ]);
        $this->forge->addPrimaryKey('id');
        $this->forge->addKey('booking_id');
        $this->forge->addForeignKey('booking_id', 'bookings', 'id', 'CASCADE', 'CASCADE');
        $this->forge->createTable('booking_items', true, ['ENGINE' => 'InnoDB']);

        // Timeline + audit trail (also feeds the simulator event log).
        $this->forge->addField([
            'id'         => ['type' => 'BIGINT', 'unsigned' => true, 'auto_increment' => true],
            'booking_id' => ['type' => 'VARCHAR', 'constraint' => 24],
            'status'     => ['type' => 'VARCHAR', 'constraint' => 16, 'null' => true],
            'event'      => ['type' => 'VARCHAR', 'constraint' => 20],
            'actor_type' => ['type' => 'VARCHAR', 'constraint' => 10],
            'actor_ref'  => ['type' => 'VARCHAR', 'constraint' => 24, 'null' => true],
            'note'       => ['type' => 'VARCHAR', 'constraint' => 190, 'null' => true],
            'at_ms'      => ['type' => 'BIGINT', 'unsigned' => true],
        ]);
        $this->forge->addPrimaryKey('id');
        $this->forge->addKey(['booking_id', 'id']);
        $this->forge->addForeignKey('booking_id', 'bookings', 'id', 'CASCADE', 'CASCADE');
        $this->forge->createTable('booking_events', true, ['ENGINE' => 'InnoDB']);

        $this->forge->addField([
            'driver_id'  => ['type' => 'VARCHAR', 'constraint' => 8],
            'booking_id' => ['type' => 'VARCHAR', 'constraint' => 24],
            'created_ms' => ['type' => 'BIGINT', 'unsigned' => true],
        ]);
        $this->forge->addPrimaryKey(['driver_id', 'booking_id']);
        $this->forge->addForeignKey('driver_id', 'drivers', 'id', 'CASCADE', 'CASCADE');
        $this->forge->addForeignKey('booking_id', 'bookings', 'id', 'CASCADE', 'CASCADE');
        $this->forge->createTable('driver_declines', true, ['ENGINE' => 'InnoDB']);

        $this->forge->addField([
            'id'         => ['type' => 'INT', 'unsigned' => true, 'auto_increment' => true],
            'driver_id'  => ['type' => 'VARCHAR', 'constraint' => 8],
            'amount'     => ['type' => 'DECIMAL', 'constraint' => '10,2'],
            'ref'        => ['type' => 'VARCHAR', 'constraint' => 20],
            'status'     => ['type' => 'VARCHAR', 'constraint' => 20, 'default' => 'Pending review'],
            'created_ms' => ['type' => 'BIGINT', 'unsigned' => true],
        ]);
        $this->forge->addPrimaryKey('id');
        $this->forge->addUniqueKey('ref');
        $this->forge->addKey('driver_id');
        $this->forge->addForeignKey('driver_id', 'drivers', 'id', 'CASCADE', 'CASCADE');
        $this->forge->createTable('driver_payouts', true, ['ENGINE' => 'InnoDB']);
    }

    public function down(): void
    {
        foreach (['driver_payouts', 'driver_declines', 'booking_events', 'booking_items', 'bookings'] as $t) {
            $this->forge->dropTable($t, true);
        }
    }
}
