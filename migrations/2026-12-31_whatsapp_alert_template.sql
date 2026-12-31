-- Configure the approved utility template used for outbound WhatsApp alerts.
CALL sp_add_col('system_defaults', 'alert_template_name', 'VARCHAR(512) NULL');
CALL sp_add_col('system_defaults', 'alert_template_language', 'VARCHAR(16) NOT NULL DEFAULT ''en_US''');
