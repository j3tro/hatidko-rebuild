<?php

namespace App\Libraries;

use CodeIgniter\Database\BaseConnection;

/**
 * Marketplace catalog reads (same object shape as public/app/models/catalog.js)
 * and vendor edits (open/closed, availability, price) scoped to the vendor's store.
 */
class Catalog
{
    public function __construct(private BaseConnection $db)
    {
    }

    public function full(): array
    {
        $cats  = $this->db->table('categories')->orderBy('sort')->get()->getResultArray();
        $label = array_column($cats, 'label', 'key');

        $tags = [];
        foreach ($this->db->table('product_tags pt')->select('pt.product_id, t.tag')->join('tags t', 't.id = pt.tag_id')
            ->orderBy('pt.product_id')->orderBy('pt.sort')->get()->getResultArray() as $r) {
            $tags[$r['product_id']][] = $r['tag'];
        }

        $products = [];
        $byStore  = [];
        foreach ($this->db->table('products')->where('is_deleted', 0)->orderBy('id')->get()->getResultArray() as $p) {
            $products[]               = self::product($p, $label, $tags[$p['id']] ?? []);
            $byStore[$p['store_id']][] = $p['id'];
        }

        $stores = array_map(static fn ($s) => self::store($s, $label) + ['productIds' => $byStore[$s['id']] ?? []],
            $this->db->table('stores')->orderBy('id')->get()->getResultArray());

        return [
            'rev'            => Revision::current($this->db),
            'foodCategories' => array_values(array_map(static fn ($c) => ['key' => $c['key'], 'label' => $c['label'], 'icon' => $c['icon'], 'type' => 'food'], array_filter($cats, static fn ($c) => $c['type'] === 'food'))),
            'itemCategories' => array_values(array_map(static fn ($c) => ['key' => $c['key'], 'label' => $c['label'], 'icon' => $c['icon'], 'type' => 'item'], array_filter($cats, static fn ($c) => $c['type'] === 'item'))),
            'areas'          => array_column($this->db->table('service_areas')->orderBy('sort')->get()->getResultArray(), 'name'),
            'stores'         => $stores,
            'products'       => $products,
        ];
    }

    /**
     * Catalog changes committed after revision `since`. Products are sent as
     * full objects so a client can insert products a vendor just created;
     * `removed` carries the ids of soft-deleted products to drop.
     */
    public function changes(int $since): array
    {
        $out = ['stores' => [], 'products' => [], 'removed' => []];
        foreach ($this->db->table('stores')->where('rev >', $since)->get()->getResultArray() as $s) {
            $out['stores'][$s['id']] = ['isOpen' => (bool) $s['is_open']] + self::location($s);
        }

        $rows = $this->db->table('products')->where('rev >', $since)->orderBy('id')->get()->getResultArray();
        if ($rows) {
            $label = array_column($this->db->table('categories')->get()->getResultArray(), 'label', 'key');
            $ids   = array_column($rows, 'id');
            $tags  = [];
            foreach ($this->db->table('product_tags pt')->select('pt.product_id, t.tag')
                ->join('tags t', 't.id = pt.tag_id')->whereIn('pt.product_id', $ids)
                ->orderBy('pt.product_id')->orderBy('pt.sort')->get()->getResultArray() as $r) {
                $tags[$r['product_id']][] = $r['tag'];
            }
            foreach ($rows as $p) {
                if (! empty($p['is_deleted'])) {
                    $out['removed'][] = $p['id'];

                    continue;
                }
                $out['products'][$p['id']] = self::product($p, $label, $tags[$p['id']] ?? []);
            }
        }

        return $out;
    }

    public function setStoreOpen(Actor $a, string $storeId, bool $open): array
    {
        if (! $a->is('vendor') || $a->storeId !== $storeId) {
            return ['ok' => false, 'code' => 404, 'error' => 'Store not found.'];
        }

        return $this->write('stores', $storeId, ['is_open' => $open ? 1 : 0]);
    }

