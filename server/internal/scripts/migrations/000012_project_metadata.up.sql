ALTER TABLE projects ADD COLUMN metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb;
