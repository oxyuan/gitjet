package git

import (
	"context"
	"math/rand"
	"strings"
	"testing"
)

// TestLineRebuildTakesTheWholeFileApartAndBack locks the contract the line
// actions rest on: choosing every line rebuilds the other revision exactly,
// and choosing none leaves the file as it is. A rebuild that pairs a replaced
// line wrongly still passes a small hand-written case; a file of repeated and
// empty lines is where it shows.
func TestLineRebuildTakesTheWholeFileApartAndBack(t *testing.T) {
	repo, dir := newTestRepo(t)
	ctx := context.Background()
	rng := rand.New(rand.NewSource(7))
	alphabet := []string{"alpha", "beta", "", "delta", "  spaced"}
	lines := func(n int) []string {
		out := make([]string, n)
		for i := range out {
			out[i] = alphabet[rng.Intn(len(alphabet))]
		}
		return out
	}
	for caseNo := 0; caseNo < 24; caseNo++ {
		oldLines := lines(1 + rng.Intn(12))
		newLines := append([]string(nil), oldLines...)
		for k := 0; k < 1+rng.Intn(3); k++ {
			switch rng.Intn(3) {
			case 0:
				at := rng.Intn(len(newLines) + 1)
				newLines = append(newLines[:at], append([]string{alphabet[rng.Intn(len(alphabet))]}, newLines[at:]...)...)
			case 1:
				if len(newLines) > 1 {
					at := rng.Intn(len(newLines))
					newLines = append(newLines[:at], newLines[at+1:]...)
				}
			case 2:
				newLines[rng.Intn(len(newLines))] = alphabet[rng.Intn(len(alphabet))]
			}
		}
		oldText := strings.Join(oldLines, "\n")
		newText := strings.Join(newLines, "\n")
		if rng.Intn(2) == 0 {
			oldText += "\n"
			newText += "\n"
		}
		if oldText == newText {
			continue
		}
		writeFile(t, dir, "p.txt", oldText)
		runGit(t, dir, "add", "p.txt")
		runGit(t, dir, "commit", "-q", "-m", "base")
		writeFile(t, dir, "p.txt", newText)
		diff, err := repo.FileDiff(ctx, DiffOptions{Path: "p.txt", Target: DiffWorkingTree})
		if err != nil {
			t.Fatalf("case %d: FileDiff: %v", caseNo, err)
		}
		allOld := map[int]bool{}
		allNew := map[int]bool{}
		for _, hunk := range diff.Hunks {
			for _, line := range hunk.Lines {
				if line.Kind == "del" {
					allOld[line.OldNo] = true
				}
				if line.Kind == "add" {
					allNew[line.NewNo] = true
				}
			}
		}
		none := map[int]bool{}
		cases := []struct{ name, got, want string }{
			{"stage none", rebuildFromOld(diff, oldText, none, none, true), oldText},
			{"stage all", rebuildFromOld(diff, oldText, allOld, allNew, true), newText},
			{"unstage none", rebuildFromOld(diff, oldText, none, none, false), newText},
			{"unstage all", rebuildFromOld(diff, oldText, allOld, allNew, false), oldText},
			{"roll back none", rebuildFromNew(diff, newText, none, none), newText},
			{"roll back all", rebuildFromNew(diff, newText, allOld, allNew), oldText},
		}
		for _, c := range cases {
			if c.got != c.want {
				t.Fatalf("case %d %s: old %q new %q\n got %q\nwant %q", caseNo, c.name, oldText, newText, c.got, c.want)
			}
		}
	}
}
