-- Repair scenes where two live elements share a line_number. Elements are read
-- in line_number order, so tied rows could swap places on reload. Screenplay
-- inserts used the array index as the position without moving the rows after
-- it, which is how the ties were made.
--
-- Each affected scene is renumbered from its lowest line_number, ties broken
-- by created_at then id (the order the editor now reads them in), so the
-- order the writer last saw is the one kept. Every renumbered row is queued
-- for sync on projects that have it enabled.

CREATE TEMP TABLE element_position_repair AS
WITH tied AS (
  SELECT DISTINCT scene_id
  FROM script_elements
  WHERE deleted_at IS NULL
  GROUP BY scene_id, line_number
  HAVING COUNT(*) > 1
),
ranked AS (
  SELECT
    e.id,
    e.project_id,
    MIN(e.line_number) OVER (PARTITION BY e.scene_id)
      + ROW_NUMBER() OVER (PARTITION BY e.scene_id ORDER BY e.line_number, e.created_at, e.id)
      - 1 AS new_line
  FROM script_elements e
  JOIN tied t ON t.scene_id = e.scene_id
  WHERE e.deleted_at IS NULL
)
SELECT id, project_id, new_line FROM ranked;

UPDATE script_elements
SET
  line_number = (SELECT new_line FROM element_position_repair r WHERE r.id = script_elements.id),
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id IN (
  SELECT r.id FROM element_position_repair r
  JOIN script_elements e ON e.id = r.id
  WHERE e.line_number <> r.new_line
);

INSERT INTO sync_outbox (project_id, entity_type, row_id, op, created_at)
SELECT r.project_id, 'element', r.id, 'upsert', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM element_position_repair r
WHERE EXISTS (SELECT 1 FROM sync_state s WHERE s.project_id = r.project_id AND s.enabled = 1);

DROP TABLE element_position_repair;
