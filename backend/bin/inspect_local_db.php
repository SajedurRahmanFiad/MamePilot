<?php

declare(strict_types=1);

require_once dirname(__DIR__) . '/bootstrap.php';

use App\Config;
use App\Database;

$config = Config::load(dirname(__DIR__, 2));
$database = new Database($config);
$pdo = $database->connect();

echo "--- VIEW ---" . PHP_EOL;
foreach ($pdo->query('SHOW CREATE VIEW orders_with_customer_creator') as $row) {
    echo $row['Create View'] . PHP_EOL;
}

echo PHP_EOL . "--- INDEXES on woocommerce_order_links ---" . PHP_EOL;
foreach ($pdo->query("SHOW INDEX FROM woocommerce_order_links") as $row) {
    echo $row['Key_name'] . ' | col=' . $row['Column_name'] . ' | seq=' . $row['Seq_in_index'] . PHP_EOL;
}

echo PHP_EOL . "--- STORES ---" . PHP_EOL;
foreach ($pdo->query('SELECT id, store_name FROM woocommerce_stores') as $row) {
    echo $row['id'] . ' | ' . $row['store_name'] . PHP_EOL;
}

echo PHP_EOL . "--- SAMPLE IMPORTED ORDERS ---" . PHP_EOL;
$sql = "SELECT o.id, o.order_number, o.created_by,
    (SELECT s.store_name FROM woocommerce_order_links l JOIN woocommerce_stores s ON s.id = l.store_id WHERE l.order_id = o.id LIMIT 1) AS store_name
    FROM orders o WHERE o.created_by = 'woocommerce-system' AND o.deleted_at IS NULL ORDER BY o.created_at DESC LIMIT 5";
foreach ($pdo->query($sql) as $row) {
    echo $row['order_number'] . ' | created_by=' . $row['created_by'] . ' | store=' . ($row['store_name'] ?? 'NULL') . PHP_EOL;
}
