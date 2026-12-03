<?php

namespace App\Controllers\Api;

use App\Libraries\AdminService;
use App\Libraries\DriverCredit;
use App\Libraries\Settings;
use App\Libraries\Wallet;
use CodeIgniter\HTTP\ResponseInterface;

/**
 * Admin console API. Every action needs an admin account with the matching
 * permission (see App\Libraries\Permissions); the UI only hides what is denied.
 */
class AdminController extends ApiController
{
    private function svc(): AdminService
    {
        return new AdminService($this->db);
    }

    /** Admin account with `$permission`, or an error response. */
    private function need(string $permission): ?ResponseInterface
    {
        if ($r = $this->guard('admin')) {
            return $r;
        }

        return $this->actor->can($permission) ? null : $this->error('Your admin role does not allow this.', 403);
    }

    public function overview(): ResponseInterface
    {
        return $this->need('accounts.view') ?? $this->ok($this->svc()->overview());
    }

    /* ---------------- accounts ---------------- */

    public function accounts(): ResponseInterface
    {
        return $this->need('accounts.view') ?? $this->ok($this->svc()->listAccounts($this->request->getGet()));
    }

    public function account(int $id): ResponseInterface
    {
        if ($r = $this->need('accounts.view')) {
            return $r;
        }
        $a = $this->svc()->account($id);

        return $a ? $this->ok(['account' => $a]) : $this->error('Account not found.', 404);
    }

    public function create(): ResponseInterface
    {
        return $this->need('accounts.manage') ?? $this->result($this->svc()->create($this->actor, $this->input()));
    }

    public function update(int $id): ResponseInterface
    {
        return $this->need('accounts.manage') ?? $this->result($this->svc()->update($this->actor, $id, $this->input()));
    }

    public function password(int $id): ResponseInterface
    {
        return $this->need('accounts.manage') ?? $this->result($this->svc()->resetPassword($this->actor, $id, (string) ($this->input()['password'] ?? '')));
    }

    /** POST admin/accounts/:id/wallet {amount, note}: add or deduct a customer's wallet balance. */
    public function wallet(int $id): ResponseInterface
    {
        if ($r = $this->need('wallet.manage')) {
            return $r;
        }
        $u = $this->db->table('users')->where('id', $id)->get()->getRowArray();
        if (! $u || $u['role'] !== 'customer') {
            return $this->error('Customer not found.', 404);
        }
        $in  = $this->input();
        $res = (new Wallet($this->db))->adjust($this->actor, $id, $in['amount'] ?? 0, (string) ($in['note'] ?? ''));
        if ($res['ok']) {
            $this->svc()->log($this->actor, 'wallet.adjust', 'user', (string) $id, sprintf('Wallet %s ₱%s: %s', (float) $in['amount'] > 0 ? 'added' : 'deducted', number_format(abs((float) $in['amount']), 2), trim((string) $in['note'])));
            $res['account'] = $this->svc()->account($id);
        }

        return $this->result($res);
    }

    /** POST admin/accounts/:id/credit {amount, note, reference?}: load or deduct a driver's credit. */
    public function credit(int $id): ResponseInterface
    {
        if ($r = $this->need('credit.manage')) {
            return $r;
        }
        $d = $this->db->table('drivers d')->select('d.id')->join('users u', "u.id = d.user_id AND u.role = 'driver'")->where('u.id', $id)->get()->getRowArray();
        if (! $d) {
            return $this->error('Driver not found.', 404);
        }
        $in  = $this->input();
        $res = (new DriverCredit($this->db))->adjust($this->actor, $d['id'], $in['amount'] ?? 0, (string) ($in['note'] ?? ''), (string) ($in['reference'] ?? ''));
        if ($res['ok']) {
            $this->svc()->log($this->actor, 'credit.adjust', 'user', (string) $id, sprintf('Credit %s ₱%s for %s: %s', (float) $in['amount'] > 0 ? 'loaded' : 'deducted', number_format(abs((float) $in['amount']), 2), $d['id'], trim((string) $in['note'])));
            $res['account'] = $this->svc()->account($id);
        }

        return $this->result($res);
    }

    /* ---------------- roles ---------------- */

