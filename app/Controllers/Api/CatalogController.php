<?php

namespace App\Controllers\Api;

use App\Libraries\Catalog;
use App\Libraries\Pricing;
use App\Libraries\Reviews;
use CodeIgniter\HTTP\ResponseInterface;

/** Public marketplace catalog (browsing is public; checkout needs an account). */
class CatalogController extends ApiController
{
    public function index(): ResponseInterface
    {
        return $this->ok((new Catalog($this->db))->full());
    }

    public function changes(): ResponseInterface
    {
        return $this->ok(['changes' => (new Catalog($this->db))->changes((int) $this->request->getGet('since'))]);
    }

    /** Product search: ?q=&tab=all|food|items&category=&tags=a,b&sort=relevance|price-asc|price-desc|popular */
    public function products(): ResponseInterface
    {
        $g     = $this->request->getGet();
        $words = array_filter(preg_split('/\s+/', mb_strtolower(trim((string) ($g['q'] ?? '')))));
        $type  = ['food' => 'food', 'items' => 'item'][$g['tab'] ?? ''] ?? null;
        $tags  = array_filter(explode(',', (string) ($g['tags'] ?? '')));
        $all   = (new Catalog($this->db))->full();

        $list = array_values(array_filter($all['products'], static function ($p) use ($words, $type, $tags, $g) {
            $text = mb_strtolower(implode(' ', [$p['name'], $p['categoryLabel'], ...$p['tags']]));
            foreach ($words as $w) {
                if (! str_contains($text, $w)) {
                    return false;
                }
            }
            foreach ($tags as $t) {
                if (! in_array($t, $p['tags'], true)) {
                    return false;
                }
            }

            return (! $type || $p['type'] === $type) && (empty($g['category']) || $p['category'] === $g['category']);
        }));
        $sort = $g['sort'] ?? 'relevance';
        if ($sort === 'price-asc' || $sort === 'price-desc') {
            usort($list, static fn ($a, $b) => $sort === 'price-asc' ? $a['price'] <=> $b['price'] : $b['price'] <=> $a['price']);
        } elseif ($sort === 'popular') {
            usort($list, static fn ($a, $b) => $b['sold'] <=> $a['sold']);
        }

        return $this->ok(['products' => $list, 'count' => count($list)]);
    }

    /** GET products/:id/reviews: visible reviews, newest first, with the star breakdown. */
    public function reviews(string $id): ResponseInterface
    {
        $p = $this->db->table('products')->select('id, rating, rating_count')->where(['id' => $id, 'is_deleted' => 0])->get()->getRow();
        if (! $p) {
            return $this->error('Product not found.', 404);
        }
        $r = new Reviews($this->db);

        return $this->ok(['rating' => (float) $p->rating, 'count' => (int) $p->rating_count, 'breakdown' => $r->breakdown('product', $id), 'reviews' => $r->list('product', $id)]);
    }

    public function product(string $id): ResponseInterface
    {
        foreach ((new Catalog($this->db))->full()['products'] as $p) {
            if ($p['id'] === $id) {
                return $this->ok(['product' => $p]);
            }
        }

        return $this->error('Product not found.', 404);
    }

    public function store(string $id): ResponseInterface
    {
        foreach ((new Catalog($this->db))->full()['stores'] as $s) {
            if ($s['id'] === $id) {
                return $this->ok(['store' => $s]);
            }
        }

        return $this->error('Store not found.', 404);
    }

    /** Server fare quote for any service (the UI also shows the same sample fares locally). */
    public function quote(): ResponseInterface
    {
        $in    = $this->input();
        $route = Pricing::simulateRoute((string) ($in['pickup'] ?? ''), (string) ($in['dropoff'] ?? ''));
        $out   = ['route' => $route];
        $rideCodes     = Pricing::vehiclesFor('ride');
        $out['ride']   = array_map(static fn ($v) => Pricing::rideFare($v, $route['km'])['total'], array_combine($rideCodes, $rideCodes));
        $out['pabili'] = Pricing::pabiliCharges($route['km'], (float) ($in['budget'] ?? 0));
        $out['padala'] = Pricing::padalaCharges((string) ($in['vehicle'] ?? 'motorcycle'), $route['km'], (string) ($in['size'] ?? 'small'), (float) ($in['weight'] ?? 0), ! empty($in['fragile']));

        return $this->ok($out);
    }
}
