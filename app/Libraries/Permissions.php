<?php

namespace App\Libraries;

use CodeIgniter\Database\BaseConnection;

/**
 * Roles and permissions.
 *
 * Every account has an account type (users.role: customer | driver | vendor | admin)
 * and a role (users.role_key) that must belong to that type. A role is a named set
 * of permissions from CATALOG. Accounts with no role use their type's built-in role.
 * The server checks these permissions on every action; the apps only use them to
 * hide what an account may not do.
 */
final class Permissions
{
    public const TYPES = ['customer', 'driver', 'vendor', 'admin'];

    /** Every permission, per account type: key => [label, help]. */
    public const CATALOG = [
        'customer' => [
            'book.ride'    => ['Book rides', 'Request Ride bookings.'],
            'book.padala'  => ['Send parcels (Padala)', 'Request Padala deliveries.'],
            'book.pabili'  => ['Use Pabili', 'Ask a rider to buy items.'],
            'market.order' => ['Order from the Marketplace', 'Check out food and item orders.'],
            'wallet.use'   => ['Use the wallet', 'Top up and pay with the HatidKo wallet.'],
        ],
        'driver' => [
            'job.ride'      => ['Take ride jobs', 'Accept Ride requests.'],
            'job.padala'    => ['Take Padala jobs', 'Accept parcel deliveries.'],
            'job.pabili'    => ['Take Pabili jobs', 'Accept buy-and-deliver requests.'],
            'job.order'     => ['Deliver Marketplace orders', 'Accept store order deliveries.'],
            'credit.topup'  => ['Request credit top-ups', 'Send GCash top-up requests for driver credit.'],
            'payout.request' => ['Withdraw earnings', 'Request payouts of online earnings.'],
        ],
        'vendor' => [
            'orders.manage' => ['Handle orders', 'Accept, reject, prepare and hand over orders.'],
            'menu.manage'   => ['Manage menu & products', 'Add, edit, price and delete products.'],
            'store.manage'  => ['Manage store settings', 'Open/close the store and set its location.'],
        ],
        'admin' => [
            'accounts.view'   => ['View accounts', 'See customers, drivers, vendors and admins.'],
            'accounts.manage' => ['Manage accounts', 'Create, edit, suspend accounts and reset passwords.'],
            'roles.manage'    => ['Manage roles & permissions', 'Create and edit roles; assign admin roles.'],
            'wallet.manage'   => ['Manage customer wallets', 'Approve top-ups and adjust wallet balances.'],
            'credit.manage'   => ['Manage driver credit', 'Approve credit top-ups, load and adjust credit.'],
            'settings.manage' => ['Manage platform settings', 'Service charge, minimum credit, top-up review.'],
            'pricing.manage'  => ['Manage pricing & fares', 'Vehicle fares, peak pricing, Pabili/Padala/Marketplace fees.'],
            'map.manage'      => ['Manage service areas & places', 'Service area circles and quick-search places on the map.'],
            'stores.manage'   => ['Manage stores', 'Edit any store, its cover, location and products; suspend or delete stores.'],
            'simulator.use'   => ['Use the simulator', 'Open any customer, vendor or driver account in simulator panes, run test bots and clear test bookings.'],
        ],
    ];

    /** Built-in roles (one default per type plus two staff roles). Cannot be deleted. */
    public const SYSTEM_ROLES = [
        'customer' => ['type' => 'customer', 'label' => 'Customer', 'description' => 'Standard customer account.',
            'permissions' => ['book.ride', 'book.padala', 'book.pabili', 'market.order', 'wallet.use']],
        'driver' => ['type' => 'driver', 'label' => 'Driver', 'description' => 'Standard driver: every service.',
            'permissions' => ['job.ride', 'job.padala', 'job.pabili', 'job.order', 'credit.topup', 'payout.request']],
        'vendor' => ['type' => 'vendor', 'label' => 'Store owner', 'description' => 'Full control of the assigned stores.',
            'permissions' => ['orders.manage', 'menu.manage', 'store.manage']],
        'vendor_staff' => ['type' => 'vendor', 'label' => 'Store staff', 'description' => 'Handles orders only; cannot change the menu or store.',
            'permissions' => ['orders.manage']],
        'admin' => ['type' => 'admin', 'label' => 'Super admin', 'description' => 'Every admin permission. Cannot be reduced.',
            'permissions' => ['accounts.view', 'accounts.manage', 'roles.manage', 'wallet.manage', 'credit.manage', 'settings.manage', 'pricing.manage', 'map.manage', 'stores.manage', 'simulator.use']],
        'admin_support' => ['type' => 'admin', 'label' => 'Support', 'description' => 'Views and edits accounts; no money or roles.',
            'permissions' => ['accounts.view', 'accounts.manage']],
        'admin_finance' => ['type' => 'admin', 'label' => 'Finance', 'description' => 'Reviews top-ups and manages wallets and driver credit.',
            'permissions' => ['accounts.view', 'wallet.manage', 'credit.manage']],
    ];

    /** The role whose permissions are fixed to everything (prevents locking every admin out). */
    public const SUPER_ROLE = 'admin';

    /** @var array<string, array>|null roles by key, cached per request */
    private static ?array $cache = null;

    public static function flush(): void
    {
        self::$cache = null;
    }

    /** @return array<string, array{key:string,label:string,account_type:string,description:?string,permissions:list<string>,is_system:int}> */
    public static function roles(BaseConnection $db): array
    {
        if (self::$cache === null) {
            self::$cache = [];
            foreach ($db->table('roles')->orderBy('account_type')->orderBy('is_system', 'DESC')->orderBy('label')->get()->getResultArray() as $r) {
                $r['permissions'] = self::clean($r['account_type'], json_decode((string) $r['permissions'], true) ?: []);
                if ($r['key'] === self::SUPER_ROLE) {
                    $r['permissions'] = array_keys(self::CATALOG['admin']);
                }
                self::$cache[$r['key']] = $r;
            }
        }

        return self::$cache;
    }

    /** Resolve an account's role: its own if it fits the type, else the type's default. */
    public static function roleFor(BaseConnection $db, string $type, ?string $roleKey): array
    {
        $roles = self::roles($db);
        if ($roleKey && isset($roles[$roleKey]) && $roles[$roleKey]['account_type'] === $type) {
            return $roles[$roleKey];
        }
        if (isset($roles[$type])) {
            return $roles[$type];
        }
        $sys = self::SYSTEM_ROLES[$type] ?? ['label' => ucfirst($type), 'description' => '', 'permissions' => []];

        return ['key' => $type, 'label' => $sys['label'], 'account_type' => $type, 'description' => $sys['description'], 'permissions' => $sys['permissions'], 'is_system' => 1];
    }

    /** Keep only permissions that exist for the type, in catalogue order. */
    public static function clean(string $type, array $perms): array
    {
        $known = array_keys(self::CATALOG[$type] ?? []);

        return array_values(array_intersect($known, array_map('strval', $perms)));
    }

    public static function catalogForClient(): array
    {
        $out = [];
        foreach (self::CATALOG as $type => $perms) {
            foreach ($perms as $key => [$label, $help]) {
                $out[$type][] = ['key' => $key, 'label' => $label, 'help' => $help];
            }
        }

        return $out;
    }
}
