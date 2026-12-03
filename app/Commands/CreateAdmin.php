<?php

namespace App\Commands;

use App\Libraries\Auth;
use App\Libraries\Permissions;
use CodeIgniter\CLI\BaseCommand;
use CodeIgniter\CLI\CLI;

/**
 * php spark hatidko:admin <email> <first name> <last name>
 *
 * Creates a super admin (or promotes nothing: an existing email is refused).
 * The password is asked for on the terminal so it never lands in shell history.
 */
class CreateAdmin extends BaseCommand
{
    protected $group       = 'HatidKo';
    protected $name        = 'hatidko:admin';
    protected $description = 'Create a super admin account for the admin console.';
    protected $usage       = 'hatidko:admin <email> <first name> <last name>';

    public function run(array $params)
    {
        [$email, $first, $last] = array_pad($params, 3, null);
        $email = strtolower(trim((string) ($email ?? CLI::prompt('Email'))));
        $first = trim((string) ($first ?? CLI::prompt('First name')));
        $last  = trim((string) ($last ?? CLI::prompt('Last name')));
        if (! Auth::isEmail($email) || mb_strlen($first) < 2 || mb_strlen($last) < 2) {
            CLI::error('Give a valid email and first/last names of 2+ characters.');

            return EXIT_USER_INPUT;
        }
        $db = db_connect();
        if ($db->table('users')->where('email', $email)->countAllResults()) {
            CLI::error('An account with that email already exists. Change it in the admin console instead.');

            return EXIT_USER_INPUT;
        }
        $pw = CLI::prompt('Password (8+ characters)', null, 'required');
        if (strlen($pw) < 8) {
            CLI::error('Password must contain at least 8 characters.');

            return EXIT_USER_INPUT;
        }
        $now = date('Y-m-d H:i:s');
        $db->table('users')->insert([
            'role' => 'admin', 'role_key' => Permissions::SUPER_ROLE, 'first_name' => $first, 'last_name' => $last, 'email' => $email,
            'password_hash' => password_hash($pw, PASSWORD_DEFAULT), 'is_demo' => 0, 'status' => 'active', 'created_at' => $now, 'updated_at' => $now,
        ]);
        CLI::write('Super admin created. Sign in at #/admin/signin.', 'green');

        return EXIT_SUCCESS;
    }
}
