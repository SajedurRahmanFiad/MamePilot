-- WhatsApp alert settings in System Defaults: notification phone number,
-- SMS balance threshold, and days-before-subscription-expiry to notify.
-- The admin_alert_log table is the daily dedupe ledger used by
-- AdminAlertScheduler so each alert type is sent at most once per day.

CALL sp_add_col('system_defaults', 'whatsapp_alerts_enabled', 'TINYINT(1) NOT NULL DEFAULT 0');
CALL sp_add_col('system_defaults', 'alert_phone_number', 'VARCHAR(32) NULL');
CALL sp_add_col('system_defaults', 'sms_balance_alert_threshold', 'DECIMAL(12,2) NOT NULL DEFAULT 0.00');
CALL sp_add_col('system_defaults', 'subscription_expiry_alert_days', 'INT NOT NULL DEFAULT 3');

CREATE TABLE IF NOT EXISTS admin_alert_log (
    id VARCHAR(64) NOT NULL,
    alert_key VARCHAR(191) NOT NULL,
    detail TEXT NULL,
    sent_at DATETIME NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uniq_admin_alert_log_key (alert_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