    /**
     * Vendor sets or updates the pin and address of their own store. The store
     * comes from the signed-in vendor, never from the request.
     */
    public function setStoreLocation(Actor $a, array $in): array
    {
        if (! $a->is('vendor') || ! $a->storeId) {
            return ['ok' => false, 'code' => 404, 'error' => 'Store not found.'];
        }
        $p      = Geo::point([$in['lat'] ?? null, $in['lng'] ?? null]);
        $fields = [];
        if (! $p) {
            $fields['lat'] = 'Drop the pin on your store location.';
        } elseif (! Geo::inService($p)) {
            $fields['lat'] = 'This location is outside the HatidKo service area (Philippines).';
        }
        $str = static fn (string $k, int $max) => mb_substr(trim((string) ($in[$k] ?? '')), 0, $max);
        $set = [
            'street_address' => $str('street', 160), 'barangay' => $str('barangay', 80), 'city' => $str('city', 80),
            'province' => $str('province', 80), 'postal_code' => $str('postalCode', 10), 'landmark' => $str('landmark', 120),
        ];
        if ($set['city'] === '') {
            $fields['city'] = 'Enter the city or municipality.';
        }
        if ($set['postal_code'] !== '' && ! preg_match('/^\d{4}$/', $set['postal_code'])) {
            $fields['postalCode'] = 'Postal codes in the Philippines have 4 digits.';
        }
        if ($fields) {
            return ['ok' => false, 'code' => 422, 'error' => 'Please check the store location.', 'fields' => $fields];
        }

        return $this->write('stores', $a->storeId, $set + ['lat' => $p[0], 'lng' => $p[1], 'location_updated_at' => date('Y-m-d H:i:s')]);
    }

    /** Store location as the apps see it. */
    public static function location(array $s): array
    {
        $has = $s['lat'] !== null && $s['lng'] !== null;

        return [
            'lat' => $has ? (float) $s['lat'] : null, 'lng' => $has ? (float) $s['lng'] : null,
            'address' => [
                'street' => (string) ($s['street_address'] ?? ''), 'barangay' => (string) ($s['barangay'] ?? ''), 'city' => (string) ($s['city'] ?? ''),
                'province' => (string) ($s['province'] ?? ''), 'postalCode' => (string) ($s['postal_code'] ?? ''), 'landmark' => (string) ($s['landmark'] ?? ''),
            ],
            'locationSetByVendor' => ! empty($s['location_updated_at']),
        ];
    }

    /** Create a product in the vendor's store (name, price, category, photo, tags). */
    public function createProduct(Actor $a, array $in): array
    {
        if (! $a->is('vendor') || ! $a->storeId) {
            return ['ok' => false, 'code' => 404, 'error' => 'Store not found.'];
        }
        $store = $this->db->table('stores')->where('id', $a->storeId)->get()->getRowArray();
        if (! $store) {
            return ['ok' => false, 'code' => 404, 'error' => 'Store not found.'];
        }

        $errors = self::validateProductInput($in, $store['type'], $this->categoryKeys($store['type']));
        if ($errors) {
            return ['ok' => false, 'code' => 422, 'error' => reset($errors), 'fields' => $errors];
        }

        $id    = $this->nextProductId();
        $image = null;
        if (! empty($in['image'])) {
            $image = $this->saveImage((string) $in['image'], $id);
            if ($image === false) {
                return ['ok' => false, 'code' => 422, 'error' => 'That photo could not be saved. Use a JPG, PNG or WebP under 5 MB.', 'fields' => ['image' => 'That photo could not be saved.']];
            }
        }

        $now  = date('Y-m-d H:i:s');
        $sort = (int) ($this->db->table('products')->select('MAX(sort) AS m', false)->where('store_id', $a->storeId)->get()->getRow()->m ?? 0) + 1;

        $this->db->transStart();
        $rev = Revision::next($this->db);
        $this->db->table('products')->insert([
            'id'           => $id,
            'store_id'     => $a->storeId,
            'name'         => trim((string) $in['name']),
            'type'         => $store['type'],
            'category_key' => (string) $in['category'],
            'price'        => round((float) $in['price'], 2),
            'is_available' => filter_var($in['available'] ?? true, FILTER_VALIDATE_BOOL) ? 1 : 0,
            'image'        => $image,
            'rating'       => 0,
            'sold'         => 0,
            'description'  => trim((string) ($in['description'] ?? '')),
            'sort'         => $sort,
            'is_deleted'   => 0,
            'rev'          => $rev,
            'created_at'   => $now,
            'updated_at'   => $now,
        ]);
        $this->replaceTags($id, self::normalizeTags($in['tags'] ?? [], $this->categoryLabel((string) $in['category'])), $store['type']);
        $this->db->transComplete();

        return ['ok' => true, 'id' => $id, 'rev' => $rev, 'changes' => $this->changes($rev - 1)];
    }

