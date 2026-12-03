<?php

namespace App\Database\Migrations;

use CodeIgniter\Database\Migration;

/**
 * In-app chat and voice calls per booking (customer, rider, store). Phone
 * numbers stay private: people talk through HatidKo, and LiveKit carries the
 * audio.
 */
class AddBookingComms extends Migration
{
    public function up(): void
    {
        $this->forge->addField([
            'id'          => ['type' => 'BIGINT', 'unsigned' => true, 'auto_increment' => true],
            'booking_id'  => ['type' => 'VARCHAR', 'constraint' => 24],
            'sender'      => ['type' => 'VARCHAR', 'constraint' => 10],   // customer | driver | vendor | system
            'sender_name' => ['type' => 'VARCHAR', 'constraint' => 80],
            'kind'        => ['type' => 'VARCHAR', 'constraint' => 10, 'default' => 'text'], // text | call | system
            'body'        => ['type' => 'VARCHAR', 'constraint' => 1000],
            'created_ms'  => ['type' => 'BIGINT'],                       // a simulated reply may be dated slightly ahead
        ]);
        $this->forge->addPrimaryKey('id');
        $this->forge->addKey(['booking_id', 'id'], false, false, 'booking_messages_thread');
        $this->forge->addForeignKey('booking_id', 'bookings', 'id', 'CASCADE', 'CASCADE');
        $this->forge->createTable('booking_messages', true);

        $this->forge->addField([
            'booking_id'   => ['type' => 'VARCHAR', 'constraint' => 24],
            'party'        => ['type' => 'VARCHAR', 'constraint' => 10],
            'last_read_id' => ['type' => 'BIGINT', 'unsigned' => true, 'default' => 0],
        ]);
        $this->forge->addPrimaryKey(['booking_id', 'party']);
        $this->forge->addForeignKey('booking_id', 'bookings', 'id', 'CASCADE', 'CASCADE');
        $this->forge->createTable('booking_chat_reads', true);

        $this->forge->addField([
            'id'          => ['type' => 'BIGINT', 'unsigned' => true, 'auto_increment' => true],
            'booking_id'  => ['type' => 'VARCHAR', 'constraint' => 24],
            'room'        => ['type' => 'VARCHAR', 'constraint' => 80],
            'caller'      => ['type' => 'VARCHAR', 'constraint' => 10],
            'callee'      => ['type' => 'VARCHAR', 'constraint' => 10],
            'status'      => ['type' => 'VARCHAR', 'constraint' => 12],   // ringing | active | ended | missed | declined | cancelled
            'ended_by'    => ['type' => 'VARCHAR', 'constraint' => 10, 'null' => true],
            'created_ms'  => ['type' => 'BIGINT'],
            'answered_ms' => ['type' => 'BIGINT', 'null' => true],
            'ended_ms'    => ['type' => 'BIGINT', 'null' => true],
        ]);
        $this->forge->addPrimaryKey('id');
        $this->forge->addKey(['booking_id', 'status'], false, false, 'booking_calls_live');
        $this->forge->addKey('status');
        $this->forge->addForeignKey('booking_id', 'bookings', 'id', 'CASCADE', 'CASCADE');
        $this->forge->createTable('booking_calls', true);
    }

    public function down(): void
    {
        $this->forge->dropTable('booking_calls', true);
        $this->forge->dropTable('booking_chat_reads', true);
        $this->forge->dropTable('booking_messages', true);
    }
}
