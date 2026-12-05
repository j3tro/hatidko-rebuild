<?php

namespace App\Controllers\Api;

use App\Libraries\Auth;
use App\Libraries\DemoAccounts;
use App\Libraries\Presence;
use CodeIgniter\HTTP\ResponseInterface;

/**
 * Sign in / sign up / sign out (legacy AuthController rules), plus demo actor
 * contexts for the simulator and `?demo=` links (demo mode only).
 */
class AuthController extends ApiController
{
    public function me(): ResponseInterface
    {
        return $this->ok(['session' => $this->actor?->toClient()]);
    }

    public function signin(): ResponseInterface
    {
        $in      = $this->input();
        $contact = trim((string) ($in['contact'] ?? ''));
        $role    = in_array($in['role'] ?? 'customer', ['customer', 'driver', 'vendor', 'admin'], true) ? $in['role'] : 'customer';
        $errors  = [];
        if ($contact === '') {
            $errors['contact'] = 'Enter your email address or mobile number.';
        } elseif (! Auth::isEmail($contact) && ! Auth::isMobile($contact)) {
            $errors['contact'] = 'Use a valid email (name@example.com) or PH mobile (09XXXXXXXXX).';
        }
        if (($in['password'] ?? '') === '') {
            $errors['password'] = 'Enter your password.';
        }
        if ($errors) {
            return $this->error('Please check the highlighted fields.', 422, $errors);
        }

        [$actor, $err] = $this->auth->verify($contact, (string) $in['password'], $role, $in['storeId'] ?? null);
        if (! $actor) {
            return $this->error($err, 401);
        }

        // Inside a demo or simulator pane, sign-in creates an isolated identity and
        // never replaces the browser-wide session cookie (that would sign the
        // admin who opened the simulator out of their own console).
        if (($in['context'] ?? '') === 'demo') {
            $issued = $this->cfg->demoMode ? $this->auth->issueDemoToken($actor->userId, $actor->storeId) : null;
            if ($issued) {
                return $this->ok(['session' => $issued[1]->toClient(), 'demoToken' => $issued[0]]);
            }

            return $this->error('Open this account from the admin simulator instead of signing in here.', 409);
        }
        $this->auth->startSession($actor);

        return $this->ok(['session' => $actor->toClient()]);
    }

    public function signup(): ResponseInterface
    {
        $in      = $this->input();
        // Customers and vendors sign themselves up; drivers and admins are created by HatidKo.
        $role    = ($in['role'] ?? 'customer') === 'vendor' ? 'vendor' : 'customer';
        $first   = trim((string) ($in['firstName'] ?? ''));
        $last    = trim((string) ($in['lastName'] ?? ''));
        $contact = trim((string) ($in['contact'] ?? ''));
        $pw      = (string) ($in['password'] ?? '');
        $e       = [];
        if (($in['context'] ?? '') === 'demo') {
            return $this->error('Create accounts from the admin console, then open them in the simulator.', 409);
        }
        if (mb_strlen($first) < 2) {
            $e['firstName'] = 'First name needs at least 2 characters.';
        }
        if (mb_strlen($last) < 2) {
            $e['lastName'] = 'Last name needs at least 2 characters.';
        }
        $isEmail = Auth::isEmail($contact);
        if ($contact === '') {
            $e['contact'] = 'Enter either an email address or mobile number.';
        } elseif (! $isEmail && ! Auth::isMobile($contact)) {
            $e['contact'] = 'Use a valid email or PH mobile number (09XXXXXXXXX).';
        } else {
            $norm = Auth::normalizeContact($contact);
            if ($this->db->table('users')->where($isEmail ? 'email' : 'mobile', $norm)->countAllResults()) {
                $e['contact'] = 'An account with that email or mobile number already exists.';
            }
        }
        if (strlen($pw) < 8) {
            $e['password'] = 'Password must contain at least 8 characters.';
        }
        if ($pw !== (string) ($in['confirm'] ?? '')) {
            $e['confirm'] = 'Passwords must match.';
        }
        if (empty($in['terms'])) {
            $e['terms'] = 'Please accept the demo terms to continue.';
        }
        if ($e) {
            return $this->error('Please check the highlighted fields.', 422, $e);
        }

        $norm = Auth::normalizeContact($contact);
        $this->db->table('users')->insert([
            'role' => $role, 'first_name' => mb_substr($first, 0, 60), 'last_name' => mb_substr($last, 0, 60),
            'email' => $isEmail ? $norm : null, 'mobile' => $isEmail ? null : $norm,
            'password_hash' => password_hash($pw, PASSWORD_DEFAULT), 'is_demo' => 0, 'status' => 'active',
            'created_at' => date('Y-m-d H:i:s'), 'updated_at' => date('Y-m-d H:i:s'),
        ]);

        if ($role === 'vendor') {
            // New vendors are signed in straight away so they can create their store.
            $actor = $this->auth->loadActor((int) $this->db->insertID(), null, 'session');
            $this->auth->startSession($actor);

            return $this->response->setStatusCode(201)->setJSON(['ok' => true, 'session' => $actor->toClient()]);
        }

        // Legacy parity: after registration the customer is sent to Sign In.
        return $this->response->setStatusCode(201)->setJSON(['ok' => true]);
    }

    public function signout(): ResponseInterface
    {
        if ($this->actor) {
            (new Presence($this->db))->forget($this->actor);
        }
        $token = $this->request->getHeaderLine(Auth::DEMO_HEADER);
        if ($token !== '') {
            $this->auth->revokeDemoToken($token);
        } else {
            $this->auth->endSession();
        }

        return $this->ok();
    }

    /* ---------------- demo mode ---------------- */

    /** Demo accounts for sign-in shortcuts and the simulator driver picker. */
    public function demoAccounts(): ResponseInterface
    {
        if ($r = $this->demoOnly()) {
            return $r;
        }
        $pub = static fn (array $a) => ['firstName' => $a['first_name'], 'lastName' => $a['last_name'], 'contact' => $a['email'], 'password' => $a['password']];

        return $this->ok([
            'customer' => ['role' => 'customer'] + $pub(DemoAccounts::CUSTOMER),
            'vendor'   => ['role' => 'vendor'] + $pub(DemoAccounts::VENDOR),
            'admin'    => ['role' => 'admin'] + $pub(DemoAccounts::ADMIN),
            'drivers'  => array_map(static fn ($d) => ['role' => 'driver', 'driverId' => $d['driver_id'], 'vehicle' => $d['vehicle'], 'model' => $d['model'],
                'color' => $d['color'], 'plate' => $d['plate'], 'lgu' => $d['lgu'], 'since' => $d['since']] + $pub($d), DemoAccounts::DRIVERS),
        ]);
    }

    /** Create a demo actor context: { role, driverId?, storeId? } → { demoToken, session }. */
    public function demoActor(): ResponseInterface
    {
        if ($r = $this->demoOnly()) {
            return $r;
        }
        $in   = $this->input();
        $role = (string) ($in['role'] ?? '');
        if (! in_array($role, ['customer', 'driver', 'vendor'], true)) {
            return $this->error('Unknown role.', 422);
        }
        $uid = $this->auth->demoUserByLookup($role, $in['driverId'] ?? null);
        if (! $uid) {
            return $this->error('Demo account not found.', 404);
        }
        $issued = $this->auth->issueDemoToken($uid, $in['storeId'] ?? null);
        if (! $issued) {
            return $this->error('That demo account cannot manage this store.', 422);
        }

        return $this->ok(['demoToken' => $issued[0], 'session' => $issued[1]->toClient()]);
    }
}