    public function roles(): ResponseInterface
    {
        return $this->need('accounts.view') ?? $this->ok($this->svc()->roles());
    }

    public function createRole(): ResponseInterface
    {
        return $this->need('roles.manage') ?? $this->result($this->svc()->saveRole($this->actor, null, $this->input()));
    }

    public function updateRole(string $key): ResponseInterface
    {
        return $this->need('roles.manage') ?? $this->result($this->svc()->saveRole($this->actor, $key, $this->input()));
    }

    public function deleteRole(string $key): ResponseInterface
    {
        return $this->need('roles.manage') ?? $this->result($this->svc()->deleteRole($this->actor, $key));
    }

    /* ---------------- top-ups ---------------- */

    public function topups(): ResponseInterface
    {
        if ($r = $this->guard('admin')) {
            return $r;
        }
        if (! $this->actor->can('wallet.manage') && ! $this->actor->can('credit.manage')) {
            return $this->error('Your admin role does not allow this.', 403);
        }
        $q = $this->request->getGet();
        // An admin who manages only one kind sees only that kind.
        if (! $this->actor->can('wallet.manage')) {
            $q['kind'] = 'credit';
        } elseif (! $this->actor->can('credit.manage')) {
            $q['kind'] = 'wallet';
        }

        return $this->ok($this->svc()->topups($q));
    }

    /** POST admin/topups/(wallet|credit)/:id/(approve|reject) {note?} */
    public function review(string $kind, int $id, string $decision): ResponseInterface
    {
        $perm = $kind === 'credit' ? 'credit.manage' : 'wallet.manage';
        if ($r = $this->need($perm)) {
            return $r;
        }
        if (! in_array($kind, ['wallet', 'credit'], true) || ! in_array($decision, ['approve', 'reject'], true)) {
            return $this->error('Not found.', 404);
        }
        $note    = (string) ($this->input()['note'] ?? '');
        $approve = $decision === 'approve';
        if (! $approve && mb_strlen(trim($note)) < 3) {
            return $this->error('Please check the highlighted fields.', 422, ['note' => 'Tell the account holder why (at least 3 characters).']);
        }
        $res = $kind === 'credit'
            ? (new DriverCredit($this->db))->review($this->actor, $id, $approve, $note)
            : (new Wallet($this->db))->review($this->actor, $id, $approve, $note);
        if ($res['ok']) {
            $target = $kind === 'credit'
                ? (string) ($this->db->table('drivers')->select('user_id')->where('id', $res['driverId'])->get()->getRow()->user_id ?? '')
                : (string) $res['userId'];
            $this->svc()->log($this->actor, $kind . '.' . $decision, 'user', $target, sprintf('%s %s top-up #%d of ₱%s%s',
                $approve ? 'Approved' : 'Rejected', $kind === 'credit' ? 'driver credit' : 'wallet', $id, number_format((float) $res['amount'], 2), trim($note) !== '' ? ': ' . trim($note) : ''));
        }

        return $this->result($res, ['pending' => $this->svc()->pendingCounts()]);
    }

    /* ---------------- settings & audit ---------------- */

    public function settings(): ResponseInterface
    {
        return $this->need('accounts.view') ?? $this->ok(['settings' => Settings::all($this->db), 'rules' => Settings::RULES]);
    }

    public function saveSettings(): ResponseInterface
    {
        if ($r = $this->need('settings.manage')) {
            return $r;
        }
        [$errors, $changed] = Settings::save($this->db, $this->input(), $this->actor->userId);
        if ($errors) {
            return $this->error('Please check the highlighted fields.', 422, $errors);
        }
        if ($changed) {
            $this->svc()->log($this->actor, 'settings.update', 'settings', 'platform', 'Changed ' . implode('; ', array_map(
                static fn ($k, $v) => sprintf('%s %s → %s', Settings::RULES[$k]['label'], $v[0], $v[1]), array_keys($changed), $changed)));
        }

        return $this->ok(['settings' => Settings::all($this->db), 'rules' => Settings::RULES]);
    }

    public function audit(): ResponseInterface
    {
        return $this->need('accounts.view') ?? $this->ok(['audit' => $this->svc()->audit(null, 100)]);
    }
}
