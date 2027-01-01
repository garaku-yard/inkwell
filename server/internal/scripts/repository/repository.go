package repository

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"

	"github.com/google/uuid"
	"github.com/lib/pq"

	"inkwell/server/internal/scripts/domain"
)

// ProjectRepository defines the interface for project data access
type ProjectRepository interface {
	// Project operations
	CreateProject(ctx context.Context, project *domain.Project) error
	// CreateProjectTx inserts a project inside the given transaction, used by the
	// service layer to commit the write alongside an outbox event atomically.
	CreateProjectTx(ctx context.Context, tx *sql.Tx, project *domain.Project) error
	GetProjectByID(ctx context.Context, projectID uuid.UUID) (*domain.Project, error)
	GetProjectsByOwner(ctx context.Context, ownerID uuid.UUID, offset, limit int) ([]*domain.Project, int64, error)
	// GetProjectsByOrg lists the projects owned by an organization.
	GetProjectsByOrg(ctx context.Context, orgID uuid.UUID) ([]*domain.Project, error)
	// HardDeleteOrgProjectsTx removes an org's projects and everything in them,
	// returning the id and owner of each.
	HardDeleteOrgProjectsTx(ctx context.Context, tx *sql.Tx, orgID uuid.UUID) ([]*domain.Project, error)
	// HardDeletePersonalProjectsTx does the same for a user's projects that don't
	// belong to an org.
	HardDeletePersonalProjectsTx(ctx context.Context, tx *sql.Tx, ownerID uuid.UUID) ([]*domain.Project, error)
	UpdateProject(ctx context.Context, project *domain.Project) error
	SoftDeleteProject(ctx context.Context, projectID uuid.UUID) error
	// SoftDeleteProjectTx is the transaction-scoped variant of SoftDeleteProject,
	// paired with an outbox enqueue by the service layer.
	SoftDeleteProjectTx(ctx context.Context, tx *sql.Tx, projectID uuid.UUID) error

	// Authorization helpers
	IsProjectOwner(ctx context.Context, projectID, userID uuid.UUID) (bool, error)
	ProjectExists(ctx context.Context, projectID uuid.UUID) (bool, error)
}

// ScriptElementRepository defines the interface for script element data access
type ScriptElementRepository interface {
	CreateScriptElement(ctx context.Context, element *domain.ProjectElement) error
	GetScriptElement(ctx context.Context, elementID uuid.UUID) (*domain.ProjectElement, error)
	GetSceneElements(ctx context.Context, sceneID uuid.UUID) ([]*domain.ProjectElement, error)
	UpdateScriptElement(ctx context.Context, element *domain.ProjectElement) error
	DeleteScriptElement(ctx context.Context, elementID uuid.UUID) error
}

// SceneRepository defines the interface for scene data access
type SceneRepository interface {
	CreateScene(ctx context.Context, scene *domain.Scene) error
	GetScene(ctx context.Context, sceneID uuid.UUID) (*domain.Scene, error)
	GetProjectScenes(ctx context.Context, projectID uuid.UUID) ([]*domain.Scene, error)
	UpdateScene(ctx context.Context, scene *domain.Scene) error
	DeleteScene(ctx context.Context, sceneID uuid.UUID) error
}

// CharacterRepository defines the interface for character data access
type CharacterRepository interface {
	CreateCharacter(ctx context.Context, character *domain.Character) error
	GetCharacter(ctx context.Context, characterID uuid.UUID) (*domain.Character, error)
	GetProjectCharacters(ctx context.Context, projectID uuid.UUID) ([]*domain.Character, error)
	UpdateCharacter(ctx context.Context, character *domain.Character) error
	DeleteCharacter(ctx context.Context, characterID uuid.UUID) error
}

// LocationRepository defines the interface for location data access
type LocationRepository interface {
	CreateLocation(ctx context.Context, location *domain.Location) error
	GetLocation(ctx context.Context, locationID uuid.UUID) (*domain.Location, error)
	GetProjectLocations(ctx context.Context, projectID uuid.UUID) ([]*domain.Location, error)
	UpdateLocation(ctx context.Context, location *domain.Location) error
	DeleteLocation(ctx context.Context, locationID uuid.UUID) error
}

