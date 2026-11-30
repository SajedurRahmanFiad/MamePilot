-- Normalize the previous initial order statuses. Draft and On Hold are now
-- distinct persisted labels for the same initial workflow position.
UPDATE orders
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
   );

-- Keep the prior initial-status trigger aligned with the renamed status so
-- existing voice-survey settings continue to run for newly created orders.
UPDATE voice_survey_settings
SET trigger_statuses = JSON_ARRAY('Draft')
WHERE JSON_VALID(trigger_statuses) = 1
  AND JSON_CONTAINS(trigger_statuses, JSON_QUOTE('On Hold'));
