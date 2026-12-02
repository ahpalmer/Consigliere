package devbox

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"testing"
)

func TestSayTypesOneCleanLine(t *testing.T) {
	f := &fakeBox{up: true, power: "running"}
	box := newBox(t, f, reposYAML(f.agent(t).URL))
	ctx := context.Background()

	sent, err := box.Say(ctx, "Consigliere-1", "  run the tests\nthen push\t\x1b[A  ")
	if err != nil || sent != "run the tests then push [A" {
		t.Fatalf("sent %q, %v", sent, err)
	}
	if _, err := box.Say(ctx, "Consigliere-1", " \n "); !errors.Is(err, ErrNothingToSay) {
		t.Errorf("empty: %v", err)
	}
	var refused *AgentError
	if _, err := box.Say(ctx, "Gone-1", "hello"); !errors.As(err, &refused) || refused.Status != http.StatusNotFound {
		t.Errorf("ended session: %v", err)
	}
	if long := CleanSay(strings.Repeat("é", MaxSay+10)); len([]rune(long)) != MaxSay {
		t.Errorf("not cut to %d characters: %d", MaxSay, len([]rune(long)))
	}
	if len(f.typed) != 1 {
		t.Errorf("typed %q", f.typed)
	}
}
