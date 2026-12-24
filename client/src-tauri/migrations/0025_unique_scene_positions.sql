-- Repair projects where two live scenes share an order_index. Turning a line
-- into a scene heading, or adding a scene after deleting one, could take a
-- position another scene already held, so the order depended on how SQLite
-- broke the tie.
--
-- Each affected project is renumbered from its lowest order_index, ties broken
-- by created_at then id (the order scenes are now read in). Every renumbered
-- row is queued for sync on projects that have it enabled.

CREATE TEMP TABLE scene_position_repair AS
WITH tied AS (
  SELECT DISTINCT project_id
  FROM scenes
  WHERE deleted_at IS NULL
  GROUP BY project_id, order_index
  HAVING COUNT(*) > 1
),
ranked AS (
  SELECT
    s.id,
    s.project_id,
    MIN(s.order_index) OVER (PARTITION BY s.project_id)
      + ROW_NUMBER() OVER (PARTITION BY s.project_id ORDER BY s.order_index, s.created_at, s.id)
      - 1 AS new_order
  FROM scenes s
  JOIN tied t ON t.project_id = s.project_id
  WHERE s.deleted_at IS NULL
)
SELECT id, project_id, new_order FROM ranked;

UPDATE scenes
SET
  order_index = (SELECT new_order FROM scene_position_repair r WHERE r.id = scenes.id),
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id IN (
  SELECT r.id FROM scene_position_repair r
  JOIN scenes s ON s.id = r.id
  WHERE s.order_index <> r.new_order
);

INSERT INTO sync_outbox (project_id, entity_type, row_id, op, created_at)
SELECT r.project_id, 'scene', r.id, 'upsert', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM scene_position_repair r
WHERE EXISTS (SELECT 1 FROM sync_state s WHERE s.project_id = r.project_id AND s.enabled = 1);

DROP TABLE scene_position_repair;
