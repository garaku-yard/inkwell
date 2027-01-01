-- Progress of an unpaid organization towards deletion (ADR 0034). All three are
-- NULL while the org is paid for.
ALTER TABLE organizations
    ADD COLUMN unpaid_since     TIMESTAMPTZ,
    ADD COLUMN first_warning_at TIMESTAMPTZ,
    ADD COLUMN final_warning_at TIMESTAMPTZ;

CREATE TABLE workspace_outbox (
    id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    event_type       TEXT        NOT NULL,
    payload          JSONB       NOT NULL,
    published_at     TIMESTAMPTZ,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    claimed_at       TIMESTAMPTZ,
    claimed_by       TEXT,
    attempts         INTEGER     NOT NULL DEFAULT 0,
    last_error       TEXT,
    dead_lettered_at TIMESTAMPTZ,
    correlation_id   TEXT
);
CREATE INDEX idx_workspace_outbox_pending ON workspace_outbox (created_at)
    WHERE published_at IS NULL AND dead_lettered_at IS NULL;
