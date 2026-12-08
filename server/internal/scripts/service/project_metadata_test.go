package service

import (
	"errors"
	"strings"
	"testing"

	"inkwell/server/internal/scripts/domain"
)

func TestValidateProjectMetadataAcceptsObjects(t *testing.T) {
	for _, metadata := range []string{`{}`, `{"titlePage":{"authors":"Ada Brook"}}`, `{"future":[1,2,3]}`} {
		if err := validateProjectMetadata(metadata); err != nil {
			t.Fatalf("%s rejected: %v", metadata, err)
		}
	}
}

func TestValidateProjectMetadataRejectsNonObjectsAndOversize(t *testing.T) {
	oversize := `{"notes":"` + strings.Repeat("x", maxProjectMetadataBytes) + `"}`
	for _, metadata := range []string{``, `[]`, `null`, `"text"`, `{"broken"`, oversize} {
		if err := validateProjectMetadata(metadata); !errors.Is(err, domain.ErrInvalidProjectData) {
			t.Fatalf("%.40q accepted or wrong error: %v", metadata, err)
		}
	}
}
