package adventures

import (
	"context"
	"strings"
	"testing"

	"github.com/ahpalmer/consigliere/internal/llm"
)

type replyLLM struct {
	reply string
	user  string
}

func (f *replyLLM) Structured(_ context.Context, req llm.StructuredRequest) (string, error) {
	f.user = req.User
	return f.reply, nil
}

func TestPlannerSuggestsNewStepsOnly(t *testing.T) {
	f := newFixture(t, "home: Raleigh, NC\nwith: Josephine\n")
	idea, _ := f.store.AddIdea(f.ctx, Idea{Title: "Kite surfing", Place: "Outer Banks"})
	f.store.AddTodo(f.ctx, idea.ID, "Find a teacher", "", "", "manual")
	fake := &replyLLM{reply: `{"steps":[
		{"text":"find a teacher","due":"","why":"repeat"},
		{"text":"Book a first lesson","due":"2027-04-01","why":"Spring fills up"},
		{"text":"Rent a house","due":"2020-01-01","why":"past date dropped"},
		{"text":"","due":"","why":"empty"}]}`}
	settings, _, _ := LoadSettings(f.pack)
	steps, err := Planner{LLM: fake, Owner: "Sam", Store: f.store}.Suggest(f.ctx, settings, idea.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(steps) != 2 || steps[0].Text != "Book a first lesson" || steps[0].Due != "2027-04-01" || steps[1].Due != "" {
		t.Fatalf("%+v", steps)
	}
	for _, want := range []string{"Title: Kite surfing", "Goes with: Josephine", "- [ ] Find a teacher", "Free weekends (Saturdays): 2026-12-05;"} {
		if !strings.Contains(fake.user, want) {
			t.Errorf("missing %q in:\n%s", want, fake.user)
		}
	}
}

func TestPlannerHelpBuildsLinksAndChecksTheWeekend(t *testing.T) {
	f := newFixture(t, "home: Raleigh, NC\n")
	idea, _ := f.store.AddIdea(f.ctx, Idea{Title: "Kite surfing"})
	todo, _ := f.store.AddTodo(f.ctx, idea.ID, "Find a teacher", "Called one shop", "", "manual")
	f.store.Plan(f.ctx, Adventure{Title: "Busy", Date: "2026-12-12"})
	fake := &replyLLM{reply: `{"summary":"Call two schools.","steps":["Search","Call"],
		"searches":[{"label":"Schools","kind":"maps","query":"kite school Hatteras NC"},{"label":"","kind":"marketplace","query":"used kite 9m"},{"label":"x","kind":"ftp","query":"nope"}],
		"draft":{"to":"an instructor","message":"Hi, do you teach beginners in April?"},"weekend":"2026-12-12"}`}
	help, err := Planner{LLM: fake, Owner: "Sam", Store: f.store}.Help(f.ctx, Settings{}, todo.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(help.Searches) != 2 || help.Searches[0].URL != "https://www.google.com/maps/search/kite%20school%20Hatteras%20NC" ||
		help.Searches[1].URL != "https://www.facebook.com/marketplace/search/?query=used+kite+9m" || help.Searches[1].Label != "used kite 9m" {
		t.Fatalf("searches = %+v", help.Searches)
	}
	if help.Weekend != "" {
		t.Errorf("weekend %q isn't free (an adventure's planned), so it should be dropped", help.Weekend)
	}
	if help.Draft.Message == "" || !strings.Contains(fake.user, "Notes so far: Called one shop") {
		t.Errorf("%+v\n%s", help, fake.user)
	}
}

func TestDueTodosAreRemindedOnce(t *testing.T) {
	f := newFixture(t, "cadence_days: 14\n")
	idea, _ := f.store.AddIdea(f.ctx, Idea{Title: "Kite surfing"})
	f.store.AddTodo(f.ctx, idea.ID, "Book a lesson", "", "2026-12-05", "manual") // in 2 days
	f.store.AddTodo(f.ctx, idea.ID, "Later", "", "2026-12-20", "manual")
	f.store.AddTodo(f.ctx, idea.ID, "No date", "", "", "manual")
	f.store.Plan(f.ctx, Adventure{Title: "Something", Date: "2026-12-30"}) // no nudge
	sent := strings.Join(f.run(t), "\n")
	if !strings.Contains(sent, "📝 Kite surfing: Book a lesson (due Sat Dec 5)") || strings.Contains(sent, "Later") || strings.Contains(sent, "No date") {
		t.Fatalf("sent:\n%s", sent)
	}
	if again := f.run(t); len(again) != 0 {
		t.Fatalf("reminded twice: %v", again)
	}
}
