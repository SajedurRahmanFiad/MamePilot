<?php

declare(strict_types=1);

namespace App;

/**
 * Sends WhatsApp alerts to the configured notification number when the SMS
 * balance drops to the configured threshold or the service subscription is
 * approaching / has passed its expiry date.
 *
 * Registered as a request-shutdown scheduler (the same pattern as the other
 * schedulers) so deployments without cron still get timely alerts. A shared
 * filesystem marker keeps the check cheap and the daily alert ledger table
 * prevents duplicate messages.
 */
final class AdminAlertScheduler
{
    private const DEFAULT_CHECK_SECONDS = 300;

    public function __construct(
        private Database $database,
        private Auth $auth,
        private Config $config,
    ) {
    }

    public function triggerIfNeeded(): void
    {
        try {
            if (!$this->claimCheckWindow()) return;

            $defaults = $this->database->fetchOne('SELECT * FROM system_defaults LIMIT 1');
            if ($defaults === null) return;
            if (!(bool) ($defaults['whatsapp_alerts_enabled'] ?? false)) return;
            if ($this->normalizePhone($defaults['alert_phone_number'] ?? '') === '') return;

            $backgroundAuth = $this->backgroundAdminAuth();
            if ($backgroundAuth === null) return;

            $this->ensureTables();
            $this->checkSmsBalance($defaults, $backgroundAuth);
            $this->checkSubscriptionExpiry($defaults, $backgroundAuth);
        } catch (\Throwable $exception) {
            error_log('WhatsApp admin alert check failed: ' . $exception->getMessage());
        }
    }

    /** @param array<string, mixed> $defaults */
    private function checkSmsBalance(array $defaults, Auth $backgroundAuth): void
    {
        $threshold = (float) ($defaults['sms_balance_alert_threshold'] ?? 0);
        if ($threshold <= 0) return;

        $result = (new SmsApi($this->database, $backgroundAuth, $this->config))->fetchSmsBalance();
        if (empty($result['success'])) return;
        $balance = (float) ($result['balance'] ?? 0);
        if ($balance > $threshold) return;

        $alertKey = 'sms-balance:' . gmdate('Y-m-d');
        if (!$this->claimAlertKey($alertKey)) return;

        $text = '⚠️ MamePilot SMS alert: the SMS balance is ৳' . number_format($balance, 2)
            . ', at or below the configured threshold of ৳' . number_format($threshold, 2)
            . '. Please recharge the SMS balance so outgoing messages keep sending.';
        $this->sendAlert($backgroundAuth, $alertKey, $text, [
            'kind' => 'sms_balance',
            'balance' => $balance,
            'threshold' => $threshold,
        ]);
    }

    /** @param array<string, mixed> $defaults */
    private function checkSubscriptionExpiry(array $defaults, Auth $backgroundAuth): void
    {
        $notifyDays = (int) ($defaults['subscription_expiry_alert_days'] ?? 3);
        if ($notifyDays < 0) return;

        $state = (new ServiceLifecycle($this->database, $this->config))->getState();
        $status = (string) ($state['state'] ?? 'unconfigured');
        if (in_array($status, ['unconfigured', 'renewing'], true)) return;

        $dueAt = trim((string) ($state['dueAt'] ?? ''));
        if ($dueAt === '') return;
        try {
            $dueDate = new \DateTimeImmutable($dueAt, new \DateTimeZone('UTC'));
        } catch (\Throwable) {
            return;
        }

        $now = new \DateTimeImmutable('now', new \DateTimeZone('UTC'));
        $billingVersion = max(1, (int) ($state['billingVersion'] ?? 1));
        $dueLabel = $dueDate->format('Y-m-d');

        if ($now >= $dueDate) {
            $alertKey = 'service-subscription-expired:' . $billingVersion . ':' . gmdate('Y-m-d');
            $text = '⚠️ MamePilot subscription alert: the service subscription expired on ' . $dueLabel
                . '. Renew it from the Subscriptions page to restore normal operations.';
        } else {
            $daysLeft = (int) floor(($dueDate->getTimestamp() - $now->getTimestamp()) / 86400);
            if ($daysLeft > $notifyDays) return;
            $alertKey = 'service-subscription-warning:' . $billingVersion . ':' . gmdate('Y-m-d');
            $text = '⚠️ MamePilot subscription alert: the service subscription expires on ' . $dueLabel
                . ' (in ' . $daysLeft . ' day' . ($daysLeft === 1 ? '' : 's') . ')'
                . '. Renew it from the Subscriptions page to avoid losing access.';
        }

        if (!$this->claimAlertKey($alertKey)) return;
        $this->sendAlert($backgroundAuth, $alertKey, $text, [
            'kind' => 'subscription_expiry',
            'state' => $status,
            'dueAt' => $dueAt,
        ]);
    }

