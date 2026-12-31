<?php

declare(strict_types=1);

require_once dirname(__DIR__) . '/backend/bootstrap.php';

use App\AutoCallApi;
use App\SmsApi;

function smsLogicAssert(bool $condition, string $message): void
{
    if (!$condition) throw new RuntimeException($message);
}

$smsReflection = new ReflectionClass(SmsApi::class);
smsLogicAssert($smsReflection->hasMethod('httpJson'), 'SMS API calls must have a defined HTTP transport.');
$sms = $smsReflection->newInstanceWithoutConstructor();
$normalizeRules = $smsReflection->getMethod('normalizeSmsRuleList');
$normalizeRules->setAccessible(true);
$rules = $normalizeRules->invoke($sms, [
    [
        'id' => 'call-rule',
        'sendTiming' => 'after_call',
        'callStatuses' => ['1', 'not_answered', 'unknown'],
        'templates' => ['1' => 'Confirmed', 'not_answered' => 'Missed call'],
    ],
    [
        'id' => 'courier-rule',
        'sendTiming' => 'after_courier_assigned',
        'templates' => ['default' => 'Courier assigned'],
    ],
], [1, 'not_answered']);

smsLogicAssert(count($rules) === 2, 'Multiple independent rules must be retained.');
smsLogicAssert($rules[0]['callStatuses'] === ['1', 'not_answered'], 'Outcomes outside the current dictionary must be discarded.');
smsLogicAssert(!array_key_exists('unknown', $rules[0]['templates']), 'Templates for removed dictionary outcomes must be discarded.');
smsLogicAssert($rules[1]['templates']['default'] === 'Courier assigned', 'Courier rules must retain their own template.');

$trackingUrl = $smsReflection->getMethod('trackingUrlFromOrder');
$trackingUrl->setAccessible(true);
$trackingCases = [
    [
        ['history' => json_encode(['courier' => 'Sent via Steadfast']), 'steadfast_tracking_link' => 'https://track.example/steadfast/123'],
        'https://track.example/steadfast/123',
        'Steadfast must use its saved tracking URL.',
    ],
    [
        ['history' => json_encode(['courier' => 'Sent via CarryBee']), 'carrybee_consignment_id' => 'CB 123'],
        'https://merchant.carrybee.com/order-track/CB%20123',
        'CarryBee must build its tracking URL from the saved consignment ID.',
    ],
    [
        ['history' => json_encode(['courier' => 'Sent via Paperfly']), 'order_number' => 'ORD 123', 'paperfly_tracking_number' => 'PF-123'],
        'https://go.paperfly.com.bd/track/order/ORD%20123',
        'Paperfly must build its tracking URL from the saved order reference.',
    ],
    [
        ['history' => json_encode(['courier' => 'Sent via Pathao']), 'pathao_consignment_id' => 'PT 123'],
        'https://merchant.pathao.com/public-tracking?consignment_id=PT%20123',
        'Pathao must build its tracking URL from the saved consignment ID.',
    ],
    [
        ['history' => '{}'],
        '',
        'Orders without a saved courier tracking reference must return an empty tracking URL.',
    ],
];
foreach ($trackingCases as [$order, $expectedUrl, $message]) {
    smsLogicAssert($trackingUrl->invoke($sms, $order) === $expectedUrl, $message);
}

$normalizeStoredRules = $smsReflection->getMethod('normalizeStoredSmsRules');
$normalizeStoredRules->setAccessible(true);
$legacy = $normalizeStoredRules->invoke($sms, [
    'send_timing' => 'after_call',
    'call_statuses' => json_encode(['confirmed', 'cancelled', 'unreachable']),
    'templates' => json_encode(['confirmed' => 'Yes', 'cancelled' => 'No', 'unreachable' => 'Missed']),
], [1, 2, 'not_answered']);

smsLogicAssert($legacy[0]['callStatuses'] === ['1', '2', 'not_answered'], 'Legacy outcome selections must migrate to corresponding dictionary keys.');
smsLogicAssert($legacy[0]['templates']['not_answered'] === 'Missed', 'Legacy outcome templates must be retained during conversion.');

$autoCallReflection = new ReflectionClass(AutoCallApi::class);
$autoCall = $autoCallReflection->newInstanceWithoutConstructor();
$normalizeDictionary = $autoCallReflection->getMethod('normalizeResponseDictionary');
$normalizeDictionary->setAccessible(true);
$dictionary = $normalizeDictionary->invoke($autoCall, [
    '1' => 'Confirmed',
    'not_answered' => 'Did not pick up',
    'invalid_outcome' => 'Ignore this',
]);

smsLogicAssert($dictionary === ['1' => 'Confirmed', 'not_answered' => 'Did not pick up'], 'Auto Calling must return only configured keypad or call-result outcomes.');

$operationsSource = (string) file_get_contents(dirname(__DIR__) . '/backend/src/OperationsApi.php');
$settingsSource = (string) file_get_contents(dirname(__DIR__) . '/pages/Settings.tsx');
smsLogicAssert(
    str_contains($operationsSource, "'after_courier_assigned'")
        && str_contains($operationsSource, "['carrybee_consignment_id', 'steadfast_consignment_id', 'paperfly_tracking_number', 'pathao_consignment_id']"),
    'Courier-timed SMS must run both on the status transition and when a provider booking reference is first saved.'
);
smsLogicAssert(
    str_contains($settingsSource, "rule.sendTiming === 'after_courier_assigned' ? ['Tracking URL'] : []")
        && str_contains((string) file_get_contents(dirname(__DIR__) . '/backend/src/SmsApi.php'), "\$sendTiming === 'after_courier_assigned'")
        && str_contains((string) file_get_contents(dirname(__DIR__) . '/backend/src/SmsApi.php'), "'Tracking URL' => \$includeTrackingUrl ? \$this->trackingUrlFromOrder(\$order) : ''"),
    'Tracking URL must be exposed in courier-assignment SMS editors and substituted only for those sends.'
);

echo "SMS logic rule and dictionary contracts passed.\n";