<?php

namespace App\Libraries;

/**
 * Who is performing an action. Ordinary users and simulator panes resolve to the
 * same Actor shape, so booking and order rules are identical for both; bots and
 * the system clock use Actor::bot() / Actor::system().
 */
final class Actor
{
    public function __construct(
        public readonly string $role,          // customer | vendor | driver | admin | bot | system
        public readonly ?int $userId = null,
        public readonly ?string $driverId = null,
        public readonly ?string $storeId = null,
        public readonly string $firstName = '',
        public readonly string $lastName = '',
        public readonly string $contact = '',
        public readonly string $via = 'session', // session | demo | internal
        public readonly ?string $key = null,     // presence key (session id or demo token hash)
        public readonly array $profile = [],     // driver vehicle profile (public card fields)
        public readonly ?string $roleKey = null, // assigned role (see Permissions)
        public readonly string $roleLabel = '',
        public readonly array $permissions = [], // permission keys granted by the role
    ) {
    }

    /** Permission check. Bots and the system clock are trusted internal actors. */
    public function can(string $permission): bool
    {
        return $this->via === 'internal' || in_array($permission, $this->permissions, true);
    }

    public static function bot(): self
    {
        return new self('bot', via: 'internal');
    }

    public static function system(): self
    {
        return new self('system', via: 'internal');
    }

    public function is(string $role): bool
    {
        return $this->role === $role;
    }

    /** Short public name, e.g. "Juan D." */
    public function shortName(): string
    {
        return trim($this->firstName . ' ' . mb_substr($this->lastName, 0, 1) . '.');
    }

    /** Stable opaque key that links a customer to their bookings in the UI. */
    public function customerKey(): ?string
    {
        return $this->role === 'customer' && $this->userId ? 'C' . $this->userId : null;
    }

    /** Session payload sent to the UI (never includes secrets). */
    public function toClient(array $extra = []): array
    {
        return array_filter([
            'role'        => $this->role,
            'firstName'   => $this->firstName,
            'lastName'    => $this->lastName,
            'contact'     => $this->contact,
            'driverId'    => $this->driverId,
            'storeId'     => $this->storeId,
            'customerKey' => $this->customerKey(),
            'via'         => $this->via,
            'roleKey'     => $this->roleKey,
            'roleLabel'   => $this->roleLabel ?: null,
            'permissions' => $this->permissions,
        ], static fn ($v) => $v !== null) + $this->profile + $extra;
    }

    public function eventRef(): ?string
    {
        return match ($this->role) {
            'driver'   => $this->driverId,
            'vendor'   => $this->storeId,
            'customer' => $this->userId ? 'C' . $this->userId : null,
            default    => null,
        };
    }
}