    /**
     * Deliver the alert through the WhatsApp connection. The ledger entry is
     * released on failure so the next check window can retry the message.
     *
     * @param array<string, mixed> $detail
     */
    private function sendAlert(Auth $backgroundAuth, string $alertKey, string $text, array $detail): void
    {
        try {
            (new WhatsAppApi($this->database, $backgroundAuth, $this->config))->sendAdminAlertWhatsApp(['text' => $text]);
            $this->database->execute(
                'UPDATE admin_alert_log SET detail = :detail WHERE alert_key = :key',
                [':detail' => json_encode($detail), ':key' => $alertKey]
            );
        } catch (\Throwable $exception) {
            $this->releaseAlertKey($alertKey);
            error_log('WhatsApp admin alert could not be sent: ' . $exception->getMessage());
        }
    }

    private function claimAlertKey(string $alertKey): bool
    {
        return $this->database->execute(
            'INSERT IGNORE INTO admin_alert_log (id, alert_key, sent_at) VALUES (:id, :key, :sent_at)',
            [':id' => bin2hex(random_bytes(16)), ':key' => $alertKey, ':sent_at' => $this->database->nowUtc()]
        ) > 0;
    }

    private function releaseAlertKey(string $alertKey): void
    {
        $this->database->execute('DELETE FROM admin_alert_log WHERE alert_key = :key', [':key' => $alertKey]);
    }

    /**
     * Alerts run with a durable Admin/Developer background context so the
     * admin-only WhatsApp send path stays intact for scheduled work.
     */
    private function backgroundAdminAuth(): ?Auth
    {
        $row = $this->database->fetchOne(
            "SELECT id FROM users
             WHERE role IN ('Admin', 'Developer') AND deleted_at IS NULL
             ORDER BY FIELD(role, 'Admin', 'Developer'), created_at ASC
             LIMIT 1"
        );
        if ($row === null) return null;
        try {
            return $this->auth->forUserId((string) $row['id']);
        } catch (\Throwable) {
            return null;
        }
    }

    /**
     * Request shutdown remains a fallback for deployments without cron, but a
     * shared filesystem marker prevents every API request from repeating the
     * check queries.
     */
    private function claimCheckWindow(): bool
    {
        $interval = max(30, (int) ($this->config->get('ADMIN_ALERT_CHECK_SECONDS', (string) self::DEFAULT_CHECK_SECONDS) ?? self::DEFAULT_CHECK_SECONDS));
        $databaseName = trim((string) ($this->config->get('DB_NAME', 'mamepilot') ?? 'mamepilot'));
        $marker = rtrim(sys_get_temp_dir(), DIRECTORY_SEPARATOR)
            . DIRECTORY_SEPARATOR
            . 'mamepilot-admin-alert-check-' . substr(hash('sha256', $databaseName), 0, 24) . '.lock';
        $handle = @fopen($marker, 'c+');
        if (!is_resource($handle)) return true;
        if (!@flock($handle, LOCK_EX | LOCK_NB)) {
            @fclose($handle);
            return false;
        }

        try {
            @rewind($handle);
            $lastCheck = (int) trim((string) @stream_get_contents($handle));
            if ($lastCheck > 0 && $lastCheck >= time() - $interval) return false;
            @ftruncate($handle, 0);
            @rewind($handle);
            @fwrite($handle, (string) time());
            @fflush($handle);
            return true;
        } finally {
            @flock($handle, LOCK_UN);
            @fclose($handle);
        }
    }

    private function normalizePhone($value): string
    {
        return preg_replace('/[^0-9]/', '', (string) ($value ?? '')) ?: '';
    }

    private function ensureTables(): void
    {
        $this->database->execute(
            'CREATE TABLE IF NOT EXISTS admin_alert_log (
                id VARCHAR(64) NOT NULL,
                alert_key VARCHAR(191) NOT NULL,
                detail TEXT NULL,
                sent_at DATETIME NOT NULL,
                PRIMARY KEY (id),
                UNIQUE KEY uniq_admin_alert_log_key (alert_key)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
        );
    }
}
