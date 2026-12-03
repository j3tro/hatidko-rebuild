<?php

namespace Config;

use CodeIgniter\Config\BaseConfig;

/**
 * HatidKo app settings. Override in .env, e.g. `hatidko.demoMode = false`.
 */
class Hatidko extends BaseConfig
{
    /**
     * Demo environment switch. When true: demo account shortcuts, simulator
     * endpoints, demo actor tokens (several identities per browser), bot
     * partners and simulated outcomes are enabled. Defaults to off in production.
     */
    public bool $demoMode = ENVIRONMENT !== 'production';

    /** A driver/vendor counts as "present" if their app polled within this many ms. */
    public int $presenceTtlMs = 20000;

    /** Minimum gap between simulator ticks (bots + no-rider timeout). */
    public int $tickIntervalMs = 1000;

    /** Bot delays, same as the prototype (models/simulator.js BOT_DELAY). */
    public int $botVendorMs = 4000;
    public int $botDriverAcceptMs = 5000;
    public int $botDriverStepMs = 6000;

    /** Customer top-ups are auto-approved after this delay (simulated verification). */
    public int $topupApproveMs = 3000;

    /** Opening wallet credit for seeded demo customers (prototype: ₱250). */
    public int $demoWalletCredit = 250;

    public int $minWithdraw = 100;
}
