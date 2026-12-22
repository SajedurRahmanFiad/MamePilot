<?php

declare(strict_types=1);

require_once dirname(__DIR__) . '/bootstrap.php';

use App\Config;
use App\Database;

$config = Config::load(dirname(__DIR__, 2));
$database = new Database($config);
$pdo = $database->connect();

$root = dirname(__DIR__, 2);
$mismatches = 0;

foreach ($pdo->query('SELECT version, checksum FROM schema_migrations ORDER BY version') as $row) {
    $file = $root . '/migrations/' . $row['version'];
    $current = is_file($file) ? hash_file('sha256', $file) : 'MISSING FILE';
    if ($current !== $row['checksum']) {
        $mismatches++;
        echo $row['version'] . PHP_EOL;
        echo '  db:   ' . $row['checksum'] . PHP_EOL;
        echo '  file: ' . $current . PHP_EOL;
    }
}

echo $mismatches === 0 ? "All applied migration checksums match." . PHP_EOL : "Mismatched: {$mismatches}" . PHP_EOL;
