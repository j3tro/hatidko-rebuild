<?php

namespace App\Libraries;

use CodeIgniter\Database\BaseConnection;

/**
 * Reads bookings and turns rows into the exact object shape the UI models use
 * (see public/app/models/bookings.js): id, service, status, createdAt, timeline,
 * driver card, lines, charges, parcel, …
 */
class BookingRepository
{
    public const TERMINAL = ['completed', 'cancelled', 'no_rider_found'];

    public function __construct(private BaseConnection $db)
    {
    }

    /** @return list<array> client-shaped bookings, newest first */
    public function find(callable $where, ?int $limit = null): array
    {
        $q = $this->db->table('bookings');
        $where($q);
        $q->orderBy('created_ms', 'DESC');
        $rows = $limit ? $q->get($limit)->getResultArray() : $q->get()->getResultArray();

        return $this->present($rows);
    }

    public function one(string $id): ?array
    {
        $rows = $this->present($this->db->table('bookings')->where('id', $id)->get()->getResultArray());

        return $rows[0] ?? null;
    }

    public function row(string $id): ?array
    {
        return $this->db->table('bookings')->where('id', $id)->get()->getRowArray();
    }

    /** @param list<array> $rows raw `bookings` rows */
    public function present(array $rows): array
    {
        if (! $rows) {
            return [];
        }
        $ids = array_column($rows, 'id');

        $timeline = [];
        foreach ($this->db->table('booking_events')->select('booking_id, status, at_ms')
            ->whereIn('booking_id', $ids)->where('event', 'status')->orderBy('id')->get()->getResultArray() as $e) {
            $timeline[$e['booking_id']][] = ['status' => $e['status'], 'at' => (int) $e['at_ms']];
        }

        $lines = [];
        foreach ($this->db->table('booking_items')->whereIn('booking_id', $ids)->orderBy('sort')->get()->getResultArray() as $l) {
            if ($l['product_id'] !== null) {
                $lines[$l['booking_id']][] = [
                    'id' => $l['product_id'], 'name' => $l['name'], 'qty' => (int) $l['qty'],
                    'price' => Pricing::num($l['price']), 'total' => Pricing::num($l['total']),
                ];
            }
        }

        $driverIds = array_values(array_unique(array_filter(array_column($rows, 'driver_id'))));
        $drivers   = [];
        if ($driverIds) {
            foreach ($this->db->table('drivers d')->select('d.*, u.first_name, u.last_name')
                ->join('users u', 'u.id = d.user_id')->whereIn('d.id', $driverIds)->get()->getResultArray() as $d) {
                $drivers[$d['id']] = self::driverCard($d);
            }
        }

        $reviews = Reviews::forBookings($this->db, $ids);

        return array_map(function (array $r) use ($timeline, $lines, $drivers, $reviews) {
            $details = json_decode($r['details'], true) ?: [];
            $driver  = $r['driver_id'] ? ($drivers[$r['driver_id']] ?? null) : ($r['bot_driver'] ? json_decode($r['bot_driver'], true) : null);
            $b       = $details + [
                'id'          => $r['id'],
                'service'     => $r['service'],
                'status'      => $r['status'],
                'createdAt'   => (int) $r['created_ms'],
                'updatedAt'   => (int) $r['updated_ms'],
                'rev'         => (int) $r['rev'],
                'by'          => 'server',
                'dispatchAt'  => $r['dispatch_ms'] !== null ? (int) $r['dispatch_ms'] : null,
                'customerKey' => 'C' . $r['customer_id'],
                'driver'      => $driver,
                'rating'      => $r['rating'] !== null ? (int) $r['rating'] : null,
                'timeline'    => $timeline[$r['id']] ?? [],
                'payment'     => $r['payment'],
                'total'       => Pricing::num($r['total']),
            ];
            foreach (['vehicle' => 'vehicle', 'storeId' => 'store_id', 'cancelledBy' => 'cancelled_by', 'cancelReason' => 'cancel_reason', 'proof' => 'proof'] as $k => $col) {
                if ($r[$col] !== null) {
                    $b[$k] = $r[$col];
                }
            }
            foreach (['budget' => 'budget', 'receipt' => 'receipt', 'earning' => 'earning', 'serviceCharge' => 'service_charge'] as $k => $col) {
                if ($r[$col] !== null) {
                    $b[$k] = Pricing::num($r[$col]);
                }
            }
            if ($r['prep_minutes'] !== null) {
                $b['prepMinutes'] = (int) $r['prep_minutes'];
            }
            if ($r['service'] === 'order') {
                $b['lines'] = $lines[$r['id']] ?? [];
            }
            if (isset($reviews[$r['id']])) {
                $b['reviews'] = $reviews[$r['id']];
            }

            return $b;
        }, $rows);
    }

    /** Public driver card stored on a booking (same shape as models/driver.js driverCard). */
    public static function driverCard(array $d): array
    {
        return [
            'id' => $d['id'], 'name' => $d['first_name'] . ' ' . mb_substr($d['last_name'], 0, 1) . '.',
            'vehicle' => $d['vehicle'], 'model' => $d['model'], 'color' => $d['color'], 'plate' => $d['plate'],
            'lgu' => $d['lgu'], 'bot' => false,
            'rating' => isset($d['rating']) && $d['rating'] !== null ? round((float) $d['rating'], 1) : null, 'ratingCount' => (int) ($d['rating_count'] ?? 0),
        ];
    }
}
