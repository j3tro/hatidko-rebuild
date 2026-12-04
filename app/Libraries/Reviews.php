<?php

namespace App\Libraries;

use CodeIgniter\Database\BaseConnection;

/**
 * Real ratings and order counts.
 *
 * - Customers review a completed booking: the rider (every service) and, for
 *   Marketplace orders, each product they bought. One review per booking and
 *   target; sending again updates it.
 * - products.sold      = units ordered in orders that were not cancelled.
 * - products.rating    = average of visible product reviews (rating_count of them).
 * - stores.rating      = average of visible reviews of the store's products.
 * - drivers.rating     = average of visible rider reviews.
 * Admins can hide (with a reason), show again or delete any review; the
 * averages follow at once.
 */
final class Reviews
{
    /** Order statuses that do not count as "ordered". */
    public const NOT_ORDERED = ['cancelled', 'no_rider_found'];

    public function __construct(private BaseConnection $db)
    {
    }

    /* ---------------- aggregates ---------------- */

    /** Recompute ordered count and rating of these products (and their stores). */
    public function refreshProducts(array $productIds): void
    {
        $productIds = array_values(array_unique(array_filter($productIds)));
        if (! $productIds) {
            return;
        }
        $in   = implode(',', array_map(fn ($id) => $this->db->escape($id), $productIds));
        $not  = implode(',', array_map(fn ($s) => $this->db->escape($s), self::NOT_ORDERED));
        $sold = array_column($this->db->query("SELECT bi.product_id, SUM(bi.qty) AS n FROM booking_items bi JOIN bookings b ON b.id = bi.booking_id
            WHERE b.service = 'order' AND b.status NOT IN ({$not}) AND bi.product_id IN ({$in}) GROUP BY bi.product_id")->getResultArray(), 'n', 'product_id');
        $rate = [];
        foreach ($this->db->query("SELECT target_id, AVG(stars) AS a, COUNT(*) AS n FROM reviews WHERE target_type = 'product' AND is_hidden = 0 AND target_id IN ({$in}) GROUP BY target_id")->getResultArray() as $r) {
            $rate[$r['target_id']] = $r;
        }

        $stores = [];
        $rev    = Revision::next($this->db);
        foreach ($this->db->table('products')->select('id, store_id, sold, rating, rating_count')->whereIn('id', $productIds)->get()->getResultArray() as $p) {
            $set = [
                'sold'         => (int) ($sold[$p['id']] ?? 0),
                'rating'       => isset($rate[$p['id']]) ? round((float) $rate[$p['id']]['a'], 1) : 0,
                'rating_count' => (int) ($rate[$p['id']]['n'] ?? 0),
            ];
            if ((int) $p['sold'] !== $set['sold'] || (float) $p['rating'] !== (float) $set['rating'] || (int) $p['rating_count'] !== $set['rating_count']) {
                $this->db->table('products')->where('id', $p['id'])->update($set + ['rev' => $rev]);
            }
            $stores[] = $p['store_id'];
        }
        $this->refreshStores($stores, $rev);
    }

    /** Store rating = average of the visible reviews of its products. */
    public function refreshStores(array $storeIds, ?int $rev = null): void
    {
        $storeIds = array_values(array_unique(array_filter($storeIds)));
        if (! $storeIds) {
            return;
        }
        $rev ??= Revision::next($this->db);
        foreach ($storeIds as $sid) {
            $r   = $this->db->query("SELECT AVG(stars) AS a, COUNT(*) AS n FROM reviews WHERE target_type = 'product' AND is_hidden = 0 AND store_id = ?", [$sid])->getRow();
            $set = ['rating' => $r && $r->n ? round((float) $r->a, 1) : 0, 'reviews' => (int) ($r->n ?? 0)];
            $cur = $this->db->table('stores')->select('rating, reviews')->where('id', $sid)->get()->getRow();
            if ($cur && ((float) $cur->rating !== (float) $set['rating'] || (int) $cur->reviews !== $set['reviews'])) {
                $this->db->table('stores')->where('id', $sid)->update($set + ['rev' => $rev]);
            }
        }
    }

    public function refreshDriver(?string $driverId): void
    {
        if (! $driverId) {
            return;
        }
        $r = $this->db->query("SELECT AVG(stars) AS a, COUNT(*) AS n FROM reviews WHERE target_type = 'driver' AND is_hidden = 0 AND target_id = ?", [$driverId])->getRow();
        $this->db->table('drivers')->where('id', $driverId)->update(['rating' => $r && $r->n ? round((float) $r->a, 2) : null, 'rating_count' => (int) ($r->n ?? 0)]);
    }

    /** Everything at once (migration, admin "recalculate"). */
    public function refreshAll(): void
    {
        foreach (array_chunk(array_column($this->db->table('products')->select('id')->get()->getResultArray(), 'id'), 200) as $chunk) {
            $this->refreshProducts($chunk);
        }
        $this->refreshStores(array_column($this->db->table('stores')->select('id')->get()->getResultArray(), 'id'));
        foreach (array_column($this->db->table('drivers')->select('id')->get()->getResultArray(), 'id') as $d) {
            $this->refreshDriver($d);
        }
    }

    /** After an order is placed or cancelled: its products' ordered counts. */
    public function refreshBookings(array $bookingIds): void
    {
        if ($bookingIds) {
            $this->refreshProducts(array_column($this->db->table('booking_items')->select('product_id')->whereIn('booking_id', $bookingIds)->get()->getResultArray(), 'product_id'));
        }
    }

    /* ---------------- customer reviews ---------------- */

    /**
     * Review a completed booking. Body: driver: {stars, comment}, products:
     * [{id, stars, comment}]. Only products in the order can be reviewed.
     */
    public function submit(Actor $c, string $bookingId, array $in): array
    {
        $b = $this->db->table('bookings')->where('id', $bookingId)->get()->getRowArray();
        if (! $c->is('customer') || ! $b || (int) $b['customer_id'] !== $c->userId) {
            return ['ok' => false, 'code' => 404, 'error' => 'Booking not found.'];
        }
        if ($b['status'] !== 'completed') {
            return ['ok' => false, 'code' => 409, 'error' => 'You can leave a review after the booking is completed.'];
        }
        $rows   = [];
        $fields = [];
        $clean  = static fn ($t) => mb_substr(trim(preg_replace('/\s+/', ' ', strip_tags((string) $t))), 0, 300);
        $stars  = static fn ($s) => is_numeric($s) && (int) $s >= 1 && (int) $s <= 5 && (int) $s == $s ? (int) $s : null;

        $hasDriver = $b['driver_id'] !== null || $b['bot_driver'] !== null;
        if (isset($in['driver'])) {
            $s = $stars($in['driver']['stars'] ?? null);
            if (! $hasDriver) {
                $fields['driver'] = 'This booking had no rider.';
            } elseif ($s === null) {
                $fields['driver'] = 'Choose from 1 to 5 stars for the rider.';
            } else {
                $rows[] = ['driver', $b['driver_id'], null, $s, $clean($in['driver']['comment'] ?? '')];
            }
        }
        if (! empty($in['products']) && is_array($in['products'])) {
            if ($b['service'] !== 'order') {
                $fields['products'] = 'Only Marketplace orders have products to review.';
            } else {
                $bought = array_column($this->db->table('booking_items')->select('product_id')->where('booking_id', $bookingId)->get()->getResultArray(), 'product_id');
                foreach (array_slice($in['products'], 0, 50) as $p) {
                    $pid = (string) ($p['id'] ?? '');
                    $s   = $stars($p['stars'] ?? null);
                    if (! in_array($pid, $bought, true)) {
                        $fields["products.{$pid}"] = 'You can only review products you ordered.';
                    } elseif ($s === null) {
                        $fields["products.{$pid}"] = 'Choose from 1 to 5 stars.';
                    } else {
                        $rows[] = ['product', $pid, $b['store_id'], $s, $clean($p['comment'] ?? '')];
                    }
                }
            }
        }
        if ($fields) {
            return ['ok' => false, 'code' => 422, 'error' => reset($fields), 'fields' => $fields];
        }
        if (! $rows) {
            return ['ok' => false, 'code' => 422, 'error' => 'Choose a star rating first.'];
        }

        $now = now_ms();
        $this->db->transStart();
        $products = [];
        foreach ($rows as [$type, $target, $store, $s, $comment]) {
            if ($type === 'driver') {
                // The booking keeps the rider's stars too (bots have no driver id to review).
                $this->db->table('bookings')->where('id', $bookingId)->update(['rating' => $s, 'rev' => Revision::next($this->db), 'updated_ms' => $now]);
                $this->db->table('booking_events')->insert(['booking_id' => $bookingId, 'event' => 'rated', 'status' => null, 'note' => (string) $s,
                    'actor_type' => $c->role, 'actor_ref' => $c->eventRef(), 'at_ms' => $now]);
                if ($target === null) {
                    continue;
                }
            } else {
                $products[] = $target;
            }
            $key = ['booking_id' => $bookingId, 'target_type' => $type, 'target_id' => $target];
            $old = $this->db->table('reviews')->where($key)->get()->getRow();
            if ($old) {
                $this->db->table('reviews')->where('id', $old->id)->update(['stars' => $s, 'comment' => $comment === '' ? null : $comment, 'updated_ms' => $now]);
            } else {
                $this->db->table('reviews')->insert($key + ['customer_id' => $c->userId, 'store_id' => $store, 'stars' => $s, 'comment' => $comment === '' ? null : $comment,
                    'is_hidden' => 0, 'created_ms' => $now, 'updated_ms' => $now]);
            }
        }
        $this->refreshProducts($products);
        if ($b['driver_id'] !== null) {
            $this->refreshDriver($b['driver_id']);
        }
        $this->db->transComplete();
        if (! $this->db->transStatus()) {
            return ['ok' => false, 'code' => 500, 'error' => 'Your review could not be saved. Please try again.'];
        }

        return ['ok' => true, 'reviews' => self::forBookings($this->db, [$bookingId])[$bookingId] ?? null];
    }

    /** The customer's own reviews per booking: { driver: {stars, comment}, products: {id: {stars, comment}} }. */
    public static function forBookings(BaseConnection $db, array $bookingIds): array
    {
        if (! $bookingIds) {
            return [];
        }
        $out = [];
        foreach ($db->table('reviews')->whereIn('booking_id', $bookingIds)->get()->getResultArray() as $r) {
            $one = ['stars' => (int) $r['stars'], 'comment' => (string) ($r['comment'] ?? ''), 'hidden' => (bool) $r['is_hidden']];
            if ($r['target_type'] === 'driver') {
                $out[$r['booking_id']]['driver'] = $one;
            } else {
                $out[$r['booking_id']]['products'][$r['target_id']] = $one;
            }
        }

        return $out;
    }

    /* ---------------- reading & moderation ---------------- */

    /**
     * Reviews of one product or driver, newest first. Customers see only
     * visible reviews, with a short name; admins see everything.
     */
    public function list(string $type, string $targetId, bool $admin = false, int $limit = 30): array
    {
        $q = $this->db->table('reviews r')->select('r.*, u.first_name, u.last_name')->join('users u', 'u.id = r.customer_id', 'left')
            ->where(['r.target_type' => $type, 'r.target_id' => $targetId]);
        if (! $admin) {
            $q->where('r.is_hidden', 0);
        }
        $rows = $q->orderBy('r.created_ms', 'DESC')->get($limit)->getResultArray();

        return array_map(static fn ($r) => [
            'id' => (int) $r['id'], 'stars' => (int) $r['stars'], 'comment' => (string) ($r['comment'] ?? ''),
            'name' => trim(($r['first_name'] ?? 'Customer') . ' ' . mb_substr((string) ($r['last_name'] ?? ''), 0, 1) . ($r['last_name'] ? '.' : '')),
            'at' => (int) $r['created_ms'], 'bookingId' => $admin ? $r['booking_id'] : null,
            'hidden' => (bool) $r['is_hidden'], 'hiddenReason' => $admin ? (string) ($r['hidden_reason'] ?? '') : '',
        ], $rows);
    }

    /** Star breakdown (5..1) of visible reviews. */
    public function breakdown(string $type, string $targetId): array
    {
        $out = [5 => 0, 4 => 0, 3 => 0, 2 => 0, 1 => 0];
        foreach ($this->db->query('SELECT stars, COUNT(*) AS n FROM reviews WHERE target_type = ? AND target_id = ? AND is_hidden = 0 GROUP BY stars', [$type, $targetId])->getResultArray() as $r) {
            $out[(int) $r['stars']] = (int) $r['n'];
        }

        return $out;
    }

    public function moderate(int $id, bool $hidden, string $reason = ''): array
    {
        $r = $this->db->table('reviews')->where('id', $id)->get()->getRowArray();
        if (! $r) {
            return ['ok' => false, 'code' => 404, 'error' => 'Review not found.'];
        }
        $reason = mb_substr(trim(strip_tags($reason)), 0, 190);
        if ($hidden && mb_strlen($reason) < 3) {
            return ['ok' => false, 'code' => 422, 'error' => 'Give a short reason for hiding it.', 'fields' => ['reason' => 'Give a short reason for hiding it.']];
        }
        $this->db->table('reviews')->where('id', $id)->update(['is_hidden' => $hidden ? 1 : 0, 'hidden_reason' => $hidden ? $reason : null, 'updated_ms' => now_ms()]);
        $this->afterChange($r);

        return ['ok' => true, 'review' => $r];
    }

    public function delete(int $id): array
    {
        $r = $this->db->table('reviews')->where('id', $id)->get()->getRowArray();
        if (! $r) {
            return ['ok' => false, 'code' => 404, 'error' => 'Review not found.'];
        }
        $this->db->table('reviews')->where('id', $id)->delete();
        if ($r['target_type'] === 'driver') {
            // The booking's own copy of the rider's stars goes too, so the customer can rate again.
            $this->db->table('bookings')->where('id', $r['booking_id'])->update(['rating' => null, 'rev' => Revision::next($this->db), 'updated_ms' => now_ms()]);
        }
        $this->afterChange($r);

        return ['ok' => true, 'review' => $r];
    }

    private function afterChange(array $r): void
    {
        if ($r['target_type'] === 'product') {
            $this->refreshProducts([$r['target_id']]);
        } else {
            $this->refreshDriver($r['target_id']);
        }
    }
}
