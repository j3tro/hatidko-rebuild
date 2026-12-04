<?php

namespace App\Database\Seeds;

use CodeIgniter\Database\Seeder;

/**
 * Map demo data for the service town: Tanauan, Leyte. Repeatable:
 *  - map_places: Tanauan landmarks and barangays (inserted once by name).
 *    Rows from the earlier Metro Manila demo (anything north of 12.5° N) are removed;
 *  - stores: a road-side pin in Tanauan for every store with no pin or a pin outside
 *    Tanauan (a vendor's own pin inside Tanauan is never overwritten);
 *  - drivers: a starting position in Tanauan for demo drivers that have none or are outside it.
 * Landmark coordinates come from OpenStreetMap. Store pins are random points snapped to the
 * nearest road (OSRM) and named by reverse geocoding (Photon), generated once and kept here so
 * every seed is the same. They are demo positions, not real store addresses.
 */
class MapSeeder extends Seeder
{
    /** Tanauan town centre (public plaza). Same as Config\Map default. */
    public const CENTER = [11.1112, 125.0169];

    /** Inside this box counts as "in Tanauan". [minLat, maxLat, minLng, maxLng] */
    public const BOX = [11.03, 11.17, 124.93, 125.06];

    /** [name, kind, address, lat, lng] */
    public const PLACES = [
        // Barangays (stores.area uses "<barangay>, Tanauan")
        ['Poblacion, Tanauan', 'area', 'Poblacion, Tanauan, Leyte', 11.1112, 125.0169],
        ['Pago, Tanauan', 'area', 'Pago, Tanauan, Leyte', 11.0995, 124.9930],
        ['Cabuynan, Tanauan', 'area', 'Cabuynan, Tanauan, Leyte', 11.0800, 125.0200],
        ['Tugop, Tanauan', 'area', 'Tugop, Tanauan, Leyte', 11.0829, 125.0023],
        ['Camire, Tanauan', 'area', 'Camire, Tanauan, Leyte', 11.1179, 124.9918],
        ['Kiling, Tanauan', 'area', 'Kiling, Tanauan, Leyte', 11.0863, 124.9797],
        ['Malaguicay, Tanauan', 'area', 'Malaguicay, Tanauan, Leyte', 11.0955, 124.9889],
        ['Amanluran, Tanauan', 'area', 'Amanluran, Tanauan, Leyte', 11.0880, 125.0150],
        ['San Antonio, Tanauan', 'area', 'San Antonio, Tanauan, Leyte', 11.0960, 125.0050],
        // Landmarks (also the booking forms' quick places)
        ['Tanauan Public Plaza', 'landmark', 'Constitution St, Poblacion, Tanauan, Leyte', 11.11153, 125.01697],
        ['Tanauan Municipal Hall', 'landmark', 'Poblacion, Tanauan, Leyte', 11.11068, 125.01637],
        ['Tanauan New Public Market', 'landmark', 'Real St, Poblacion, Tanauan, Leyte', 11.10940, 125.01922],
        ['J & F Mall (Puregold Tanauan)', 'landmark', 'Don Dionisio St, Poblacion, Tanauan, Leyte', 11.10941, 125.01738],
        ['St. Vincent Ferrer Parish Church', 'landmark', 'Poblacion, Tanauan, Leyte', 11.10739, 125.01358],
        ['Tanauan National High School', 'landmark', 'Imperio St, Poblacion, Tanauan, Leyte', 11.10505, 125.01415],
        ['Tanauan I Central School', 'landmark', 'Don Pedro St, Poblacion, Tanauan, Leyte', 11.11084, 125.01696],
        ['Tanauan II Central School', 'landmark', 'Constitution St, Poblacion, Tanauan, Leyte', 11.10616, 125.01446],
        ['Tanauan Police Station', 'landmark', 'Real St, Poblacion, Tanauan, Leyte', 11.11027, 125.01821],
        ['Tanauan Fire Station', 'landmark', 'Real St, Poblacion, Tanauan, Leyte', 11.11058, 125.01846],
        ['Mercury Drug Tanauan', 'landmark', 'Real St, Poblacion, Tanauan, Leyte', 11.10935, 125.02086],
        ['Remlit Hotel', 'landmark', 'E. Ramos St, Poblacion, Tanauan, Leyte', 11.11001, 125.01698],
        ['Yolanda Memorial Park', 'landmark', 'Poblacion, Tanauan, Leyte', 11.11984, 125.01626],
        ['San Roque Church, Tanauan', 'landmark', 'Poblacion, Tanauan, Leyte', 11.10946, 125.02133],
        ['Tanauan School of Arts and Trade (Cabuynan)', 'landmark', 'Maharlika Highway, Cabuynan, Tanauan, Leyte', 11.07723, 125.02268],
        ['Barangay Pago Health Center', 'landmark', 'Pago, Tanauan, Leyte', 11.10584, 125.00202],
        ['Kiling National High School', 'landmark', 'Tanauan-Dagami Road, Tanauan, Leyte', 11.08103, 124.97509],
        ['Tugop Elementary School', 'landmark', 'F. Montejo Road, Tugop, Tanauan, Leyte', 11.08291, 125.00227],
        ['Camire Elementary School', 'landmark', 'Camire, Tanauan, Leyte', 11.11786, 124.99175],
    ];

