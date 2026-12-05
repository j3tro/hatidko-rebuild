<?php

use CodeIgniter\Router\RouteCollection;

/** @var RouteCollection $routes */

// The HatidKo app shell (customer, driver and vendor apps share one SPA) and the simulator.
$routes->get('/', 'Home::index');
$routes->get('simulator', 'Home::simulator');

// JSON API. State-changing requests need the X-HatidKo header (ApiGuard).
$routes->group('api/v1', ['namespace' => 'App\Controllers\Api', 'filter' => 'apiguard'], static function (RouteCollection $r) {
    $r->get('sync', 'SyncController::index');

    // Auth
    $r->get('auth/me', 'AuthController::me');
    $r->post('auth/signin', 'AuthController::signin');
    $r->post('auth/signup', 'AuthController::signup');
    $r->post('auth/signout', 'AuthController::signout');

    // Demo mode only: account shortcuts and isolated demo identities
    $r->get('demo/accounts', 'AuthController::demoAccounts');
    $r->post('demo/actor', 'AuthController::demoActor');

    // Catalog (public)
    $r->get('catalog', 'CatalogController::index');
    $r->get('catalog/changes', 'CatalogController::changes');
    $r->get('products', 'CatalogController::products');
    $r->get('products/(:segment)/reviews', 'CatalogController::reviews/$1');
    $r->get('products/(:segment)', 'CatalogController::product/$1');
    $r->get('stores/(:segment)', 'CatalogController::store/$1');
    $r->post('quote', 'CatalogController::quote');
    $r->get('track/(:segment)', 'CustomerController::track/$1');

    // Maps (MapLibre + OpenStreetMap): config, search, reverse geocoding, routes, nearby drivers
    $r->get('maps/config', 'MapController::config');
    $r->get('maps/search', 'MapController::search');
    $r->get('maps/reverse', 'MapController::reverse');
    $r->get('maps/route', 'MapController::route');
    $r->get('maps/nearby-drivers', 'MapController::nearbyDrivers');

    // Chat and voice calls (LiveKit) between a booking's customer, rider and store
    $r->get('comms/(:segment)/messages', 'CommsController::messages/$1');
    $r->post('comms/(:segment)/messages', 'CommsController::send/$1');
    $r->get('comms/(:segment)/photos/(:num)', 'CommsController::photo/$1/$2');
    $r->post('comms/(:segment)/calls', 'CommsController::call/$1');
    $r->post('comms/calls/(:num)/answer', 'CommsController::answer/$1');
    $r->post('comms/calls/(:num)/hangup', 'CommsController::hangup/$1');
    $r->get('comms/calls/(:num)/token', 'CommsController::token/$1');

    // Customer
    $r->get('bookings', 'CustomerController::bookings');
    $r->post('bookings', 'CustomerController::create');
    $r->get('bookings/(:segment)', 'CustomerController::booking/$1');
    $r->post('bookings/(:segment)/cancel', 'CustomerController::cancel/$1');
    $r->post('bookings/(:segment)/retry', 'CustomerController::retry/$1');
    $r->post('bookings/(:segment)/rate', 'CustomerController::rate/$1');
    $r->post('bookings/(:segment)/reviews', 'CustomerController::reviews/$1');
    $r->post('bookings/(:segment)/skip', 'CustomerController::skip/$1');
    $r->post('checkout', 'CustomerController::checkout');
    $r->post('checkout/quote', 'CustomerController::checkoutQuote');
    $r->get('cart', 'CustomerController::cart');
    $r->put('cart', 'CustomerController::saveCart');
    $r->get('wallet', 'CustomerController::wallet');
    $r->post('wallet/topup', 'CustomerController::topup');
    $r->get('places', 'CustomerController::places');
    $r->post('places', 'CustomerController::addPlace');
    $r->delete('places/(:num)', 'CustomerController::deletePlace/$1');

    // Driver
    $r->post('driver/online', 'DriverController::online');
    $r->post('driver/prefs', 'DriverController::prefs');
    $r->post('driver/location', 'DriverController::location');
    $r->get('driver/jobs', 'DriverController::jobs');
    $r->post('driver/jobs/(:segment)/accept', 'DriverController::accept/$1');
    $r->post('driver/jobs/(:segment)/decline', 'DriverController::decline/$1');
    $r->post('driver/jobs/(:segment)/release', 'DriverController::release/$1');
    $r->post('driver/jobs/(:segment)/advance', 'DriverController::advance/$1');
    $r->get('driver/earnings', 'DriverController::earnings');
    $r->post('driver/withdraw', 'DriverController::withdraw');

    // Vendor (scoped to the vendor's assigned store)
    $r->get('vendor/orders', 'VendorController::orders');
    $r->get('vendor/stores', 'VendorController::stores');
    $r->post('vendor/stores', 'VendorController::createStore');
    $r->post('vendor/stores/switch', 'VendorController::switchStore');
    $r->post('vendor/orders/(:segment)/accept', 'VendorController::accept/$1');
    $r->post('vendor/orders/(:segment)/reject', 'VendorController::reject/$1');
    $r->post('vendor/orders/(:segment)/preparing', 'VendorController::preparing/$1');
    $r->post('vendor/orders/(:segment)/ready', 'VendorController::ready/$1');
    $r->post('vendor/store/open', 'VendorController::storeOpen');
    $r->put('vendor/store', 'VendorController::updateStore');
    $r->get('vendor/store/location', 'VendorController::storeLocation');
    $r->put('vendor/store/location', 'VendorController::saveStoreLocation');
    $r->post('vendor/products', 'VendorController::createProduct');
    $r->post('vendor/products/(:segment)', 'VendorController::product/$1');
    $r->delete('vendor/products/(:segment)', 'VendorController::deleteProduct/$1');

    $r->get('driver/credit', 'DriverController::credit');
    $r->post('driver/credit/topup', 'DriverController::creditTopup');

    // Admin console (admin accounts; each action checks the admin's role permissions)
    $r->get('admin/overview', 'AdminController::overview');
    $r->get('admin/accounts', 'AdminController::accounts');
    $r->post('admin/accounts', 'AdminController::create');
    $r->get('admin/accounts/(:num)', 'AdminController::account/$1');
    $r->post('admin/accounts/(:num)', 'AdminController::update/$1');
    $r->post('admin/accounts/(:num)/password', 'AdminController::password/$1');
    $r->post('admin/accounts/(:num)/wallet', 'AdminController::wallet/$1');
    $r->post('admin/accounts/(:num)/credit', 'AdminController::credit/$1');
    $r->get('admin/roles', 'AdminController::roles');
    $r->post('admin/roles', 'AdminController::createRole');
    $r->post('admin/roles/(:segment)', 'AdminController::updateRole/$1');
    $r->delete('admin/roles/(:segment)', 'AdminController::deleteRole/$1');
    $r->get('admin/topups', 'AdminController::topups');
    $r->post('admin/topups/(:segment)/(:num)/(:segment)', 'AdminController::review/$1/$2/$3');
    $r->get('admin/settings', 'AdminController::settings');
    $r->put('admin/settings', 'AdminController::saveSettings');
    $r->get('admin/audit', 'AdminController::audit');
    $r->get('admin/pricing', 'AdminController::pricing');
    $r->put('admin/pricing', 'AdminController::savePricing');
    $r->get('admin/map', 'AdminController::map');
    $r->post('admin/map/zones', 'AdminController::saveZone');
    $r->put('admin/map/zones/(:num)', 'AdminController::saveZone/$1');
    $r->delete('admin/map/zones/(:num)', 'AdminController::deleteZone/$1');
    $r->post('admin/map/places', 'AdminController::savePlace');
    $r->put('admin/map/places/(:num)', 'AdminController::savePlace/$1');
    $r->delete('admin/map/places/(:num)', 'AdminController::deletePlace/$1');
    $r->get('admin/products', 'AdminController::products');
    $r->post('admin/products/recalculate', 'AdminController::recalculate');
    $r->get('admin/products/(:segment)', 'AdminController::product1/$1');
    $r->put('admin/products/(:segment)/badges', 'AdminController::productBadges/$1');
    $r->put('admin/badge-rules', 'AdminController::badgeRules');
    $r->get('admin/reviews', 'AdminController::reviews');
    $r->put('admin/reviews/(:num)', 'AdminController::moderateReview/$1');
    $r->delete('admin/reviews/(:num)', 'AdminController::deleteReview/$1');
    $r->post('admin/stores/(:segment)/featured', 'AdminController::storeFeatured/$1');
    $r->get('admin/stores', 'AdminController::stores');
    $r->post('admin/stores', 'AdminController::createStore');
    $r->get('admin/vendor-options', 'AdminController::vendorOptions');
    $r->get('admin/insights', 'AdminController::insights');
    $r->get('admin/sim', 'AdminController::simBoard');
    $r->put('admin/sim/settings', 'AdminController::simSettings');
    $r->post('admin/sim/pane', 'AdminController::simPane');
    $r->post('admin/sim/clear', 'AdminController::simClear');
    $r->get('admin/stores/(:segment)', 'AdminController::store/$1');
    $r->put('admin/stores/(:segment)', 'AdminController::updateStore/$1');
    $r->delete('admin/stores/(:segment)', 'AdminController::deleteStore/$1');
    $r->post('admin/stores/(:segment)/open', 'AdminController::storeOpen/$1');
    $r->put('admin/stores/(:segment)/location', 'AdminController::storeLocation/$1');
    $r->post('admin/stores/(:segment)/products', 'AdminController::createProduct/$1');
    $r->post('admin/stores/(:segment)/products/(:segment)', 'AdminController::product/$1/$2');
    $r->delete('admin/stores/(:segment)/products/(:segment)', 'AdminController::deleteProduct/$1/$2');

    // Simulator (demo mode only)
    $r->get('sim/board', 'SimController::board');
    $r->put('sim/settings', 'SimController::settings');
    $r->post('sim/reset', 'SimController::reset');
});
