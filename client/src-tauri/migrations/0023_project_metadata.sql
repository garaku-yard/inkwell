-- Project-level document metadata (a JSON object), such as a screenplay's
-- title page. It travels with the project row during cloud sync and in .iw.
ALTER TABLE projects ADD COLUMN metadata_json TEXT NOT NULL DEFAULT '{}';
