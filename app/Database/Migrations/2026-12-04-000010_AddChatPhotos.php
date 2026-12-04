<?php

namespace App\Database\Migrations;

use CodeIgniter\Database\Migration;

/**
 * Photo messages in booking chat. The file lives outside the web root
 * (writable/uploads/chat/<booking>/) and is served only to the booking's
 * parties through GET /api/v1/comms/:booking/photos/:message.
 */
class AddChatPhotos extends Migration
{
    public function up(): void
    {
        if (! $this->hasPhotoColumn()) {
            $this->forge->addColumn('booking_messages', [
                'photo' => ['type' => 'VARCHAR', 'constraint' => 160, 'null' => true, 'after' => 'body'],
            ]);
        }
    }

    public function down(): void
    {
        if ($this->hasPhotoColumn()) {
            $this->forge->dropColumn('booking_messages', 'photo');
        }
    }

    /** Ask the live table (fieldExists() is cached per connection, which goes stale in test refreshes). */
    private function hasPhotoColumn(): bool
    {
        if (! $this->db->tableExists('booking_messages', false)) {
            return false;
        }

        return (bool) $this->db->query("SHOW COLUMNS FROM {$this->db->prefixTable('booking_messages')} LIKE 'photo'")->getResultArray();
    }
}
