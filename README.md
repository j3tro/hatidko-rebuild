# HatidKo rebuild

HatidKo is a ride, Pabili, Padala and marketplace app for Metro Manila. This repo holds the rebuild:
the customer, vendor and driver apps (a JavaScript single-page app in `public/`) running on a
CodeIgniter 4 JSON API with a MySQL database, plus a simulator for running several drivers at once.
`tests/HTML_UI_REFERENCE/` holds the original in-memory prototype as a frozen reference.

## Local setup (Windows, Laragon)

Use Laragon's PHP 8.3 and MySQL 8.4 (the `php` on PATH may be XAMPP 8.2):

```sh
PHP=/c/laragon/bin/php/php-8.3.30-Win32-vs16-x64/php.exe   # Git Bash; in PowerShell use the full path
composer install                       # once
# .env: database.default.* -> 127.0.0.1:3306, database hatidko-rebuild, MySQLi
$PHP spark migrate                     # creates 22 tables
$PHP spark db:seed DatabaseSeeder      # safe to run again: inserts only missing rows
$PHP spark serve --port 8081
```

Open:
- Customer app: http://localhost:8081/ (vendor at `#/vendor`, driver at `#/driver`)
- Simulator: http://localhost:8081/simulator (or `/simulator.html`)

The seed catalog comes from the prototype. To regenerate it after editing the prototype catalog:
`node tools/export-catalog-fixture.mjs` (writes `app/Database/Seeds/data/catalog.json`).

## Demo accounts (demo environment only)

| Role | Name | Sign in | Password |
|---|---|---|---|
| Customer | Juan Dela Cruz | demo@hatidko.test | Demo1234 |
| Customer (seed history) | Ana Reyes | seed-customer@hatidko.test | Demo1234 |
| Vendor (all 50 stores) | Carmen Villanueva | vendor@hatidko.test | Vendor1234 |
| Driver D001 · Motorcycle | Pedro Santos | driver@hatidko.test | Driver1234 |
| Driver D002 · Car | Liza Ramos | driver2@hatidko.test | Driver1234 |
| Driver D003 · Tricycle | Ramon Cruz | driver3@hatidko.test | Driver1234 |
| Driver D004 · E-Bike | Grace Lim | driver4@hatidko.test | Driver1234 |
| Driver D005 · Motorcycle | Nestor Bautista | driver5@hatidko.test | Driver1234 |

All accounts are fictional. Demo shortcuts, demo identities and the simulator are switched off
when `CI_ENVIRONMENT = production` (`Config\Hatidko::$demoMode`).

## Simulator

- Shows the customer app, the vendor app for the chosen store, and one pane per driver. It starts with
  Pedro and Liza online; **Add driver** adds any other seeded driver (up to 5), and **Remove** takes one away.
- Each pane has its own demo identity (`?pane=` + an `X-Demo-Actor` token kept in that pane's
  sessionStorage), so drivers never overwrite each other's sign-in.
- Accepts are atomic: one driver wins and the others see "Another rider already took this request."
- Bot drivers and bot vendors run on the server and act only when no matching real partner is online.
  The no-rider timeout can be 30 s, 90 s (legacy) or off.
- **Reset all** clears bookings, carts, payouts and demo sign-ins and restores the seeded data for
  everyone using this database.

## Tests

```sh
$PHP spark db:create hatidko_rebuild_test   # once: disposable test database
$PHP vendor/bin/phpunit                      # API feature tests (migrate + seed per test)
```

The tests need MySQL (row locks, JSON). `Config\Database` points the `tests` group at
`hatidko_rebuild_test` using the default credentials; override with `database.tests.database`.

Browser flows (Playwright, Python): with the server running and **nobody else using the demo**
(it presses Reset all):

```sh
python tests/e2e/backend_flows.py --base http://localhost:8081/ --out <folder>
```

---

# CodeIgniter 4 Application Starter (framework notes)

## What is CodeIgniter?

CodeIgniter is a PHP full-stack web framework that is light, fast, flexible and secure.
More information can be found at the [official site](https://codeigniter.com).

This repository holds a composer-installable app starter.
It has been built from the
[development repository](https://github.com/codeigniter4/CodeIgniter4).

More information about the plans for version 4 can be found in [CodeIgniter 4](https://forum.codeigniter.com/forumdisplay.php?fid=28) on the forums.

You can read the [user guide](https://codeigniter.com/user_guide/)
corresponding to the latest version of the framework.

## Installation & updates

`composer create-project codeigniter4/appstarter` then `composer update` whenever
there is a new release of the framework.

When updating, check the release notes to see if there are any changes you might need to apply
to your `app` folder. The affected files can be copied or merged from
`vendor/codeigniter4/framework/app`.

## Setup

Copy `env` to `.env` and tailor for your app, specifically the baseURL
and any database settings.

## Important Change with index.php

`index.php` is no longer in the root of the project! It has been moved inside the *public* folder,
for better security and separation of components.

This means that you should configure your web server to "point" to your project's *public* folder, and
not to the project root. A better practice would be to configure a virtual host to point there. A poor practice would be to point your web server to the project root and expect to enter *public/...*, as the rest of your logic and the
framework are exposed.

**Please** read the user guide for a better explanation of how CI4 works!

## Repository Management

We use GitHub issues, in our main repository, to track **BUGS** and to track approved **DEVELOPMENT** work packages.
We use our [forum](http://forum.codeigniter.com) to provide SUPPORT and to discuss
FEATURE REQUESTS.

This repository is a "distribution" one, built by our release preparation script.
Problems with it can be raised on our forum, or as issues in the main repository.

## Server Requirements

PHP version 8.2 or higher is required, with the following extensions installed:

- [intl](http://php.net/manual/en/intl.requirements.php)
- [mbstring](http://php.net/manual/en/mbstring.installation.php)

> [!WARNING]
> - The end of life date for PHP 7.4 was November 28, 2022.
> - The end of life date for PHP 8.0 was November 26, 2023.
> - The end of life date for PHP 8.1 was December 31, 2025.
> - If you are still using below PHP 8.2, you should upgrade immediately.
> - The end of life date for PHP 8.2 will be December 31, 2026.

Additionally, make sure that the following extensions are enabled in your PHP:

- json (enabled by default - don't turn it off)
- [mysqlnd](http://php.net/manual/en/mysqlnd.install.php) if you plan to use MySQL
- [libcurl](http://php.net/manual/en/curl.requirements.php) if you plan to use the HTTP\CURLRequest library