// OutlineRepository defines the interface for outline unit data access
type OutlineRepository interface {
	CreateOutlineUnit(ctx context.Context, unit *domain.OutlineUnit) error
	GetOutlineUnit(ctx context.Context, unitID uuid.UUID) (*domain.OutlineUnit, error)
	GetProjectOutline(ctx context.Context, projectID uuid.UUID, typeFilter string) ([]*domain.OutlineUnit, error)
	UpdateOutlineUnit(ctx context.Context, unit *domain.OutlineUnit) error
	DeleteOutlineUnit(ctx context.Context, unitID uuid.UUID) error
}

// BeatRepository defines the interface for beat data access
type BeatRepository interface {
	CreateBeat(ctx context.Context, beat *domain.Beat) error
	GetBeat(ctx context.Context, beatID uuid.UUID) (*domain.Beat, error)
	GetProjectBeats(ctx context.Context, projectID uuid.UUID) ([]*domain.Beat, error)
	UpdateBeat(ctx context.Context, beat *domain.Beat) error
	DeleteBeat(ctx context.Context, beatID uuid.UUID) error
}

// ConnectionRepository defines the interface for beat connection data access
type ConnectionRepository interface {
	CreateConnection(ctx context.Context, conn *domain.Connection) error
	GetConnection(ctx context.Context, connID uuid.UUID) (*domain.Connection, error)
	GetProjectConnections(ctx context.Context, projectID uuid.UUID) ([]*domain.Connection, error)
	DeleteConnection(ctx context.Context, connID uuid.UUID) error
}

// LaneRepository defines the interface for lane data access
type LaneRepository interface {
	CreateLane(ctx context.Context, lane *domain.Lane) error
	GetLane(ctx context.Context, laneID uuid.UUID) (*domain.Lane, error)
	GetProjectLanes(ctx context.Context, projectID uuid.UUID) ([]*domain.Lane, error)
	UpdateLane(ctx context.Context, lane *domain.Lane) error
	UpdateLaneOrder(ctx context.Context, projectID uuid.UUID, laneIDs []uuid.UUID) error
	DeleteLane(ctx context.Context, laneID uuid.UUID) error
}

// DrawingRepository defines the interface for beat-board drawing data access.
// One row per shape — see decisions/0022-drawing-per-shape-rows.md.
type DrawingRepository interface {
	CreateDrawing(ctx context.Context, d *domain.Drawing) error
	GetDrawing(ctx context.Context, drawingID uuid.UUID) (*domain.Drawing, error)
	GetProjectDrawings(ctx context.Context, projectID uuid.UUID) ([]*domain.Drawing, error)
	UpdateDrawing(ctx context.Context, d *domain.Drawing) error
	DeleteDrawing(ctx context.Context, drawingID uuid.UUID) error
}

// OutlineItemRepository defines the interface for outline item data access
type OutlineItemRepository interface {
	CreateOutlineItem(ctx context.Context, item *domain.OutlineItem) error
	GetOutlineItem(ctx context.Context, itemID uuid.UUID) (*domain.OutlineItem, error)
	GetProjectOutlineItems(ctx context.Context, projectID uuid.UUID) ([]*domain.OutlineItem, error)
	UpdateOutlineItem(ctx context.Context, item *domain.OutlineItem) error
	DeleteOutlineItem(ctx context.Context, itemID uuid.UUID) error
}

// Repository aggregates all repository interfaces
type Repository struct {
	Project        ProjectRepository
	ProjectElement ScriptElementRepository
	Scene          SceneRepository
	Character      CharacterRepository
	Location       LocationRepository
	Outline        OutlineRepository
	Beat           BeatRepository
	Connection     ConnectionRepository
	Lane           LaneRepository
	OutlineItem    OutlineItemRepository
	Drawing        DrawingRepository
}

// NewRepository creates a new repository instance
func NewRepository(db *sql.DB) *Repository {
	return &Repository{
		Project:        NewProjectRepository(db),
		ProjectElement: NewScriptElementRepository(db),
		Scene:          NewSceneRepository(db),
		Character:      NewCharacterRepository(db),
		Location:       NewLocationRepository(db),
		Outline:        NewOutlineRepository(db),
		Beat:           NewBeatRepository(db),
		Connection:     NewConnectionRepository(db),
		Lane:           NewLaneRepository(db),
		OutlineItem:    NewOutlineItemRepository(db),
		Drawing:        NewDrawingRepository(db),
	}
}