    /** Store pins S001…S050: [lat, lng, street, barangay] (random, road-snapped). */
    public const STORE_PINS = [
        [11.077002, 125.000537, "F. Montejo Road", "Amanluran"],
        [11.106517, 125.015328, "Don Guillermo Street", "Poblacion"],
        [11.110393, 125.016017, "Real Street", "Poblacion"],
        [11.1133, 125.010109, "", "Poblacion"],
        [11.112586, 125.020898, "Diversion road Buntay tanauan leyte", "Poblacion"],
        [11.118593, 125.020139, "", "Poblacion"],
        [11.106077, 125.020889, "", "Poblacion"],
        [11.117727, 125.019738, "", "Poblacion"],
        [11.110478, 125.021954, "Santiago Street", "Poblacion"],
        [11.118913, 125.0168, "Maharlika Highway", "Poblacion"],
        [11.106321, 125.004396, "Tanauan-Dagami Road", "Pago"],
        [11.115005, 125.01048, "", "Poblacion"],
        [11.100934, 124.986038, "Tanauan-Dagami Road", "Pago"],
        [11.106246, 125.020377, "Maharlika Highway", "Poblacion"],
        [11.109407, 125.021396, "Aguinaldo Street", "Poblacion"],
        [11.105236, 125.011314, "F. Montejo Road", "Poblacion"],
        [11.118665, 124.979797, "Tanauan-Dagami Road", "Pago"],
        [11.09985, 124.993095, "Tanauan - Dagami Road", "Pago"],
        [11.107419, 125.018174, "Don Lorenzo Street", "Poblacion"],
        [11.103097, 125.015053, "F. Montejo Road", "Poblacion"],
        [11.111544, 125.013994, "Imelda Street", "Poblacion"],
        [11.111737, 125.01652, "Constitution Street", "Poblacion"],
        [11.104111, 125.017159, "F. Montejo Road", "Poblacion"],
        [11.115427, 124.974257, "", "San Antonio"],
        [11.109725, 125.017702, "Don Dionisio Street", "Poblacion"],
        [11.109687, 125.011076, "Tanauan-Dagami Road", "Pago"],
        [11.116453, 125.014385, "", "Poblacion"],
        [11.109967, 125.011639, "San Miguel", "Pago"],
        [11.113133, 125.017907, "Constitution Street", "Poblacion"],
        [11.110158, 125.017527, "Real", "Poblacion"],
        [11.108715, 125.00912, "Tanauan-Dagami Road", "Pago"],
        [11.109224, 125.011862, "Tanauan-Dagami Road", "Pago"],
        [11.105583, 125.01316, "Imperio Street", "Poblacion"],
        [11.117238, 125.015952, "", "Poblacion"],
        [11.115818, 125.018962, "Magay Barangay Road", "Poblacion"],
        [11.117203, 125.017511, "Maharlika Highway", "Poblacion"],
        [11.084253, 125.015862, "", "Cabuynan"],
        [11.108236, 125.020752, "Maharlika Highway", "Poblacion"],
        [11.093102, 124.992246, "Tanauan-Dagami Road", "Pago"],
        [11.112865, 125.019315, "Maharlika Highway", "Poblacion"],
        [11.107599, 125.011938, "Havana", "Poblacion"],
        [11.10149, 124.996231, "Tanauan-Dagami Road", "Poblacion"],
        [11.117224, 125.01966, "", "Poblacion"],
        [11.099357, 124.981816, "Tanauan-Dagami Road", "Pago"],
        [11.108458, 125.015614, "Amarilla Street", "Poblacion"],
        [11.10714, 125.019414, "Alfonso Street", "Poblacion"],
        [11.107337, 125.013693, "Banadera", "Poblacion"],
        [11.098622, 124.987341, "Tanauan - Dagami Road", "Pago"],
        [11.115967, 125.01442, "", "Poblacion"],
        [11.103638, 125.017773, "Maharlika Highway", "Poblacion"],
    ];