    /** Update any editable product field. Tags and photo are handled separately. */
    public function setProduct(Actor $a, string $productId, array $patch): array
    {
        $p = $this->db->table('products')->where('id', $productId)->get()->getRowArray();
        if (! $a->is('vendor') || ! $p || $p['store_id'] !== $a->storeId || ! empty($p['is_deleted'])) {
            return ['ok' => false, 'code' => 404, 'error' => 'Product not found.'];
        }

        $set    = [];
        $errors = [];
        $removeImage = false;

        if (array_key_exists('available', $patch)) {
            $set['is_available'] = filter_var($patch['available'], FILTER_VALIDATE_BOOL) ? 1 : 0;
        }
        if (array_key_exists('price', $patch)) {
            $err = self::validatePrice($patch['price']);
            if ($err) {
                $errors['price'] = $err;
            } else {
                $set['price'] = round((float) $patch['price'], 2);
            }
        }
        if (array_key_exists('name', $patch)) {
            $name = trim((string) $patch['name']);
            if (mb_strlen($name) < 2 || mb_strlen($name) > 80) {
                $errors['name'] = 'Enter a product name (2 to 80 characters).';
            } else {
                $set['name'] = $name;
            }
        }
        if (array_key_exists('category', $patch)) {
            $category = trim((string) $patch['category']);
            if (! in_array($category, $this->categoryKeys($p['type']), true)) {
                $errors['category'] = 'Choose a category for this product.';
            } else {
                $set['category_key'] = $category;
            }
        }
        if (array_key_exists('description', $patch)) {
            $description = trim((string) $patch['description']);
            if (mb_strlen($description) > 400) {
                $errors['description'] = 'Keep the description under 400 characters.';
            } else {
                $set['description'] = $description;
            }
        }
        if (array_key_exists('image', $patch)) {
            // Handle the photo only after every other field validates, so a
            // rejected form never destroys the product's current photo.
            $removeImage = (string) $patch['image'] === '';
        }
        if ($errors) {
            return ['ok' => false, 'code' => 422, 'error' => reset($errors), 'fields' => $errors];
        }

        if (array_key_exists('image', $patch)) {
            if ($removeImage) {
                $set['image'] = null;
            } else {
                $image = $this->saveImage((string) $patch['image'], $productId);
                if ($image === false) {
                    return ['ok' => false, 'code' => 422, 'error' => 'That photo could not be saved. Use a JPG, PNG or WebP under 5 MB.', 'fields' => ['image' => 'That photo could not be saved.']];
                }
                $set['image'] = $image;
            }
        }

        $tagsProvided = array_key_exists('tags', $patch);
        if (! $set && ! $tagsProvided) {
            return ['ok' => false, 'code' => 422, 'error' => 'Nothing to change.'];
        }

        $now = date('Y-m-d H:i:s');
        $this->db->transStart();
        $rev = Revision::next($this->db);
        $set['rev']        = $rev;
        $set['updated_at'] = $now;
        $this->db->table('products')->where('id', $productId)->update($set);
        if ($tagsProvided) {
            $this->replaceTags($productId, self::normalizeTags($patch['tags'], $this->categoryLabel((string) ($set['category_key'] ?? $p['category_key']))), $p['type']);
        }
        $this->db->transComplete();
        if ($removeImage) {
            $this->deleteUploadedImage($productId);
        }

        return ['ok' => true, 'rev' => $rev, 'changes' => $this->changes($rev - 1)];
    }

