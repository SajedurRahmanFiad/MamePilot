-- OperationsApi::isSofaCoverBusinessMode() reads business_mode on every order
-- update. The column only existed on the central server, so on an app database
-- that never received it every updateOrder() call failed with
-- SQLSTATE[42S22] Unknown column 'business_mode', which silently blocked
-- courier webhooks and status polling from changing any order status.
-- Existing rows keep the general-retail behaviour.
CALL sp_add_col('app_capability_settings', 'business_mode', 'VARCHAR(32) NOT NULL DEFAULT ''general_retail''');