// projectRepository implements ProjectRepository
type projectRepository struct {
	db *sql.DB
}

// NewProjectRepository creates a new ProjectRepository instance
func NewProjectRepository(db *sql.DB) ProjectRepository {
	return &projectRepository{db: db}
}

// CreateProject creates a new project in the database
// projectInsert is the shared SQL used by CreateProject and CreateProjectTx.
const projectInsert = `
	INSERT INTO projects (project_id, title, description, owner_id, category, status, created_at, updated_at, org_id, ttrpg_stat_schemas_json, metadata_json)
	VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, COALESCE(NULLIF($10, ''), '[]')::jsonb, COALESCE(NULLIF($11, ''), '{}')::jsonb)
`

// nullableUUID renders a *uuid.UUID as a value suitable for a nullable SQL
// parameter: the UUID when set, otherwise nil (→ SQL NULL).
func nullableUUID(id *uuid.UUID) interface{} {
	if id == nil {
		return nil
	}
	return *id
}

// CreateProjectTx inserts a project inside the given transaction. The service
// layer calls this alongside outbox.EnqueueTx to keep the project row and its
// project.created event atomic.
func (r *projectRepository) CreateProjectTx(ctx context.Context, tx *sql.Tx, project *domain.Project) error {
	_, err := tx.ExecContext(ctx, projectInsert,
		project.ID,
		project.Title,
		project.Description,
		project.OwnerID,
		project.Category,
		project.Status,
		project.CreatedAt,
		project.UpdatedAt,
		nullableUUID(project.OrgID),
		project.TtrpgStatSchemasJSON,
		project.MetadataJSON,
	)
	if err != nil {
		if pqErr, ok := err.(*pq.Error); ok && pqErr.Code == "23505" {
			return domain.ErrProjectExists
		}
		return fmt.Errorf("failed to create project: %w", err)
	}
	return nil
}

func (r *projectRepository) CreateProject(ctx context.Context, project *domain.Project) error {
	_, err := r.db.ExecContext(ctx, projectInsert,
		project.ID,
		project.Title,
		project.Description,
		project.OwnerID,
		project.Category,
		project.Status,
		project.CreatedAt,
		project.UpdatedAt,
		nullableUUID(project.OrgID),
		project.TtrpgStatSchemasJSON,
		project.MetadataJSON,
	)

	if err != nil {
		if pqErr, ok := err.(*pq.Error); ok && pqErr.Code == "23505" {
			return domain.ErrProjectExists
		}
		return fmt.Errorf("failed to create project: %w", err)
	}

	return nil
}

// GetProjectByID retrieves a project by ID
func (r *projectRepository) GetProjectByID(ctx context.Context, projectID uuid.UUID) (*domain.Project, error) {
	query := `
		SELECT project_id, title, description, owner_id, category, status, is_starred, created_at, updated_at, deleted_at, org_id, ttrpg_stat_schemas_json, metadata_json
		FROM projects
		WHERE project_id = $1 AND deleted_at IS NULL
	`

	var project domain.Project
	err := r.db.QueryRowContext(ctx, query, projectID).Scan(
		&project.ID,
		&project.Title,
		&project.Description,
		&project.OwnerID,
		&project.Category,
		&project.Status,
		&project.IsStarred,
		&project.CreatedAt,
		&project.UpdatedAt,
		&project.DeletedAt,
		&project.OrgID,
		&project.TtrpgStatSchemasJSON,
		&project.MetadataJSON,
	)

	if err != nil {
		if err == sql.ErrNoRows {
			return nil, domain.ErrProjectNotFound
		}
		return nil, fmt.Errorf("failed to get project: %w", err)
	}

	return &project, nil
}

