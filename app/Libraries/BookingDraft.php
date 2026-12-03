<?php

namespace App\Libraries;

/**
 * A booking row locked for update inside BookingService::mutate(). Rule code
 * changes columns/details and records events; mutate() persists them atomically.
 */
final class BookingDraft
{
    public array $details;
    public array $events = [];
    public array $changed = [];

    public function __construct(public array $row, private Actor $actor)
    {
        $this->details = json_decode($row['details'], true) ?: [];
    }

    public function __get(string $name): mixed
    {
        return $this->row[$name] ?? null;
    }

    public function set(string $col, mixed $value): void
    {
        $this->row[$col]     = $value;
        $this->changed[$col] = $value;
    }

    public function detail(string $key, mixed $value): void
    {
        $this->details[$key]        = $value;
        $this->changed['details'] = true;
    }

    public function status(string $status, ?string $note = null): void
    {
        $this->set('status', $status);
        $this->event('status', $note, $status);
    }

    public function event(string $event, ?string $note = null, ?string $status = null): void
    {
        $this->events[] = [
            'event' => $event, 'status' => $status, 'note' => $note,
            'actor_type' => $this->actor->role, 'actor_ref' => $this->actor->eventRef(),
        ];
    }

    public function isActive(): bool
    {
        return ! in_array($this->row['status'], BookingRepository::TERMINAL, true);
    }

    public function hasDriver(): bool
    {
        return $this->row['driver_id'] !== null || $this->row['bot_driver'] !== null;
    }

    /** Client-shaped view used by the pricing helpers. */
    public function asArray(): array
    {
        return $this->details + ['service' => $this->row['service'], 'total' => (float) $this->row['total']];
    }
}
