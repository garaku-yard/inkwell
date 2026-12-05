package repository

import (
	"testing"

	"inkwell/server/internal/workspace"
	"inkwell/server/internal/workspace/domain"
)

func TestSortByListOrderFollowsCategoriesFile(t *testing.T) {
	// As the queries return them: alphabetical by name, plus one slug the file
	// doesn't know.
	cats := []domain.Category{
		{Slug: "zz_custom", Name: "Aardvark"},
		{Slug: "comic_script", Name: "Comic Script"},
		{Slug: "interactive_fiction", Name: "Interactive Fiction"},
		{Slug: "screenplay", Name: "Screenplay"},
		{Slug: "tabletop_rpg", Name: "TTRPG"},
	}
	sortByListOrder(cats, workspace.ListOrder())

	want := []string{"tabletop_rpg", "interactive_fiction", "screenplay", "comic_script", "zz_custom"}
	for i, slug := range want {
		if cats[i].Slug != slug {
			t.Fatalf("position %d: got %q, want %q (full order %v)", i, cats[i].Slug, slug, slugs(cats))
		}
	}
}

func slugs(cats []domain.Category) []string {
	out := make([]string, len(cats))
	for i, c := range cats {
		out[i] = c.Slug
	}
	return out
}