    /** Soft-delete a product so open apps receive a `removed` id. */
    public function deleteProduct(Actor $a, string $productId): array
    {
        $p = $this->db->table('products')->select('store_id')->where('id', $productId)->get()->getRowArray();
        if (! $a->is('vendor') || ! $p || $p['store_id'] !== $a->storeId) {
            return ['ok' => false, 'code' => 404, 'error' => 'Product not found.'];
        }

        $this->db->transStart();
        $rev = Revision::next($this->db);
        $this->db->table('products')->where('id', $productId)->update([
            'is_deleted' => 1,
            'rev'        => $rev,
            'updated_at' => date('Y-m-d H:i:s'),
        ]);
        $this->db->transComplete();
        $this->deleteUploadedImage($productId);

        return ['ok' => true, 'rev' => $rev, 'changes' => $this->changes($rev - 1)];
    }

    public static function validatePrice(mixed $value): string
    {
        $s = trim((string) $value);
        if ($s === '' || ! is_numeric($s)) {
            return 'Enter a price in pesos.';
        }
        $n = (float) $s;
        if ($n < 1) {
            return 'Price must be at least ₱1.00.';
        }
        if ($n > 100000) {
            return 'Price must be ₱100,000 or less.';
        }
        if (abs(round($n * 100) - $n * 100) > 1e-6) {
            return 'Use at most 2 decimal places.';
        }

        return '';
    }

    /** Field validation shared by create and edit. Returns field => message. */
    public static function validateProductInput(array $in, string $type, array $categories): array
    {
        $errors = [];
        $name   = trim((string) ($in['name'] ?? ''));
        if (mb_strlen($name) < 2 || mb_strlen($name) > 80) {
            $errors['name'] = 'Enter a product name (2 to 80 characters).';
        }
        $price = self::validatePrice($in['price'] ?? '');
        if ($price) {
            $errors['price'] = $price;
        }
        if (! in_array((string) ($in['category'] ?? ''), $categories, true)) {
            $errors['category'] = 'Choose a category for this product.';
        }
        if (mb_strlen(trim((string) ($in['description'] ?? ''))) > 400) {
            $errors['description'] = 'Keep the description under 400 characters.';
        }

        return $errors;
    }

    private function categoryKeys(string $type): array
    {
        return array_column($this->db->table('categories')->select('key')->where('type', $type)->get()->getResultArray(), 'key');
    }

    private function categoryLabel(string $key): string
    {
        $row = $this->db->table('categories')->select('label')->where('key', $key)->get()->getRow();

        return $row ? (string) $row->label : '';
    }

    private function nextProductId(): string
    {
        $n = (int) ($this->db->query('SELECT MAX(CAST(SUBSTRING(id, 2) AS UNSIGNED)) AS n FROM products')->getRow()->n ?? 0);

        return 'P' . str_pad((string) ($n + 1), 4, '0', STR_PAD_LEFT);
    }

    /** Trim tags, drop blanks/duplicates, cap at 8, and fall back to the category label. */
    public static function normalizeTags(mixed $tags, string $fallback): array
    {
        if (is_string($tags)) {
            $tags = explode(',', $tags);
        }
        $out = [];
        foreach ((array) $tags as $tag) {
            $tag = trim((string) $tag);
            if ($tag !== '' && ! in_array($tag, $out, true)) {
                $out[] = $tag;
            }
        }
        if (! $out && $fallback !== '') {
            $out[] = $fallback;
        }

        return array_slice($out, 0, 8);
    }

