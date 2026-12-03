<?php

namespace App\Database\Seeds;

use CodeIgniter\Database\Seeder;
use RuntimeException;

/**
 * Seeds the prototype's deterministic catalog: 20 categories, 15 areas, the tag
 * vocabularies, 50 stores (S001–S050) and 500 products (P0001–P0500).
 * Data comes from Seeds/data/catalog.json, exported from the prototype's own
 * catalog code by `node tools/export-catalog-fixture.mjs`.
 */
class CatalogSeeder extends Seeder
{
    public static function fixture(): array
    {
        $path = __DIR__ . '/data/catalog.json';
        $data = is_file($path) ? json_decode((string) file_get_contents($path), true) : null;
        if (! is_array($data) || count($data['stores'] ?? []) !== 50 || count($data['products'] ?? []) !== 500) {
            throw new RuntimeException('Catalog fixture missing or invalid. Run: node tools/export-catalog-fixture.mjs');
        }

        return $data;
    }

    public function run(): void
    {
        $f   = self::fixture();
        $now = date('Y-m-d H:i:s');

        $this->db->transStart();

        $this->db->table('categories')->ignore(true)->insertBatch(array_map(static fn ($c) => [
            'key' => $c['key'], 'label' => $c['label'], 'icon' => $c['icon'], 'type' => $c['type'], 'sort' => $c['sort'],
        ], $f['categories']));

        $this->db->table('service_areas')->ignore(true)->insertBatch(array_map(static fn ($a, $i) => ['name' => $a, 'sort' => $i + 1], $f['areas'], array_keys($f['areas'])));

        $this->db->table('tags')->ignore(true)->insertBatch(array_map(static fn ($t, $i) => ['tag' => $t['tag'], 'tag_group' => $t['group'], 'sort' => $i + 1], $f['tags'], array_keys($f['tags'])));

        $this->db->table('stores')->ignore(true)->insertBatch(array_map(static fn ($s) => [
            'id' => $s['id'], 'name' => $s['name'], 'type' => $s['type'], 'category_key' => $s['category'], 'area' => $s['area'],
            'rating' => $s['rating'], 'reviews' => $s['reviews'], 'eta_min' => $s['etaMin'], 'delivery_fee' => $s['deliveryFee'],
            'is_open' => $s['isOpen'] ? 1 : 0, 'photo' => $s['photo'], 'rev' => 0, 'created_at' => $now, 'updated_at' => $now,
        ], $f['stores']));

        $sort = [];
        $this->db->table('products')->ignore(true)->insertBatch(array_map(static function ($p) use (&$sort, $now) {
            $sort[$p['storeId']] = ($sort[$p['storeId']] ?? 0) + 1;

            return [
                'id' => $p['id'], 'store_id' => $p['storeId'], 'name' => $p['name'], 'type' => $p['type'], 'category_key' => $p['category'],
                'price' => $p['price'], 'is_available' => $p['available'] ? 1 : 0, 'image' => $p['image'], 'rating' => $p['rating'],
                'sold' => $p['sold'], 'description' => $p['description'], 'sort' => $sort[$p['storeId']], 'rev' => 0,
                'created_at' => $now, 'updated_at' => $now,
            ];
        }, $f['products']), null, 100);

        // Product tags: a tag may exist in both vocabularies; prefer the product's own type.
        $tagIds = [];
        foreach ($this->db->table('tags')->get()->getResultArray() as $t) {
            $tagIds[$t['tag_group']][$t['tag']] = (int) $t['id'];
        }
        $rows = [];
        foreach ($f['products'] as $p) {
            foreach (array_values($p['tags']) as $i => $tag) {
                $id = $tagIds[$p['type']][$tag] ?? $tagIds[$p['type'] === 'food' ? 'item' : 'food'][$tag] ?? null;
                if ($id === null) {
                    $this->db->table('tags')->ignore(true)->insert(['tag' => $tag, 'tag_group' => $p['type'], 'sort' => 999]);
                    $id                           = (int) $this->db->table('tags')->where(['tag' => $tag, 'tag_group' => $p['type']])->get()->getRow()->id;
                    $tagIds[$p['type']][$tag] = $id;
                }
                $rows[] = ['product_id' => $p['id'], 'tag_id' => $id, 'sort' => $i];
            }
        }
        foreach (array_chunk($rows, 500) as $chunk) {
            $this->db->table('product_tags')->ignore(true)->insertBatch($chunk);
        }

        $this->db->transComplete();
    }
}
