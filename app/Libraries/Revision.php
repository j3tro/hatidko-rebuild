<?php

namespace App\Libraries;

use CodeIgniter\Database\BaseConnection;

/**
 * Global sync revision. Every committed change (booking, catalog, driver state,
 * simulator settings) takes the next number. Inside a transaction the counter
 * row stays locked until commit, so revisions become visible in order and a
 * client that polls with `since=N` never skips a change.
 */
final class Revision
{
    public static function next(BaseConnection $db): int
    {
        $db->query("UPDATE sync_state SET v = LAST_INSERT_ID(v + 1) WHERE k = 'rev'");
        if ($db->affectedRows() === 0) {
            $db->query("INSERT IGNORE INTO sync_state (k, v) VALUES ('rev', 1)");

            return self::next($db);
        }

        return (int) $db->query('SELECT LAST_INSERT_ID() AS v')->getRow()->v;
    }

    public static function current(BaseConnection $db): int
    {
        $row = $db->table('sync_state')->where('k', 'rev')->get()->getRow();

        return $row ? (int) $row->v : 0;
    }
}
