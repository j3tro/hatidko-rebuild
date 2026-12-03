<?php

namespace App\Libraries;

/**
 * Fictional demo accounts (same people as the prototype's models/session.js, plus
 * extra drivers for the multi-driver simulator). Passwords are hashed when seeded;
 * the plain values are only shown by demo-mode endpoints and the README.
 */
final class DemoAccounts
{
    public const CUSTOMER = ['role' => 'customer', 'first_name' => 'Juan', 'last_name' => 'Dela Cruz', 'email' => 'demo@hatidko.test', 'password' => 'Demo1234'];

    /** Owner of the "other customers" in the seeded booking history. */
    public const SEED_CUSTOMER = ['role' => 'customer', 'first_name' => 'Ana', 'last_name' => 'Reyes', 'email' => 'seed-customer@hatidko.test', 'password' => 'Demo1234'];

    /** Super admin for the admin console (demo only; create real admins with `php spark hatidko:admin`). */
    public const ADMIN = ['role' => 'admin', 'first_name' => 'Alma', 'last_name' => 'Torres', 'email' => 'admin@hatidko.test', 'password' => 'Admin1234'];

    public const VENDOR = ['role' => 'vendor', 'first_name' => 'Carmen', 'last_name' => 'Villanueva', 'email' => 'vendor@hatidko.test', 'password' => 'Vendor1234'];

    public const DRIVERS = [
        ['driver_id' => 'D001', 'first_name' => 'Pedro', 'last_name' => 'Santos', 'email' => 'driver@hatidko.test', 'password' => 'Driver1234',
            'vehicle' => 'motorcycle', 'model' => 'Honda Click 125', 'color' => 'Red', 'plate' => 'NBA 4821', 'lgu' => 'LGU-QC-04821', 'since' => 'March 2024'],
        ['driver_id' => 'D002', 'first_name' => 'Liza', 'last_name' => 'Ramos', 'email' => 'driver2@hatidko.test', 'password' => 'Driver1234',
            'vehicle' => 'car', 'model' => 'Toyota Vios', 'color' => 'White', 'plate' => 'NEX 7745', 'lgu' => 'LGU-PSG-07745', 'since' => 'July 2023'],
        ['driver_id' => 'D003', 'first_name' => 'Ramon', 'last_name' => 'Cruz', 'email' => 'driver3@hatidko.test', 'password' => 'Driver1234',
            'vehicle' => 'tricycle', 'model' => 'Honda TMX 155 Tricycle', 'color' => 'Blue', 'plate' => 'TRC 3310', 'lgu' => 'LGU-MNL-03310', 'since' => 'January 2025'],
        ['driver_id' => 'D004', 'first_name' => 'Grace', 'last_name' => 'Lim', 'email' => 'driver4@hatidko.test', 'password' => 'Driver1234',
            'vehicle' => 'ebike', 'model' => 'Nwow E-Bike', 'color' => 'Green', 'plate' => 'EB 1204', 'lgu' => 'LGU-MKT-01204', 'since' => 'May 2025'],
        ['driver_id' => 'D005', 'first_name' => 'Nestor', 'last_name' => 'Aquino', 'email' => 'driver5@hatidko.test', 'password' => 'Driver1234',
            'vehicle' => 'motorcycle', 'model' => 'Yamaha NMAX', 'color' => 'Black', 'plate' => 'NDA 5521', 'lgu' => 'LGU-QC-05521', 'since' => 'October 2024'],
    ];

    /** Saved places seeded for the demo customer (prototype Profile defaults). */
    public const PLACES = [
        ['label' => 'Home', 'address' => 'Tandang Sora, Quezon City'],
        ['label' => 'Work', 'address' => 'Ayala Triangle, Makati City'],
    ];
}
