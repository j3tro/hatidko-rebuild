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
            'badges'         => self::badgeRules($this->db),
        ];
    }

    /**
     * Catalog changes committed after revision `since`. Products are sent as
     * full objects so a client can insert products a vendor just created;
     * `removed` carries the ids of soft-deleted products to drop.
     */
    public function changes(int $since): array
    {
        $out    = ['stores' => [], 'products' => [], 'removed' => []];
        $stores = $this->db->table('stores')->where('rev >', $since)->get()->getResultArray();
        if ($stores) {
            // Full store objects, so apps can add stores vendors just created.
            $label = array_column($this->db->table('categories')->get()->getResultArray(), 'label', 'key');
            foreach ($stores as $s) {
                $out['stores'][$s['id']] = self::store($s, $label);
            }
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

    /**
     * Who may change a store: its vendor (only the store they are signed in to,
     * which Auth already checked they own) or an admin (the controller checks the
     * admin permission first).
     */
    private function canManage(Actor $a, ?string $storeId): bool
    {
        if (! $storeId) {
            return false;
        }
        if ($a->is('admin')) {
            return true;
        }

        return $a->is('vendor') && $a->storeId === $storeId;
    }

    public function setStoreOpen(Actor $a, ?string $storeId, bool $open): array
    {
        if (! $this->canManage($a, $storeId) || ! $this->db->table('stores')->where('id', $storeId)->countAllResults()) {
            return ['ok' => false, 'code' => 404, 'error' => 'Store not found.'];
        }
        if ($open) {
            // A store can open once customers can find it and order something.
            $s = $this->db->table('stores')->select('lat, is_suspended')->where('id', $storeId)->get()->getRow();
            if ($s && ! empty($s->is_suspended)) {
                return ['ok' => false, 'code' => 422, 'reason' => 'suspended', 'error' => $a->is('admin') ? 'Lift the suspension before opening this store.' : 'HatidKo suspended this store. Contact support to reopen it.'];
            }
            if ($s && $s->lat === null) {
                return ['ok' => false, 'code' => 422, 'reason' => 'no_location', 'error' => 'Set your store location before opening, so riders can find you.'];
            }
            if (! $this->db->table('products')->where(['store_id' => $storeId, 'is_deleted' => 0])->countAllResults()) {
                return ['ok' => false, 'code' => 422, 'reason' => 'no_products', 'error' => 'Add at least one product before opening your store.'];
            }
        }

        return $this->write('stores', $storeId, ['is_open' => $open ? 1 : 0]);
    }

    /** Most stores one vendor account can create. */
    public const MAX_STORES_PER_VENDOR = 5;

    /** The stores a vendor manages: id, name, type, area, open, product count. */
    public function vendorStores(int $userId): array
    {
        $rows = $this->db->table('vendor_stores vs')->select('s.id, s.name, s.type, s.area, s.is_open, s.lat, (SELECT COUNT(*) FROM products p WHERE p.store_id = s.id AND p.is_deleted = 0) AS products', false)
            ->join('stores s', 's.id = vs.store_id')->where('vs.user_id', $userId)->orderBy('s.id')->get()->getResultArray();

        return array_map(static fn ($s) => ['id' => $s['id'], 'name' => $s['name'], 'type' => $s['type'], 'area' => $s['area'],
            'isOpen' => (bool) $s['is_open'], 'hasLocation' => $s['lat'] !== null, 'products' => (int) $s['products']], $rows);
    }

    /**
     * A vendor creates a store they own. It starts closed, with no location and no
     * products; the vendor sets the pin and adds products, then opens it.
     */
    public function createStore(Actor $a, array $in, bool $noOwner = false): array
    {
        if (! $a->is('vendor')) {
            return ['ok' => false, 'code' => 403, 'error' => 'Only vendor accounts can create stores.'];
        }
        $name = trim(preg_replace('/\s+/', ' ', strip_tags((string) ($in['name'] ?? ''))));
        $type = (string) ($in['type'] ?? '');
        $cat  = (string) ($in['category'] ?? '');
        $eta  = $in['etaMin'] ?? 20;
        $e    = [];
        if (mb_strlen($name) < 3 || mb_strlen($name) > 60) {
            $e['name'] = 'Store name needs 3 to 60 characters.';
        } elseif ($this->db->table('stores')->where('name', $name)->countAllResults()) {
            $e['name'] = 'A store with this name already exists. Add your branch or area to the name.';
        }
        if (! in_array($type, ['food', 'item'], true)) {
            $e['type'] = 'Choose whether you sell food or items.';
        } elseif (! in_array($cat, $this->categoryKeys($type), true)) {
            $e['category'] = 'Choose a category for your store.';
        }
        if (! is_numeric($eta) || (int) $eta < 5 || (int) $eta > 90) {
            $e['etaMin'] = 'Preparation time must be from 5 to 90 minutes.';
        }
        $owned = $noOwner ? 0 : $this->db->table('vendor_stores')->where('user_id', $a->userId)->countAllResults();
        if ($owned >= self::MAX_STORES_PER_VENDOR) {
            return ['ok' => false, 'code' => 422, 'error' => 'You can manage up to ' . self::MAX_STORES_PER_VENDOR . ' stores with one account.'];
        }
        if ($e) {
            return ['ok' => false, 'code' => 422, 'error' => 'Please check the highlighted fields.', 'fields' => $e];
        }

        $this->db->transStart();
        $id  = $this->nextStoreId();
        $now = date('Y-m-d H:i:s');
        $this->db->table('stores')->insert([
            'id' => $id, 'name' => $name, 'type' => $type, 'category_key' => $cat, 'area' => 'Tanauan, Leyte',
            'rating' => 0, 'reviews' => 0, 'eta_min' => (int) $eta, 'delivery_fee' => 0, 'is_open' => 0, 'photo' => null,
            'rev' => Revision::next($this->db), 'created_at' => $now, 'updated_at' => $now,
        ]);
        if (! $noOwner) {
            $this->db->table('vendor_stores')->insert(['user_id' => $a->userId, 'store_id' => $id]);
        }
        $this->db->transComplete();
        if (! $this->db->transStatus()) {
            return ['ok' => false, 'code' => 500, 'error' => 'We could not create your store. Please try again.'];
        }
        $row   = $this->db->table('stores')->where('id', $id)->get()->getRowArray();
        $label = [$cat => $this->categoryLabel($cat)];

        return ['ok' => true, 'store' => self::store($row, $label) + ['productIds' => []]];
    }

    /**
     * Admin creates a store: name, type, category, etaMin and an optional vendor
     * owner (`ownerId`, a vendor account with fewer than the maximum stores).
     * Like a vendor's new store it starts closed, without a pin or products.
     */
    public function adminCreateStore(array $in): array
    {
        $owner   = null;
        $ownerId = (int) ($in['ownerId'] ?? 0);
        if ($ownerId) {
            $owner = $this->db->table('users')->where(['id' => $ownerId, 'role' => 'vendor'])->get()->getRowArray();
            if (! $owner) {
                return ['ok' => false, 'code' => 422, 'error' => 'Choose a vendor account as the owner.', 'fields' => ['ownerId' => 'Choose a vendor account as the owner.']];
            }
            if ($this->db->table('vendor_stores')->where('user_id', $ownerId)->countAllResults() >= self::MAX_STORES_PER_VENDOR) {
                return ['ok' => false, 'code' => 422, 'error' => 'That vendor already manages the maximum of ' . self::MAX_STORES_PER_VENDOR . ' stores.', 'fields' => ['ownerId' => 'This vendor already has ' . self::MAX_STORES_PER_VENDOR . ' stores.']];
            }
        }
        // Same rules and insert as a vendor's own new store, as that vendor (or nobody).
        $actor = new Actor(role: 'vendor', userId: $ownerId ?: 0);
        $res   = $this->createStore($actor, $in, $ownerId === 0);
        if ($res['ok']) {
            $res['ownerName'] = $owner ? trim($owner['first_name'] . ' ' . $owner['last_name']) : null;
        }

        return $res;
    }

    private function nextStoreId(): string
    {
        $n = (int) ($this->db->query('SELECT MAX(CAST(SUBSTRING(id, 2) AS UNSIGNED)) AS n FROM stores')->getRow()->n ?? 0);

        return 'S' . str_pad((string) ($n + 1), 3, '0', STR_PAD_LEFT);
    }

    /**
     * Vendor sets or updates the pin and address of their own store. The store
     * comes from the signed-in vendor, never from the request.
     */
    public function setStoreLocation(Actor $a, array $in, ?string $storeId = null): array
    {
        $storeId ??= $a->storeId;
        if (! $this->canManage($a, $storeId) || ! $this->db->table('stores')->where('id', $storeId)->countAllResults()) {
            return ['ok' => false, 'code' => 404, 'error' => 'Store not found.'];
        }
        $p      = Geo::point([$in['lat'] ?? null, $in['lng'] ?? null]);
        $fields = [];
        if (! $p) {
            $fields['lat'] = 'Drop the pin on your store location.';
        } elseif (! Geo::inService($p)) {
            $fields['lat'] = 'This location is outside the HatidKo service area.';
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

        // The short area shown on store cards ("Poblacion, Tanauan") follows the address.
        $area = implode(', ', array_filter([$set['barangay'], $set['city']]));
        if ($area !== '') {
            $set['area'] = mb_substr($area, 0, 80);
        }

        return $this->write('stores', $storeId, $set + ['lat' => $p[0], 'lng' => $p[1], 'location_updated_at' => date('Y-m-d H:i:s')]);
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
    public function createProduct(Actor $a, array $in, ?string $storeId = null): array
    {
        $storeId ??= $a->storeId;
        if (! $this->canManage($a, $storeId)) {
            return ['ok' => false, 'code' => 404, 'error' => 'Store not found.'];
        }
        $store = $this->db->table('stores')->where('id', $storeId)->get()->getRowArray();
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
        $sort = (int) ($this->db->table('products')->select('MAX(sort) AS m', false)->where('store_id', $storeId)->get()->getRow()->m ?? 0) + 1;

        $this->db->transStart();
        $rev = Revision::next($this->db);
        $this->db->table('products')->insert([
            'id'           => $id,
            'store_id'     => $storeId,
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
            'new_until'    => date('Y-m-d H:i:s', time() + 86400 * (int) Settings::get($this->db, 'badge_new_days')),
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
    public function setProduct(Actor $a, string $productId, array $patch, ?string $storeId = null): array
    {
        $p = $this->db->table('products')->where('id', $productId)->get()->getRowArray();
        if (! $p || ! $this->canManage($a, $p['store_id']) || ($storeId !== null && $p['store_id'] !== $storeId) || ! empty($p['is_deleted'])) {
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
    public function deleteProduct(Actor $a, string $productId, ?string $storeId = null): array
    {
        $p = $this->db->table('products')->select('store_id')->where('id', $productId)->get()->getRowArray();
        if (! $p || ! $this->canManage($a, $p['store_id']) || ($storeId !== null && $p['store_id'] !== $storeId)) {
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

    /* ---------------- store profile (vendor: own store · admin: any store) ---------------- */

    /**
     * Edit a store's profile. Every key is optional: name, category, etaMin,
     * description, phone, cover (data URL, or '' to remove). Admins may also
     * change `type` (only while the store has no products) and set
     * `suspended` + `suspendReason`. Suspending closes the store.
     */
    public function updateStore(Actor $a, string $storeId, array $in): array
    {
        $s = $this->db->table('stores')->where('id', $storeId)->get()->getRowArray();
        if (! $s || ! $this->canManage($a, $storeId)) {
            return ['ok' => false, 'code' => 404, 'error' => 'Store not found.'];
        }
        $admin = $a->is('admin');
        $set   = [];
        $e     = [];
        $type  = $s['type'];

        if (array_key_exists('name', $in)) {
            $name = trim(preg_replace('/\s+/', ' ', strip_tags((string) $in['name'])));
            if (mb_strlen($name) < 3 || mb_strlen($name) > 60) {
                $e['name'] = 'Store name needs 3 to 60 characters.';
            } elseif ($this->db->table('stores')->where('name', $name)->where('id !=', $storeId)->countAllResults()) {
                $e['name'] = 'Another store already uses this name. Add your branch or area to the name.';
            } else {
                $set['name'] = $name;
            }
        }
        if ($admin && array_key_exists('type', $in) && (string) $in['type'] !== $s['type']) {
            $t = (string) $in['type'];
            if (! in_array($t, ['food', 'item'], true)) {
                $e['type'] = 'Choose Food or Items.';
            } elseif ($this->db->table('products')->where(['store_id' => $storeId, 'is_deleted' => 0])->countAllResults()) {
                $e['type'] = 'Remove the products first: every product must match the store type.';
            } else {
                $set['type'] = $type = $t;
            }
        }
        if (array_key_exists('category', $in) || isset($set['type'])) {
            $cat = (string) ($in['category'] ?? '');
            if (! in_array($cat, $this->categoryKeys($type), true)) {
                $e['category'] = 'Choose a category for your store.';
            } else {
                $set['category_key'] = $cat;
            }
        }
        if (array_key_exists('etaMin', $in)) {
            $eta = $in['etaMin'];
            if (! is_numeric($eta) || (int) $eta < 5 || (int) $eta > 90) {
                $e['etaMin'] = 'Preparation time must be from 5 to 90 minutes.';
            } else {
                $set['eta_min'] = (int) $eta;
            }
        }
        if (array_key_exists('description', $in)) {
            $d = trim(strip_tags((string) $in['description']));
            if (mb_strlen($d) > 300) {
                $e['description'] = 'Keep the description under 300 characters.';
            } else {
                $set['description'] = $d === '' ? null : $d;
            }
        }
        if (array_key_exists('phone', $in)) {
            $ph = preg_replace('/[\s-]/', '', (string) $in['phone']);
            if ($ph !== '' && ! preg_match('/^(09\d{9}|\+639\d{9}|0\d{9,10})$/', $ph)) {
                $e['phone'] = 'Enter a PH mobile (09XXXXXXXXX) or landline number.';
            } else {
                $set['phone'] = $ph === '' ? null : $ph;
            }
        }
        if ($admin && array_key_exists('suspended', $in)) {
            $susp   = filter_var($in['suspended'], FILTER_VALIDATE_BOOL);
            $reason = trim(strip_tags((string) ($in['suspendReason'] ?? '')));
            if ($susp && mb_strlen($reason) < 5) {
                $e['suspendReason'] = 'Tell the vendor why (at least 5 characters).';
            } else {
                $set['is_suspended']   = $susp ? 1 : 0;
                $set['suspend_reason'] = $susp ? mb_substr($reason, 0, 190) : null;
                if ($susp) {
                    $set['is_open'] = 0;
                }
            }
        }
        $coverGiven = array_key_exists('cover', $in);
        if ($e) {
            return ['ok' => false, 'code' => 422, 'error' => 'Please check the highlighted fields.', 'fields' => $e];
        }
        // The photo last, so a rejected form never replaces the current cover.
        $oldCover = $s['photo'];
        if ($coverGiven) {
            if ((string) $in['cover'] === '') {
                $set['photo'] = null;
            } else {
                $path = $this->saveCover((string) $in['cover'], $storeId);
                if ($path === false) {
                    return ['ok' => false, 'code' => 422, 'error' => 'That cover photo could not be saved. Use a JPG, PNG or WebP under 5 MB.', 'fields' => ['cover' => 'That photo could not be saved.']];
                }
                $set['photo'] = $path;
            }
        }
        if (! $set) {
            return ['ok' => false, 'code' => 422, 'error' => 'Nothing to change.'];
        }

        $res = $this->write('stores', $storeId, $set);
        if ($coverGiven && $oldCover && $oldCover !== ($set['photo'] ?? null)) {
            $this->deleteCoverFile($oldCover);
        }
        $row   = $this->db->table('stores')->where('id', $storeId)->get()->getRowArray();
        $label = [$row['category_key'] => $this->categoryLabel($row['category_key'])];

        return $res + ['store' => self::store($row, $label), 'changed' => array_keys($set)];
    }

    /**
     * Save a cover photo under public/uploads/stores. The file name comes from
     * the store id plus a timestamp (so browsers never show a stale cover).
     */
    private function saveCover(string $dataUrl, string $storeId): string|false
    {
        if (! preg_match('#^data:image/(jpeg|png|webp);base64,([A-Za-z0-9+/=\s]+)$#', $dataUrl, $m)) {
            return false;
        }
        $bin = base64_decode(preg_replace('/\s+/', '', $m[2]), true);
        if ($bin === false || strlen($bin) < 64 || strlen($bin) > 5 * 1024 * 1024 || ! @getimagesizefromstring($bin)) {
            return false;
        }
        $dir = FCPATH . 'uploads/stores';
        if (! is_dir($dir) && ! mkdir($dir, 0775, true) && ! is_dir($dir)) {
            return false;
        }
        $ext  = $m[1] === 'jpeg' ? 'jpg' : $m[1];
        $name = preg_replace('/[^A-Za-z0-9]/', '', $storeId) . '-' . date('YmdHis') . '-' . bin2hex(random_bytes(2)) . '.' . $ext;

        return file_put_contents($dir . '/' . $name, $bin) === false ? false : 'uploads/stores/' . $name;
    }

    /** Remove an uploaded cover file (seeded covers under assets/ are never touched). */
    private function deleteCoverFile(?string $path): void
    {
        if ($path && preg_match('#^uploads/stores/[A-Za-z0-9-]+\.(jpg|png|webp)$#', $path) && is_file(FCPATH . $path)) {
            @unlink(FCPATH . $path);
        }
    }

    /** Admin: every store with owners and order counts, for the stores list. */
    public function adminStores(): array
    {
        $owners = [];
        foreach ($this->db->table('vendor_stores vs')->select('vs.store_id, u.id, u.first_name, u.last_name, u.email, u.mobile, u.status')
            ->join('users u', 'u.id = vs.user_id')->orderBy('u.id')->get()->getResultArray() as $o) {
            $owners[$o['store_id']][] = ['id' => (int) $o['id'], 'name' => trim($o['first_name'] . ' ' . $o['last_name']), 'email' => $o['email'], 'mobile' => $o['mobile'], 'status' => $o['status']];
        }
        $counts = array_column($this->db->query("SELECT store_id, COUNT(*) AS n FROM bookings WHERE service = 'order' AND store_id IS NOT NULL GROUP BY store_id")->getResultArray(), 'n', 'store_id');
        $prods  = array_column($this->db->query('SELECT store_id, COUNT(*) AS n FROM products WHERE is_deleted = 0 GROUP BY store_id')->getResultArray(), 'n', 'store_id');
        $label  = array_column($this->db->table('categories')->get()->getResultArray(), 'label', 'key');

        return array_map(static fn ($s) => self::store($s, $label) + [
            'owners' => $owners[$s['id']] ?? [], 'orders' => (int) ($counts[$s['id']] ?? 0), 'products' => (int) ($prods[$s['id']] ?? 0),
            'createdAt' => $s['created_at'],
        ], $this->db->table('stores')->orderBy('id')->get()->getResultArray());
    }

    /** Admin: one store with owners, order count and products. */
    public function adminStore(string $storeId): ?array
    {
        foreach ($this->adminStores() as $s) {
            if ($s['id'] === $storeId) {
                return $s;
            }
        }

        return null;
    }

    /**
     * Admin: delete a store that never had an order (its products and vendor
     * links go with it). Stores with orders are suspended instead, so order
     * history keeps its store.
     */
    public function deleteStore(string $storeId): array
    {
        $s = $this->db->table('stores')->where('id', $storeId)->get()->getRowArray();
        if (! $s) {
            return ['ok' => false, 'code' => 404, 'error' => 'Store not found.'];
        }
        if ($this->db->table('bookings')->where('store_id', $storeId)->countAllResults()) {
            return ['ok' => false, 'code' => 422, 'reason' => 'has_orders', 'error' => 'This store has orders, so it cannot be deleted. Suspend it instead: it is hidden from customers and order history stays intact.'];
        }
        $pids = array_column($this->db->table('products')->select('id')->where('store_id', $storeId)->get()->getResultArray(), 'id');
        $this->db->transStart();
        if ($pids) {
            $this->db->table('product_tags')->whereIn('product_id', $pids)->delete();
            $this->db->table('cart_items')->whereIn('product_id', $pids)->delete();
        }
        $this->db->table('stores')->where('id', $storeId)->delete(); // products + vendor links cascade
        Revision::next($this->db);
        $this->db->transComplete();
        if (! $this->db->transStatus()) {
            return ['ok' => false, 'code' => 500, 'error' => 'The store could not be deleted. Try again.'];
        }
        foreach ($pids as $pid) {
            $this->deleteUploadedImage($pid);
        }
        $this->deleteCoverFile($s['photo']);

        return ['ok' => true, 'store' => ['id' => $s['id'], 'name' => $s['name']], 'removedProducts' => $pids];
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
            'reviews' => (int) $s['reviews'], 'etaMin' => (int) $s['eta_min'],
            'isOpen' => (bool) $s['is_open'], 'photo' => $s['photo'], 'demo' => true,
            'description' => (string) ($s['description'] ?? ''), 'phone' => (string) ($s['phone'] ?? ''),
            'suspended' => ! empty($s['is_suspended']), 'suspendReason' => (string) ($s['suspend_reason'] ?? ''),
            'featured' => ! empty($s['is_featured']),
        ] + self::location($s);
    }

    public static function product(array $p, array $label, array $tags): array
    {
        return [
            'id' => $p['id'], 'vendorId' => $p['store_id'], 'name' => $p['name'], 'type' => $p['type'], 'category' => $p['category_key'],
            'categoryLabel' => $label[$p['category_key']] ?? '', 'tags' => $tags, 'price' => Pricing::num($p['price']),
            'available' => (bool) $p['is_available'], 'image' => $p['image'], 'rating' => (float) $p['rating'],
            'sold' => (int) $p['sold'], 'description' => $p['description'],
            'ratingCount' => (int) ($p['rating_count'] ?? 0), 'featured' => ! empty($p['is_featured']), 'featuredSort' => (int) ($p['featured_sort'] ?? 0),
            'newUntil' => ! empty($p['new_until']) ? strtotime($p['new_until']) * 1000 : null,
        ];
    }

    /** Badge rules the apps apply: Popular from N ordered, New for N days. */
    public static function badgeRules(BaseConnection $db): array
    {
        return ['popularMin' => (int) Settings::get($db, 'badge_popular_min'), 'newDays' => (int) Settings::get($db, 'badge_new_days')];
    }

    /* ---------------- admin: every product ---------------- */

    /** Every live product with its store, for the admin Products page. */
    public function adminProducts(): array
    {
        $label  = array_column($this->db->table('categories')->get()->getResultArray(), 'label', 'key');
        $stores = [];
        foreach ($this->db->table('stores')->select('id, name, is_open, is_suspended')->get()->getResultArray() as $s) {
            $stores[$s['id']] = $s;
        }

        return array_map(static fn ($p) => self::product($p, $label, []) + [
            'storeName' => $stores[$p['store_id']]['name'] ?? $p['store_id'], 'storeOpen' => ! empty($stores[$p['store_id']]['is_open']),
            'storeSuspended' => ! empty($stores[$p['store_id']]['is_suspended']), 'createdAt' => $p['created_at'],
        ], $this->db->table('products')->where('is_deleted', 0)->orderBy('id')->get()->getResultArray());
    }

    /**
     * Admin badges of one product: featured (+ featuredSort) and the "New" badge
     * (`newUntil`: 'YYYY-MM-DD' end date, '' to remove, 'auto' for N days from now).
     */
    public function setBadges(string $productId, array $in): array
    {
        $p = $this->db->table('products')->where(['id' => $productId, 'is_deleted' => 0])->get()->getRowArray();
        if (! $p) {
            return ['ok' => false, 'code' => 404, 'error' => 'Product not found.'];
        }
        $set = [];
        $e   = [];
        if (array_key_exists('featured', $in)) {
            $set['is_featured'] = filter_var($in['featured'], FILTER_VALIDATE_BOOL) ? 1 : 0;
        }
        if (array_key_exists('featuredSort', $in)) {
            if (! is_numeric($in['featuredSort']) || (int) $in['featuredSort'] < 0 || (int) $in['featuredSort'] > 999) {
                $e['featuredSort'] = 'Order must be from 0 to 999.';
            } else {
                $set['featured_sort'] = (int) $in['featuredSort'];
            }
        }
        if (array_key_exists('newUntil', $in)) {
            $v = trim((string) $in['newUntil']);
            if ($v === '') {
                $set['new_until'] = null;
            } elseif ($v === 'auto') {
                $set['new_until'] = date('Y-m-d H:i:s', time() + 86400 * (int) Settings::get($this->db, 'badge_new_days'));
            } elseif (preg_match('/^\d{4}-\d{2}-\d{2}$/', $v) && strtotime($v) !== false) {
                if (strtotime($v . ' 23:59:59') < time()) {
                    $e['newUntil'] = 'Pick a date from today on, or remove the badge.';
                } elseif (strtotime($v) > time() + 86400 * 365) {
                    $e['newUntil'] = 'Pick a date within a year.';
                } else {
                    $set['new_until'] = $v . ' 23:59:59';
                }
            } else {
                $e['newUntil'] = 'Pick a valid date.';
            }
        }
        if ($e) {
            return ['ok' => false, 'code' => 422, 'error' => reset($e), 'fields' => $e];
        }
        if (! $set) {
            return ['ok' => false, 'code' => 422, 'error' => 'Nothing to change.'];
        }

        return $this->write('products', $productId, $set) + ['changed' => array_keys($set)];
    }

    /** Admin: feature a store (shown in "Featured stores"). */
    public function setStoreFeatured(string $storeId, bool $featured): array
    {
        if (! $this->db->table('stores')->where('id', $storeId)->countAllResults()) {
            return ['ok' => false, 'code' => 404, 'error' => 'Store not found.'];
        }

        return $this->write('stores', $storeId, ['is_featured' => $featured ? 1 : 0]);
    }
}