// GetProjectsByOwner retrieves projects by owner with pagination
func (r *projectRepository) GetProjectsByOwner(ctx context.Context, ownerID uuid.UUID, offset, limit int) ([]*domain.Project, int64, error) {
	// Personal projects only: org-owned projects (org_id IS NOT NULL) are listed
	// through GetProjectsByOrg, not a user's personal project list.
	countQuery := `SELECT COUNT(*) FROM projects WHERE owner_id = $1 AND org_id IS NULL AND deleted_at IS NULL`
	var total int64
	err := r.db.QueryRowContext(ctx, countQuery, ownerID).Scan(&total)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to count projects: %w", err)
	}

	// Get projects
	query := `
		SELECT project_id, title, description, owner_id, category, status, is_starred, created_at, updated_at, deleted_at, ttrpg_stat_schemas_json, metadata_json
		FROM projects
		WHERE owner_id = $1 AND org_id IS NULL AND deleted_at IS NULL
		ORDER BY created_at DESC
		OFFSET $2 LIMIT $3
	`

	rows, err := r.db.QueryContext(ctx, query, ownerID, offset, limit)
	if err != nil {
		return nil, 0, fmt.Errorf("failed to get projects: %w", err)
	}
	defer rows.Close()

	var projects []*domain.Project
	for rows.Next() {
		var project domain.Project
		err := rows.Scan(
			&project.ID,
			&project.Title,
			&project.Description,
			&project.OwnerID,
			&project.Category,
			&project.Status,
			&project.IsStarred,
			&project.CreatedAt,
			&project.UpdatedAt,
			&project.DeletedAt,
			&project.TtrpgStatSchemasJSON,
			&project.MetadataJSON,
		)
		if err != nil {
			return nil, 0, fmt.Errorf("failed to scan project: %w", err)
		}
		projects = append(projects, &project)
	}

	return projects, total, rows.Err()
}

// HardDeleteOrgProjectsTx deletes the rows outright instead of setting
// deleted_at. A soft delete would sync to members' desktops and remove the
// copies on their own computers.
func (r *projectRepository) HardDeleteOrgProjectsTx(ctx context.Context, tx *sql.Tx, orgID uuid.UUID) ([]*domain.Project, error) {
	return hardDeleteProjects(ctx, tx, `org_id = $1`, orgID)
}

func (r *projectRepository) HardDeletePersonalProjectsTx(ctx context.Context, tx *sql.Tx, ownerID uuid.UUID) ([]*domain.Project, error) {
	return hardDeleteProjects(ctx, tx, `owner_id = $1 AND org_id IS NULL`, ownerID)
}