    private function replaceTags(string $productId, array $tags, string $type): void
    {
        $this->db->table('product_tags')->where('product_id', $productId)->delete();
        foreach (array_values($tags) as $i => $tag) {
            $row = $this->db->table('tags')->where(['tag' => $tag, 'tag_group' => $type])->get()->getRow();
            if (! $row) {
                $row = $this->db->table('tags')->where('tag', $tag)->get()->getRow();
            }
            if ($row) {
                $tagId = (int) $row->id;
            } else {
                $this->db->table('tags')->insert(['tag' => $tag, 'tag_group' => $type, 'sort' => 999]);
                $tagId = (int) $this->db->insertID();
            }
            $this->db->table('product_tags')->insert(['product_id' => $productId, 'tag_id' => $tagId, 'sort' => $i]);
        }
    }

    /**
     * Store a resized data-URL photo from the app. Only JPEG/PNG/WebP are
     * accepted, capped at 5 MB, and written under public/uploads/products with
     * a filename derived from the product id (never from user input).
     */
    private function saveImage(string $dataUrl, string $productId): string|false
    {
        if (! preg_match('#^data:image/(jpeg|png|webp);base64,([A-Za-z0-9+/=\s]+)$#', $dataUrl, $m)) {
            return false;
        }
        $bin = base64_decode(preg_replace('/\s+/', '', $m[2]), true);
        if ($bin === false || strlen($bin) < 64 || strlen($bin) > 5 * 1024 * 1024) {
            return false;
        }

        $dir = FCPATH . 'uploads/products';
        if (! is_dir($dir) && ! mkdir($dir, 0775, true) && ! is_dir($dir)) {
            return false;
        }
        $ext = $m[1] === 'jpeg' ? 'jpg' : $m[1];
        $path = $dir . '/' . $productId . '.' . $ext;
        $tmp  = $path . '.tmp';
        if (file_put_contents($tmp, $bin) === false) {
            return false;
        }
        // Keep the current photo until the new bytes are safely on disk.
        $this->deleteUploadedImage($productId);
        if (! rename($tmp, $path)) {
            @unlink($tmp);

            return false;
        }

        return 'uploads/products/' . $productId . '.' . $ext;
    }

    private function deleteUploadedImage(string $productId): void
    {
        foreach (['jpg', 'jpeg', 'png', 'webp'] as $ext) {
            $file = FCPATH . 'uploads/products/' . $productId . '.' . $ext;
            if (is_file($file)) {
                @unlink($file);
            }
        }
    }

    private function write(string $table, string $id, array $set): array
    {
        $this->db->transStart();
        $set['rev']        = Revision::next($this->db);
        $set['updated_at'] = date('Y-m-d H:i:s');
        $this->db->table($table)->where('id', $id)->update($set);
        $this->db->transComplete();

        return ['ok' => true, 'rev' => $set['rev'], 'changes' => $this->changes($set['rev'] - 1)];
    }

    public static function store(array $s, array $label): array
    {
        return [
            'id' => $s['id'], 'name' => $s['name'], 'type' => $s['type'], 'category' => $s['category_key'],
            'categoryLabel' => $label[$s['category_key']] ?? '', 'area' => $s['area'], 'rating' => (float) $s['rating'],
            'reviews' => (int) $s['reviews'], 'etaMin' => (int) $s['eta_min'], 'deliveryFee' => Pricing::num($s['delivery_fee']),
            'isOpen' => (bool) $s['is_open'], 'photo' => $s['photo'], 'demo' => true,
        ] + self::location($s);
    }

    public static function product(array $p, array $label, array $tags): array
    {
        return [
            'id' => $p['id'], 'vendorId' => $p['store_id'], 'name' => $p['name'], 'type' => $p['type'], 'category' => $p['category_key'],
            'categoryLabel' => $label[$p['category_key']] ?? '', 'tags' => $tags, 'price' => Pricing::num($p['price']),
            'available' => (bool) $p['is_available'], 'image' => $p['image'], 'rating' => (float) $p['rating'],
            'sold' => (int) $p['sold'], 'description' => $p['description'],
        ];
    }
}