    /** Demo driver starting points (on roads around the town). */
    private const DRIVER_START = [
        'D001' => [11.112865, 125.019315], 'D002' => [11.108236, 125.020752], 'D003' => [11.107599, 125.011938],
        'D004' => [11.093102, 124.992246], 'D005' => [11.084253, 125.015862],
    ];

    /** Default quick-search places (also set by migration 000011 on existing databases). */
    public const QUICK = ['Tanauan Public Plaza', 'Tanauan New Public Market', 'J & F Mall (Puregold Tanauan)', 'Tanauan Municipal Hall', 'St. Vincent Ferrer Parish Church', 'Tanauan National High School'];

    public static function inTanauan(?float $lat, ?float $lng): bool
    {
        return $lat !== null && $lng !== null && $lat >= self::BOX[0] && $lat <= self::BOX[1] && $lng >= self::BOX[2] && $lng <= self::BOX[3];
    }

    public function run(): void
    {
        $this->db->transStart();

        // Places from the earlier Metro Manila demo are not in the service town any more.
        $this->db->table('map_places')->where('lat >', 12.5)->delete();
        $this->db->table('map_places')->ignore(true)->insertBatch(array_map(static fn ($p, $i) => [
            'name' => $p[0], 'kind' => $p[1], 'address' => $p[2], 'lat' => $p[3], 'lng' => $p[4], 'sort' => $i + 1,
        ], self::PLACES, array_keys(self::PLACES)));
        // First run only: a few landmarks as quick-search places (admins change them later).
        if ($this->db->query("SHOW COLUMNS FROM map_places LIKE 'is_quick'")->getResultArray() && ! $this->db->table('map_places')->where('is_quick', 1)->countAllResults()) {
            foreach (self::QUICK as $i => $name) {
                $this->db->table('map_places')->where('name', $name)->update(['is_quick' => 1, 'quick_sort' => $i + 1]);
            }
        }

        $rev = null; // open apps receive moved stores through the catalog sync
        foreach ($this->db->table('stores')->select('id, lat, lng')->orderBy('id')->get()->getResultArray() as $i => $s) {
            if (self::inTanauan($s['lat'] !== null ? (float) $s['lat'] : null, $s['lng'] !== null ? (float) $s['lng'] : null)) {
                continue;
            }
            $n = (int) preg_replace('/\D/', '', $s['id']);
            [$lat, $lng, $street, $brgy] = self::STORE_PINS[(($n ?: $i + 1) - 1) % count(self::STORE_PINS)];
            $this->db->table('stores')->where('id', $s['id'])->update([
                'lat' => $lat, 'lng' => $lng, 'street_address' => $street, 'barangay' => $brgy, 'city' => 'Tanauan',
                'province' => 'Leyte', 'postal_code' => '6502', 'landmark' => '', 'area' => $brgy . ', Tanauan',
                'location_updated_at' => null, // approximate until the vendor confirms it
                'rev' => $rev ??= \App\Libraries\Revision::next($this->db),
            ]);
        }

        foreach (self::DRIVER_START as $id => [$lat, $lng]) {
            $d = $this->db->table('drivers')->select('lat, lng')->where('id', $id)->get()->getRowArray();
            if ($d && ! self::inTanauan($d['lat'] !== null ? (float) $d['lat'] : null, $d['lng'] !== null ? (float) $d['lng'] : null)) {
                $this->db->table('drivers')->where('id', $id)->update(['lat' => $lat, 'lng' => $lng, 'heading' => null, 'speed' => null, 'accuracy' => null, 'location_ms' => null]);
            }
        }

        $this->db->transComplete();
    }
}
