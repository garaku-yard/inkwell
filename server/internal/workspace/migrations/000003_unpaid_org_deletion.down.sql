DROP TABLE IF EXISTS workspace_outbox;
ALTER TABLE organizations
    DROP COLUMN IF EXISTS final_warning_at,
    DROP COLUMN IF EXISTS first_warning_at,
    DROP COLUMN IF EXISTS unpaid_since;