func hardDeleteProjects(ctx context.Context, tx *sql.Tx, where string, id uuid.UUID) ([]*domain.Project, error) {
	rows, err := tx.QueryContext(ctx, `DELETE FROM projects WHERE `+where+` RETURNING project_id, owner_id`, id)
	if err != nil {
		return nil, fmt.Errorf("failed to delete projects: %w", err)
	}
	defer rows.Close()
	var out []*domain.Project
	for rows.Next() {
		p := &domain.Project{}
		if err := rows.Scan(&p.ID, &p.OwnerID); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// GetProjectsByOrg lists the live projects owned by an organization.
func (r *projectRepository) GetProjectsByOrg(ctx context.Context, orgID uuid.UUID) ([]*domain.Project, error) {
	query := `
		SELECT project_id, title, description, owner_id, category, status, is_starred, created_at, updated_at, deleted_at, org_id, ttrpg_stat_schemas_json, metadata_json
		FROM projects
		WHERE org_id = $1 AND deleted_at IS NULL
		ORDER BY created_at DESC
	`
	rows, err := r.db.QueryContext(ctx, query, orgID)
	if err != nil {
		return nil, fmt.Errorf("failed to get org projects: %w", err)
	}
	defer rows.Close()

	var projects []*domain.Project
	for rows.Next() {
		var project domain.Project
		if err := rows.Scan(
			&project.ID,
			&project.Title,
			&project.Description,
			&project.OwnerID,
			&project.Category,
			&project.Status,
			&project.IsStarred,
			&project.CreatedAt,
			&project.UpdatedAt,
			&project.DeletedAt,
			&project.OrgID,
			&project.TtrpgStatSchemasJSON,
			&project.MetadataJSON,
		); err != nil {
			return nil, fmt.Errorf("failed to scan org project: %w", err)
		}
		projects = append(projects, &project)
	}

	return projects, rows.Err()
}

// UpdateProject updates an existing project
func (r *projectRepository) UpdateProject(ctx context.Context, project *domain.Project) error {
	query := `
		UPDATE projects 
		SET title = $2, description = $3, status = $4, is_starred = $5, updated_at = $6,
		    ttrpg_stat_schemas_json = COALESCE(NULLIF($7, ''), '[]')::jsonb,
		    metadata_json = COALESCE(NULLIF($8, ''), '{}')::jsonb
		WHERE project_id = $1 AND deleted_at IS NULL
	`

	result, err := r.db.ExecContext(ctx, query,
		project.ID,
		project.Title,
		project.Description,
		project.Status,
		project.IsStarred,
		project.UpdatedAt,
		project.TtrpgStatSchemasJSON,
		project.MetadataJSON,
	)

	if err != nil {
		return fmt.Errorf("failed to update project: %w", err)
	}

	rowsAffected, err := result.RowsAffected()
	if err != nil {
		return fmt.Errorf("failed to get rows affected: %w", err)
	}

	if rowsAffected == 0 {
		return domain.ErrProjectNotFound
	}

	return nil
}

// SoftDeleteProject marks a project as deleted
// softDeleteProjectSQL is the shared UPDATE used by both SoftDelete variants.
const softDeleteProjectSQL = `
	UPDATE projects
	SET deleted_at = NOW(), updated_at = NOW()
	WHERE project_id = $1 AND deleted_at IS NULL
`

// SoftDeleteProjectTx runs the same soft-delete as SoftDeleteProject inside the
// caller's transaction, used so the deletion and its project.deleted outbox event
// commit together.
func (r *projectRepository) SoftDeleteProjectTx(ctx context.Context, tx *sql.Tx, projectID uuid.UUID) error {
	result, err := tx.ExecContext(ctx, softDeleteProjectSQL, projectID)
	if err != nil {
		return fmt.Errorf("failed to delete project: %w", err)
	}
	rowsAffected, err := result.RowsAffected()
	if err != nil {
		return fmt.Errorf("failed to get rows affected: %w", err)
	}
	if rowsAffected == 0 {
		return domain.ErrProjectNotFound
	}
	return nil
}

func (r *projectRepository) SoftDeleteProject(ctx context.Context, projectID uuid.UUID) error {
	result, err := r.db.ExecContext(ctx, softDeleteProjectSQL, projectID)
	if err != nil {
		return fmt.Errorf("failed to delete project: %w", err)
	}

	rowsAffected, err := result.RowsAffected()
	if err != nil {
		return fmt.Errorf("failed to get rows affected: %w", err)
	}

	if rowsAffected == 0 {
		return domain.ErrProjectNotFound
	}

	return nil
}

// IsProjectOwner checks if user is the owner of the project
func (r *projectRepository) IsProjectOwner(ctx context.Context, projectID, userID uuid.UUID) (bool, error) {
	query := `SELECT EXISTS(SELECT 1 FROM projects WHERE project_id = $1 AND owner_id = $2 AND deleted_at IS NULL)`

	var exists bool
	err := r.db.QueryRowContext(ctx, query, projectID, userID).Scan(&exists)
	if err != nil {
		return false, fmt.Errorf("failed to check project ownership: %w", err)
	}

	return exists, nil
}

// ProjectExists checks if project exists
func (r *projectRepository) ProjectExists(ctx context.Context, projectID uuid.UUID) (bool, error) {
	query := `SELECT EXISTS(SELECT 1 FROM projects WHERE project_id = $1 AND deleted_at IS NULL)`

	var exists bool
	err := r.db.QueryRowContext(ctx, query, projectID).Scan(&exists)
	if err != nil {
		return false, fmt.Errorf("failed to check project existence: %w", err)
	}

	return exists, nil
}

// Placeholder implementations for other repositories
// These will be implemented in separate files for better organization

type scriptElementRepository struct{ db *sql.DB }

func NewScriptElementRepository(db *sql.DB) ScriptElementRepository {
	return &scriptElementRepository{db}
}
func (r *scriptElementRepository) CreateScriptElement(ctx context.Context, element *domain.ProjectElement) error {
	query := `
		INSERT INTO script_elements (element_id, project_id, scene_id, element_type, content, line_number, formatting, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
	`

	var sceneID interface{}
	if element.SceneID != nil {
		sceneID = *element.SceneID
	}

	// Convert map to JSON string for storage
	formattingJSON := "{}"
	if len(element.Formatting) > 0 {
		if jsonBytes, err := json.Marshal(element.Formatting); err == nil {
			formattingJSON = string(jsonBytes)
		}
	}

	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	// Positions are unique within a scene. Inserting at one that is taken
	// moves it and every later row down one, so a tie can't reorder on read.
	if sceneID != nil {
		if _, err := tx.ExecContext(ctx, `
			UPDATE script_elements
			SET line_number = line_number + 1, updated_at = $3
			WHERE scene_id = $1 AND deleted_at IS NULL AND line_number >= $2
			  AND EXISTS (
			    SELECT 1 FROM script_elements
			    WHERE scene_id = $1 AND deleted_at IS NULL AND line_number = $2
			  )
		`, sceneID, element.LineNumber, element.UpdatedAt); err != nil {
			return err
		}
	}

	if _, err := tx.ExecContext(ctx, query,
		element.ID,
		element.ProjectID,
		sceneID,
		element.Type,
		element.Content,
		element.LineNumber,
		formattingJSON,
		element.CreatedAt,
		element.UpdatedAt,
	); err != nil {
		return err
	}

	return tx.Commit()
}
func (r *scriptElementRepository) GetScriptElement(ctx context.Context, elementID uuid.UUID) (*domain.ProjectElement, error) {
	query := `
		SELECT element_id, project_id, scene_id, element_type, content, line_number, formatting, created_at, updated_at
		FROM script_elements
		WHERE element_id = $1 AND deleted_at IS NULL
	`

	element := &domain.ProjectElement{}
	var sceneID *uuid.UUID
	var formattingJSON string

	err := r.db.QueryRowContext(ctx, query, elementID).Scan(
		&element.ID,
		&element.ProjectID,
		&sceneID,
		&element.Type,
		&element.Content,
		&element.LineNumber,
		&formattingJSON,
		&element.CreatedAt,
		&element.UpdatedAt,
	)

	if err != nil {
		if err == sql.ErrNoRows {
			return nil, domain.ErrProjectElementNotFound
		}
		return nil, fmt.Errorf("failed to get script element: %w", err)
	}

	element.SceneID = sceneID

	// Parse formatting JSON
	element.Formatting = make(map[string]string)
	if formattingJSON != "" && formattingJSON != "{}" {
		if err := json.Unmarshal([]byte(formattingJSON), &element.Formatting); err != nil {
			// If JSON parsing fails, just set empty map
			element.Formatting = make(map[string]string)
		}
	}

	return element, nil
}
func (r *scriptElementRepository) GetSceneElements(ctx context.Context, sceneID uuid.UUID) ([]*domain.ProjectElement, error) {
	query := `
		SELECT element_id, project_id, scene_id, element_type, content, line_number, formatting, created_at, updated_at
		FROM script_elements
		WHERE scene_id = $1 AND deleted_at IS NULL
		ORDER BY line_number, created_at, element_id
	`

	rows, err := r.db.QueryContext(ctx, query, sceneID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var elements []*domain.ProjectElement
	for rows.Next() {
		element := &domain.ProjectElement{}
		var sceneIDPtr *uuid.UUID
		var formattingJSON string

		err := rows.Scan(
			&element.ID,
			&element.ProjectID,
			&sceneIDPtr,
			&element.Type,
			&element.Content,
			&element.LineNumber,
			&formattingJSON,
			&element.CreatedAt,
			&element.UpdatedAt,
		)
		if err != nil {
			return nil, err
		}

		element.SceneID = sceneIDPtr

		// Parse formatting JSON
		if formattingJSON != "" && formattingJSON != "{}" {
			var formatting map[string]string
			if err := json.Unmarshal([]byte(formattingJSON), &formatting); err == nil {
				element.Formatting = formatting
			}
		}

		elements = append(elements, element)
	}

	return elements, rows.Err()
}
func (r *scriptElementRepository) UpdateScriptElement(ctx context.Context, element *domain.ProjectElement) error {
	query := `
		UPDATE script_elements
		SET content = $2, element_type = $3, formatting = $4, updated_at = $5
		WHERE element_id = $1
	`

	formattingJSON := "{}"
	if len(element.Formatting) > 0 {
		jsonBytes, err := json.Marshal(element.Formatting)
		if err != nil {
			return err
		}
		formattingJSON = string(jsonBytes)
	}

	_, err := r.db.ExecContext(ctx, query,
		element.ID,
		element.Content,
		element.Type,
		formattingJSON,
		element.UpdatedAt,
	)

	return err
}
func (r *scriptElementRepository) DeleteScriptElement(ctx context.Context, elementID uuid.UUID) error {
	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("failed to begin transaction: %w", err)
	}
	defer tx.Rollback()

	// Get scene_id and line_number before deletion. Scoped to live rows so a
	// repeat delete of an already-tombstoned element no-ops instead of
	// reordering its siblings twice.
	var sceneID uuid.UUID
	var lineNumber int32
	err = tx.QueryRowContext(ctx,
		"SELECT scene_id, line_number FROM script_elements WHERE element_id = $1 AND deleted_at IS NULL",
		elementID,
	).Scan(&sceneID, &lineNumber)
	if err != nil {
		return fmt.Errorf("failed to get element info: %w", err)
	}

	// Soft-delete the element (tombstone) so the deletion propagates on sync.
	_, err = tx.ExecContext(ctx,
		"UPDATE script_elements SET deleted_at = NOW(), updated_at = NOW() WHERE element_id = $1",
		elementID,
	)
	if err != nil {
		return fmt.Errorf("failed to delete element: %w", err)
	}

	// Reorder the remaining LIVE elements in the scene (the just-tombstoned row
	// is excluded by deleted_at IS NULL).
	// Step 1: Set all elements with higher line_number to negative values
	_, err = tx.ExecContext(ctx,
		"UPDATE script_elements SET line_number = -line_number WHERE scene_id = $1 AND line_number > $2 AND deleted_at IS NULL",
		sceneID, lineNumber,
	)
	if err != nil {
		return fmt.Errorf("failed to reorder elements (step 1): %w", err)
	}

	// Step 2: Convert negative values to correct positive values (shift down by 1)
	_, err = tx.ExecContext(ctx,
		"UPDATE script_elements SET line_number = -line_number - 1 WHERE scene_id = $1 AND line_number < 0 AND deleted_at IS NULL",
		sceneID,
	)
	if err != nil {
		return fmt.Errorf("failed to reorder elements (step 2): %w", err)
	}

	return tx.Commit()
}

type sceneRepository struct{ db *sql.DB }

func NewSceneRepository(db *sql.DB) SceneRepository { return &sceneRepository{db} }
func (r *sceneRepository) CreateScene(ctx context.Context, scene *domain.Scene) error {
	query := `
		INSERT INTO scenes (scene_id, project_id, outline_unit_id, scene_heading, content, order_index, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
	`

	var outlineUnitID interface{}
	if scene.OutlineUnitID != nil {
		outlineUnitID = *scene.OutlineUnitID
	}

	tx, err := r.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	// Positions are unique within a project. Inserting at one that is taken
	// moves it and every later scene down one, so a tie can't reorder on read.
	if _, err := tx.ExecContext(ctx, `
		UPDATE scenes
		SET order_index = order_index + 1, updated_at = $3
		WHERE project_id = $1 AND deleted_at IS NULL AND order_index >= $2
		  AND EXISTS (
		    SELECT 1 FROM scenes
		    WHERE project_id = $1 AND deleted_at IS NULL AND order_index = $2
		  )
	`, scene.ProjectID, scene.OrderIndex, scene.UpdatedAt); err != nil {
		return err
	}

	if _, err := tx.ExecContext(ctx, query,
		scene.ID,
		scene.ProjectID,
		outlineUnitID,
		scene.SceneHeading,
		scene.Content,
		scene.OrderIndex,
		scene.CreatedAt,
		scene.UpdatedAt,
	); err != nil {
		return err
	}

	return tx.Commit()
}
func (r *sceneRepository) GetScene(ctx context.Context, sceneID uuid.UUID) (*domain.Scene, error) {
	query := `
		SELECT scene_id, project_id, outline_unit_id, scene_heading, content, order_index, created_at, updated_at
		FROM scenes
		WHERE scene_id = $1 AND deleted_at IS NULL
	`

	scene := &domain.Scene{}
	var outlineUnitID *uuid.UUID

	err := r.db.QueryRowContext(ctx, query, sceneID).Scan(
		&scene.ID,
		&scene.ProjectID,
		&outlineUnitID,
		&scene.SceneHeading,
		&scene.Content,
		&scene.OrderIndex,
		&scene.CreatedAt,
		&scene.UpdatedAt,
	)
	if err != nil {
		if err == sql.ErrNoRows {
			return nil, fmt.Errorf("scene not found")
		}
		return nil, err
	}

	scene.OutlineUnitID = outlineUnitID
	return scene, nil
}
func (r *sceneRepository) GetProjectScenes(ctx context.Context, projectID uuid.UUID) ([]*domain.Scene, error) {
	query := `
		SELECT scene_id, project_id, outline_unit_id, scene_heading, content, order_index, created_at, updated_at
		FROM scenes
		WHERE project_id = $1 AND deleted_at IS NULL
		ORDER BY order_index ASC, created_at ASC, scene_id ASC
	`

	rows, err := r.db.QueryContext(ctx, query, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var scenes []*domain.Scene
	for rows.Next() {
		scene := &domain.Scene{}
		var outlineUnitID *uuid.UUID

		err := rows.Scan(
			&scene.ID,
			&scene.ProjectID,
			&outlineUnitID,
			&scene.SceneHeading,
			&scene.Content,
			&scene.OrderIndex,
			&scene.CreatedAt,
			&scene.UpdatedAt,
		)
		if err != nil {
			return nil, err
		}

		scene.OutlineUnitID = outlineUnitID
		scenes = append(scenes, scene)
	}

	return scenes, rows.Err()
}
func (r *sceneRepository) UpdateScene(ctx context.Context, scene *domain.Scene) error {
	query := `
		UPDATE scenes 
		SET scene_heading = $2, content = $3, order_index = $4, updated_at = $5
		WHERE scene_id = $1
	`

	_, err := r.db.ExecContext(ctx, query,
		scene.ID,
		scene.SceneHeading,
		scene.Content,
		scene.OrderIndex,
		scene.UpdatedAt,
	)

	return err
}
func (r *sceneRepository) DeleteScene(ctx context.Context, sceneID uuid.UUID) error {
	// Soft-delete: tombstone the scene's elements first, then the scene itself,
	// so both propagate on sync (the FK CASCADE only fires for a hard DELETE).
	_, err := r.db.ExecContext(ctx,
		`UPDATE script_elements SET deleted_at = NOW(), updated_at = NOW() WHERE scene_id = $1 AND deleted_at IS NULL`,
		sceneID,
	)
	if err != nil {
		return err
	}

	_, err = r.db.ExecContext(ctx,
		`UPDATE scenes SET deleted_at = NOW(), updated_at = NOW() WHERE scene_id = $1`,
		sceneID,
	)
	return err
}

type locationRepository struct{ db *sql.DB }

func NewLocationRepository(db *sql.DB) LocationRepository { return &locationRepository{db} }
func (r *locationRepository) CreateLocation(ctx context.Context, location *domain.Location) error {
	return nil
}
func (r *locationRepository) GetLocation(ctx context.Context, locationID uuid.UUID) (*domain.Location, error) {
	return nil, nil
}
func (r *locationRepository) GetProjectLocations(ctx context.Context, projectID uuid.UUID) ([]*domain.Location, error) {
	return nil, nil
}
func (r *locationRepository) UpdateLocation(ctx context.Context, location *domain.Location) error {
	return nil
}
func (r *locationRepository) DeleteLocation(ctx context.Context, locationID uuid.UUID) error {
	return nil
}

type outlineRepository struct{ db *sql.DB }

func NewOutlineRepository(db *sql.DB) OutlineRepository { return &outlineRepository{db} }
func (r *outlineRepository) CreateOutlineUnit(ctx context.Context, unit *domain.OutlineUnit) error {
	return nil
}
func (r *outlineRepository) GetOutlineUnit(ctx context.Context, unitID uuid.UUID) (*domain.OutlineUnit, error) {
	return nil, nil
}
func (r *outlineRepository) GetProjectOutline(ctx context.Context, projectID uuid.UUID, typeFilter string) ([]*domain.OutlineUnit, error) {
	return nil, nil
}
func (r *outlineRepository) UpdateOutlineUnit(ctx context.Context, unit *domain.OutlineUnit) error {
	return nil
}
func (r *outlineRepository) DeleteOutlineUnit(ctx context.Context, unitID uuid.UUID) error {
	return nil
}
