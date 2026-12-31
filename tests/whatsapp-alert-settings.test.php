<?php

declare(strict_types=1);

function whatsappAlertAssert(bool $condition, string $message): void
{
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

$root = dirname(__DIR__);
$masterSource = (string) file_get_contents($root . '/backend/src/MasterDataApi.php');
$whatsappSource = (string) file_get_contents($root . '/backend/src/WhatsAppApi.php');
$schedulerSource = (string) file_get_contents($root . '/backend/src/AdminAlertScheduler.php');
$featureAccessSource = (string) file_get_contents($root . '/backend/src/FeatureAccess.php');
$lifecycleSource = (string) file_get_contents($root . '/backend/src/ServiceLifecycle.php');
$indexSource = (string) file_get_contents($root . '/backend/public/index.php');
$settingsSource = (string) file_get_contents($root . '/pages/Settings.tsx');
$typesSource = (string) file_get_contents($root . '/types.ts');
$queriesSource = (string) file_get_contents($root . '/src/services/supabaseQueries.ts');
$mutationsSource = (string) file_get_contents($root . '/src/hooks/useMutations.ts');
$migrationSource = (string) file_get_contents($root . '/migrations/2026-12-28_whatsapp_alert_settings.sql');
$templateMigrationSource = (string) file_get_contents($root . '/migrations/2026-12-31_whatsapp_alert_template.sql');
$schemaSource = (string) file_get_contents($root . '/backend/database/schema-only.sql');

// --- System defaults persistence -------------------------------------------

$fetchStart = strpos($masterSource, 'public function fetchSystemDefaults');
$fetchEnd = strpos($masterSource, 'public function updateSystemDefaults');
whatsappAlertAssert(
    $fetchStart !== false && $fetchEnd !== false && $fetchEnd > $fetchStart,
    'Unable to locate fetchSystemDefaults.'
);
$fetchSource = substr($masterSource, $fetchStart, $fetchEnd - $fetchStart);
foreach (['whatsappAlertsEnabled', 'alertPhoneNumber', 'alertTemplateName', 'alertTemplateLanguage', 'smsBalanceAlertThreshold', 'subscriptionExpiryAlertDays'] as $field) {
    whatsappAlertAssert(
        str_contains($fetchSource, "'{$field}'"),
        "fetchSystemDefaults must return the {$field} setting."
    );
}

$updateStart = strpos($masterSource, 'public function updateSystemDefaults');
$normalizeStart = strpos($masterSource, 'private function normalizeCapabilities');
whatsappAlertAssert(
    $updateStart !== false && $normalizeStart !== false && $normalizeStart > $updateStart,
    'Unable to locate updateSystemDefaults.'
);
$updateSource = substr($masterSource, $updateStart, $normalizeStart - $updateStart);
foreach (['whatsappAlertsEnabled', 'alertPhoneNumber', 'alertTemplateName', 'alertTemplateLanguage', 'smsBalanceAlertThreshold', 'subscriptionExpiryAlertDays'] as $field) {
    whatsappAlertAssert(
        str_contains($updateSource, "array_key_exists('{$field}', \$params)"),
        "updateSystemDefaults must persist the {$field} setting."
    );
}
whatsappAlertAssert(
    str_contains($updateSource, 'INVALID_ALERT_PHONE_NUMBER')
        && str_contains($updateSource, 'international country code'),
    'The alert phone number must be validated with an international-country-code error.'
);
whatsappAlertAssert(
    str_contains($updateSource, 'INVALID_SMS_BALANCE_ALERT_THRESHOLD')
        && str_contains($updateSource, 'INVALID_SUBSCRIPTION_EXPIRY_ALERT_DAYS'),
    'The SMS threshold and subscription expiry days must be validated.'
);
whatsappAlertAssert(
    str_contains($updateSource, 'columnExists(\'system_defaults\', \'whatsapp_alerts_enabled\')'),
    'New alert columns must be created lazily for existing databases.'
);
whatsappAlertAssert(
    str_contains($updateSource, 'INVALID_ALERT_TEMPLATE_NAME')
        && str_contains($updateSource, 'INVALID_ALERT_TEMPLATE_LANGUAGE'),
    'The approved alert template name and language must be validated.'
);

// --- WhatsApp test/alert send action ----------------------------------------

$sendStart = strpos($whatsappSource, 'public function sendAdminAlertWhatsApp');
$sendEnd = strpos($whatsappSource, 'private function normalizeAlertPhone');
whatsappAlertAssert(
    $sendStart !== false && $sendEnd !== false && $sendEnd > $sendStart,
    'WhatsAppApi must expose the sendAdminAlertWhatsApp action.'
);
$sendSource = substr($whatsappSource, $sendStart, $sendEnd - $sendStart);
whatsappAlertAssert(
    str_contains($sendSource, '$this->requireAdmin()')
        && str_contains($sendSource, '$this->requireConfiguredSettings()'),
    'Admin alert sends must require an admin and a configured WhatsApp connection.'
);
whatsappAlertAssert(
    str_contains($sendSource, 'upsertInboundContact')
        && str_contains($sendSource, 'storeOutboundMessage'),
    'Admin alert sends must be stored in the WhatsApp inbox.'
);
whatsappAlertAssert(
    str_contains($sendSource, 'normalizeAlertPhone'),
    'Admin alert sends must normalize the configured notification number.'
);
whatsappAlertAssert(
    str_contains($sendSource, '$response[\'messages\'][0][\'id\']')
        && str_contains($sendSource, 'Meta accepted no WhatsApp message ID')
        && !str_contains($sendSource, '$this->uuid4();'),
    'Admin alert sends must not report success or invent a message ID without Meta confirmation.'
);
whatsappAlertAssert(
    str_contains($sendSource, "'type' => 'template'")
        && str_contains($sendSource, "'name' => \$templateName")
        && str_contains($sendSource, "'code' => \$templateLanguage")
        && str_contains($sendSource, "'text' => \$text"),
    'Admin alerts must use the configured approved template and pass alert text as its body variable.'
);

// --- Capability and lifecycle gates -----------------------------------------

whatsappAlertAssert(
    str_contains($featureAccessSource, "'sendAdminAlertWhatsApp' => 'whatsapp'"),
    'sendAdminAlertWhatsApp must be gated by the whatsapp capability.'
);
whatsappAlertAssert(
    str_contains($lifecycleSource, "'sendAdminAlertWhatsApp',"),
    'sendAdminAlertWhatsApp must be blocked while the subscription is expired, like other WhatsApp sends.'
);

// --- Scheduler wiring -------------------------------------------------------

whatsappAlertAssert(
    str_contains($indexSource, 'new \\App\\AdminAlertScheduler($database, $auth, $config)')
        && str_contains($indexSource, '$adminAlertScheduler->triggerIfNeeded()'),
    'The admin alert scheduler must run on request shutdown.'
);
foreach (['sms-balance:', 'service-subscription-expired:', 'service-subscription-warning:'] as $alertKey) {
    whatsappAlertAssert(
        str_contains($schedulerSource, $alertKey),
        "The scheduler must dedupe the {$alertKey} alert."
    );
}
whatsappAlertAssert(
    str_contains($schedulerSource, 'fetchSmsBalance()')
        && str_contains($schedulerSource, 'sms_balance_alert_threshold'),
    'The scheduler must compare the live SMS balance against the configured threshold.'
);
whatsappAlertAssert(
    str_contains($schedulerSource, 'getState()')
        && str_contains($schedulerSource, 'subscription_expiry_alert_days'),
    'The scheduler must read the subscription state and configured notify days.'
);
whatsappAlertAssert(
    str_contains($schedulerSource, 'INSERT IGNORE INTO admin_alert_log')
        && str_contains($schedulerSource, 'releaseAlertKey'),
    'Alert sends must be recorded once per day and retried after a failure.'
);
whatsappAlertAssert(
    str_contains($schedulerSource, 'forUserId'),
    'Scheduled alerts must run with a durable Admin/Developer background context.'
);

// --- Frontend ---------------------------------------------------------------

foreach (['whatsappAlertsEnabled', 'alertPhoneNumber', 'alertTemplateName', 'alertTemplateLanguage', 'smsBalanceAlertThreshold', 'subscriptionExpiryAlertDays'] as $field) {
    whatsappAlertAssert(str_contains($typesSource, "{$field}?:"), "types.ts must declare {$field}.");
    whatsappAlertAssert(
        str_contains($queriesSource, $field),
        "supabaseQueries.ts must carry {$field} through the defaults payload."
    );
}
whatsappAlertAssert(
    str_contains($queriesSource, "call<any>('sendAdminAlertWhatsApp'"),
    'supabaseQueries.ts must expose the sendAdminAlertWhatsApp action.'
);
whatsappAlertAssert(
    str_contains($mutationsSource, 'useSendAdminAlertWhatsApp'),
    'useMutations.ts must expose the test alert mutation.'
);
whatsappAlertAssert(
    str_contains($settingsSource, 'WhatsApp Alerts')
        && str_contains($settingsSource, 'Send Test Message')
        && str_contains($settingsSource, "setSystemDefaultField('alertPhoneNumber'")
        && str_contains($settingsSource, "setSystemDefaultField('alertTemplateName'")
        && str_contains($settingsSource, "setSystemDefaultField('alertTemplateLanguage'")
        && str_contains($settingsSource, "setSystemDefaultField('smsBalanceAlertThreshold'")
        && str_contains($settingsSource, "setSystemDefaultField('subscriptionExpiryAlertDays'")
        && str_contains($settingsSource, "setSystemDefaultField('whatsappAlertsEnabled'"),
    'The Defaults tab must render the WhatsApp Alerts section with all four settings and a test button.'
);
whatsappAlertAssert(
    str_contains($settingsSource, 'useWhatsAppTemplates(activeTab === \'defaults\'')
        && str_contains($settingsSource, 'template.language')
        && str_contains($settingsSource, 'not listed for the connected WhatsApp Business account'),
    'Alert template selection must use the exact approved template and language exposed by the connected WABA.'
);
whatsappAlertAssert(
    str_contains($settingsSource, 'sendTestAlertMessage')
        && str_contains($settingsSource, 'useSendAdminAlertWhatsApp'),
    'The Defaults tab must send a test message through the configured WhatsApp connection.'
);
whatsappAlertAssert(
    str_contains($settingsSource, 'accepted the test message for delivery')
        && str_contains($settingsSource, 'Delivery is not confirmed yet'),
    'The test-message success notice must distinguish API acceptance from confirmed delivery.'
);

// --- Schema and migration ---------------------------------------------------

foreach (['whatsapp_alerts_enabled', 'alert_phone_number', 'sms_balance_alert_threshold', 'subscription_expiry_alert_days'] as $column) {
    whatsappAlertAssert(
        str_contains($migrationSource, "sp_add_col('system_defaults', '{$column}'"),
        "The migration must add the {$column} column."
    );
    whatsappAlertAssert(
        str_contains($schemaSource, "sp_add_col('system_defaults', '{$column}'"),
        'schema-only.sql must be updated with the migration (CLAUDE.md).'
    );
}
foreach (['alert_template_name', 'alert_template_language'] as $column) {
    whatsappAlertAssert(
        str_contains($templateMigrationSource, "sp_add_col('system_defaults', '{$column}'")
            && str_contains($schemaSource, "sp_add_col('system_defaults', '{$column}'"),
        "The approved template setting {$column} must be included in the migration and schema-only.sql."
    );
}
whatsappAlertAssert(
    str_contains($migrationSource, 'admin_alert_log')
        && str_contains($schemaSource, 'CREATE TABLE IF NOT EXISTS admin_alert_log'),
    'The alert ledger table must exist in the migration and schema-only.sql.'
);

echo "whatsapp-alert-settings test passed\n";
