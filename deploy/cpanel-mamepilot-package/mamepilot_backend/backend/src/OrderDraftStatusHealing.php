<?php

declare(strict_types=1);

namespace App;

use RuntimeException;
use Throwable;

/** Applies the initial order-status rename once, even when schema-only skips data updates. */
final class OrderDraftStatusHealing
{
    private const MIGRATION_NAME = '2026-11-30_order_draft_status_healing.sql';
    private static bool $healedThisRequest = false;

    public static function run(Database $database, Config $config): void
    {
        if (self::$healedThisRequest) {
            return;
        }

        $migrationDirectory = $config->get(
            'MIGRATION_PATH',
            dirname(__DIR__, 2) . DIRECTORY_SEPARATOR . 'migrations'
        );
        $migrationPath = rtrim((string) $migrationDirectory, DIRECTORY_SEPARATOR)
            . DIRECTORY_SEPARATOR . self::MIGRATION_NAME;
        $checksum = is_file($migrationPath) ? hash_file('sha256', $migrationPath) : false;
        if ($checksum === false) {
            throw new RuntimeException('Order status healing migration is missing or unreadable.');
        }

        $pdo = $database->connect();
        $migrationTable = $pdo->prepare(
            'SELECT 1 FROM information_schema.TABLES
             WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = :table_name LIMIT 1'
        );
        $migrationTable->execute([':table_name' => 'schema_migrations']);
        if ($migrationTable->fetchColumn() === false) {
            $pdo->exec(
                'CREATE TABLE IF NOT EXISTS schema_migrations (
                    version VARCHAR(191) NOT NULL,
                    checksum VARCHAR(64) NOT NULL,
                    applied_at DATETIME NOT NULL,
                    PRIMARY KEY (version),
                    KEY idx_schema_migrations_applied_at (applied_at)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
            );
        }

        $databaseName = (string) $config->get('DB_NAME', 'mamepilot');
        $lockName = 'mamepilot_order_draft_' . substr(hash('sha256', $databaseName), 0, 32);
        $lock = $pdo->prepare('SELECT GET_LOCK(:lock_name, 10)');
        $lock->execute([':lock_name' => $lockName]);
        if ((int) $lock->fetchColumn() !== 1) {
            throw new RuntimeException('Could not acquire the order status healing lock.');
        }

        try {
            $appliedQuery = $pdo->prepare('SELECT checksum FROM schema_migrations WHERE version = :version LIMIT 1');
            $appliedQuery->execute([':version' => self::MIGRATION_NAME]);
            $appliedChecksum = $appliedQuery->fetchColumn();
            if ($appliedChecksum !== false) {
                self::$healedThisRequest = true;
                return;
            }

            $pdo->beginTransaction();
            try {
                $healedOrders = $pdo->exec(
                    "UPDATE orders
                     SET status = 'Draft'
                     WHERE status = 'Created'
                        OR (
                          status = 'On Hold'
                          AND CASE
                            WHEN JSON_VALID(history) = 1 THEN
                              JSON_EXTRACT(history, '$.onHold') IS NULL
                              OR TRIM(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(history, '$.onHold')), '')) = ''
                            ELSE TRUE
                          END
                        )"
                );
                $pdo->exec(
                    "UPDATE voice_survey_settings
                     SET trigger_statuses = JSON_ARRAY('Draft')
                     WHERE JSON_VALID(trigger_statuses) = 1
                       AND JSON_CONTAINS(trigger_statuses, JSON_QUOTE('On Hold'))"
                );
                $record = $pdo->prepare(
                    'INSERT INTO schema_migrations (version, checksum, applied_at)
                     VALUES (:version, :checksum, :applied_at)'
                );
                $record->execute([
                    ':version' => self::MIGRATION_NAME,
                    ':checksum' => $checksum,
                    ':applied_at' => gmdate('Y-m-d H:i:s'),
                ]);
                $pdo->commit();
                self::$healedThisRequest = true;
                if ($healedOrders > 0) {
                    error_log(sprintf('Order status healing changed %d existing order(s) to Draft.', $healedOrders));
                }
            } catch (Throwable $exception) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                throw $exception;
            }
        } finally {
            $release = $pdo->prepare('SELECT RELEASE_LOCK(:lock_name)');
            $release->execute([':lock_name' => $lockName]);
        }
    }
}
