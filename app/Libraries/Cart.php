<?php

namespace App\Libraries;

use CodeIgniter\Database\BaseConnection;

/**
 * Signed-in customer's cart (guests keep theirs in the browser until sign-in).
 * Lines are { id, qty }; prices and availability always come from the catalog.
 */
class Cart
{
    public const MAX_QTY = 20;

    public function __construct(private BaseConnection $db)
    {
    }

    /** @return list<array{id:string,qty:int}> */
    public function get(int $userId): array
    {
        return array_map(static fn ($r) => ['id' => $r['product_id'], 'qty' => (int) $r['qty']],
            $this->db->table('cart_items')->where('user_id', $userId)->orderBy('updated_ms')->get()->getResultArray());
    }

    /** Replace the cart with these lines (unknown products are dropped). */
    public function replace(int $userId, array $lines): array
    {
        $clean = [];
        foreach ($lines as $l) {
            $id  = (string) ($l['id'] ?? '');
            $qty = (int) ($l['qty'] ?? 0);
            if ($id !== '' && $qty > 0) {
                $clean[$id] = min(self::MAX_QTY, $qty);
            }
        }
        $known = $clean ? array_column($this->db->table('products')->select('id')->whereIn('id', array_keys($clean))->get()->getResultArray(), 'id') : [];

        $this->db->transStart();
        $this->db->table('cart_items')->where('user_id', $userId)->delete();
        $t = now_ms();
        foreach ($clean as $id => $qty) {
            if (in_array($id, $known, true)) {
                $this->db->table('cart_items')->insert(['user_id' => $userId, 'product_id' => $id, 'qty' => $qty, 'updated_ms' => $t++]);
            }
        }
        $this->db->transComplete();

        return $this->get($userId);
    }
}
