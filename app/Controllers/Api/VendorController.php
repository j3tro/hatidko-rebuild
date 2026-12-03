<?php

namespace App\Controllers\Api;

use App\Libraries\BookingService;
use App\Libraries\Catalog;
use CodeIgniter\HTTP\ResponseInterface;

/** Vendor app, scoped to the store assigned to the signed-in vendor. */
class VendorController extends ApiController
{
    private function svc(): BookingService
    {
        return new BookingService($this->db);
    }

    public function orders(): ResponseInterface
    {
        if ($r = $this->guard('vendor')) {
            return $r;
        }
        $store = $this->actor->storeId;

        return $this->ok(['bookings' => $this->svc()->repo->find(static fn ($q) => $q->where('store_id', $store))]);
    }

    /** Stores this vendor may manage (explicit demo assignments). */
    public function stores(): ResponseInterface
    {
        if ($r = $this->guard('vendor')) {
            return $r;
        }

        return $this->ok(['stores' => array_column($this->db->table('vendor_stores')->select('store_id')->where('user_id', $this->actor->userId)->orderBy('store_id')->get()->getResultArray(), 'store_id')]);
    }

    public function accept(string $id): ResponseInterface
    {
        return $this->guard('vendor') ?? $this->permit('orders.manage') ?? $this->result($this->svc()->vendorAccept($this->actor, $id, (int) ($this->input()['minutes'] ?? 0)));
    }

    public function reject(string $id): ResponseInterface
    {
        return $this->guard('vendor') ?? $this->permit('orders.manage') ?? $this->result($this->svc()->vendorReject($this->actor, $id, (string) ($this->input()['reason'] ?? '')));
    }

    public function preparing(string $id): ResponseInterface
    {
        return $this->guard('vendor') ?? $this->permit('orders.manage') ?? $this->result($this->svc()->vendorPreparing($this->actor, $id));
    }

    public function ready(string $id): ResponseInterface
    {
        return $this->guard('vendor') ?? $this->permit('orders.manage') ?? $this->result($this->svc()->vendorReady($this->actor, $id));
    }

    public function storeOpen(): ResponseInterface
    {
        return $this->guard('vendor') ?? $this->permit('store.manage') ?? $this->result((new Catalog($this->db))->setStoreOpen($this->actor, $this->actor->storeId, ! empty($this->input()['open'])));
    }

    /** GET vendor/store/location: the vendor's own store pin and address. */
    public function storeLocation(): ResponseInterface
    {
        if ($r = $this->guard('vendor')) {
            return $r;
        }
        $s = $this->db->table('stores')->where('id', $this->actor->storeId)->get()->getRowArray();

        return $s ? $this->ok(['storeId' => $s['id'], 'area' => $s['area']] + Catalog::location($s)) : $this->error('Store not found.', 404);
    }

    /** PUT vendor/store/location: save or update the pin (own store only). */
    public function saveStoreLocation(): ResponseInterface
    {
        return $this->guard('vendor') ?? $this->permit('store.manage') ?? $this->result((new Catalog($this->db))->setStoreLocation($this->actor, $this->input()));
    }

    public function product(string $id): ResponseInterface
    {
        return $this->guard('vendor') ?? $this->permit('menu.manage') ?? $this->result((new Catalog($this->db))->setProduct($this->actor, $id, $this->input()));
    }

    public function createProduct(): ResponseInterface
    {
        return $this->guard('vendor') ?? $this->permit('menu.manage') ?? $this->result((new Catalog($this->db))->createProduct($this->actor, $this->input()));
    }

    public function deleteProduct(string $id): ResponseInterface
    {
        return $this->guard('vendor') ?? $this->permit('menu.manage') ?? $this->result((new Catalog($this->db))->deleteProduct($this->actor, $id));
    }
}
