package adventures

import (
	"context"
	_ "embed"
	"encoding/json"
	"fmt"
	"net/url"
	"slices"
	"strings"
	"time"

	"github.com/ahpalmer/consigliere/internal/llm"
)

// Planner is the bot working through an idea's to-dos with the owner (M23): suggesting the steps for an idea, and
// helping with one step (what to do, searches to run, a message to send, a free weekend for it). It drafts only: it
// never buys, books or sends anything.
type Planner struct {
	LLM       LLM
	Owner     string
	Store     *Store
	Calendars *Calendars
}

//go:embed prompts/suggest.md
var suggestPrompt string

//go:embed prompts/help.md
var helpPrompt string

// SuggestedTodo is a step the owner may add.
type SuggestedTodo struct {
	Text string `json:"text"`
	Due  string `json:"due"`
	Why  string `json:"why"`
}

// Search is a search worth running, with its link built here (the model never writes URLs).
type Search struct {
	Label string `json:"label"`
	Kind  string `json:"kind"`
	Query string `json:"query"`
	URL   string `json:"url"`
}

// Help is how to get one to-do done.
type Help struct {
	Summary  string   `json:"summary"`
	Steps    []string `json:"steps"`
	Searches []Search `json:"searches"`
	Draft    struct {
		To      string `json:"to"`
		Message string `json:"message"`
	} `json:"draft"`
	// A free weekend's Saturday for a to-do that needs a date, or "".
	Weekend string `json:"weekend"`
}

var suggestSchema = llm.ObjectSchema(map[string]any{
	"steps": map[string]any{"type": "array", "items": llm.ObjectSchema(map[string]any{
		"text": map[string]any{"type": "string"},
		"due":  map[string]any{"type": "string"},
		"why":  map[string]any{"type": "string"},
	})},
})

var searchKinds = []string{"web", "maps", "marketplace", "youtube"}

var helpSchema = llm.ObjectSchema(map[string]any{
	"summary": map[string]any{"type": "string"},
	"steps":   map[string]any{"type": "array", "items": map[string]any{"type": "string"}},
	"searches": map[string]any{"type": "array", "items": llm.ObjectSchema(map[string]any{
		"label": map[string]any{"type": "string"},
		"kind":  map[string]any{"type": "string", "enum": searchKinds},
		"query": map[string]any{"type": "string"},
	})},
	"draft": llm.ObjectSchema(map[string]any{
		"to":      map[string]any{"type": "string"},
		"message": map[string]any{"type": "string"},
	}),
	"weekend": map[string]any{"type": "string"},
})

// weeksAhead is how far ahead free weekends are offered: about six months.
const weeksAhead = 26

// Suggest proposes steps for an idea, leaving out ones it already has. Nothing is saved.
func (p Planner) Suggest(ctx context.Context, settings Settings, ideaID int64) ([]SuggestedTodo, error) {
	idea, todos, free, err := p.context(ctx, ideaID)
	if err != nil {
		return nil, err
	}
	user := p.describe(settings, idea, todos, nil, free)
	reply, err := p.LLM.Structured(ctx, llm.StructuredRequest{
		Task: llm.TaskDraft, System: []llm.SystemBlock{{Text: llm.Render(suggestPrompt, p.Owner)}}, User: user, Schema: suggestSchema,
	})
	if err != nil {
		return nil, err
	}
	var raw struct{ Steps []SuggestedTodo }
	if err := json.Unmarshal([]byte(reply), &raw); err != nil {
		return nil, fmt.Errorf("planner returned invalid JSON: %w", err)
	}
	have := map[string]bool{}
	for _, t := range todos {
		have[strings.ToLower(t.Text)] = true
	}
	today := p.Store.Today()
	out := []SuggestedTodo{}
	for _, s := range raw.Steps {
		s.Text, s.Why = strings.TrimSpace(s.Text), strings.TrimSpace(s.Why)
		if s.Text == "" || len(s.Text) > 500 || have[strings.ToLower(s.Text)] {
			continue
		}
		if _, err := time.Parse(time.DateOnly, s.Due); err != nil || s.Due < today {
			s.Due = ""
		}
		have[strings.ToLower(s.Text)] = true
		out = append(out, s)
	}
	return out[:min(len(out), 8)], nil
}

// Help works out how to get one to-do done. Nothing is saved; the owner keeps what's useful in its notes.
func (p Planner) Help(ctx context.Context, settings Settings, todoID int64) (*Help, error) {
	todo, err := p.Store.Todo(ctx, todoID)
	if err != nil {
		return nil, err
	}
	idea, todos, free, err := p.context(ctx, todo.IdeaID)
	if err != nil {
		return nil, err
	}
	user := p.describe(settings, idea, todos, todo, free)
	reply, err := p.LLM.Structured(ctx, llm.StructuredRequest{
		Task: llm.TaskDraft, System: []llm.SystemBlock{{Text: llm.Render(helpPrompt, p.Owner)}}, User: user, Schema: helpSchema,
	})
	if err != nil {
		return nil, err
	}
	var h Help
	if err := json.Unmarshal([]byte(reply), &h); err != nil {
		return nil, fmt.Errorf("planner returned invalid JSON: %w", err)
	}
	h.Summary = strings.TrimSpace(h.Summary)
	if h.Steps == nil {
		h.Steps = []string{}
	}
	var searches []Search
	for _, s := range h.Searches {
		s.Query, s.Label = strings.TrimSpace(s.Query), strings.TrimSpace(s.Label)
		if s.Query == "" || !slices.Contains(searchKinds, s.Kind) || len(searches) == 4 {
			continue
		}
		if s.Label == "" {
			s.Label = s.Query
		}
		s.URL = searchURL(s.Kind, s.Query)
		searches = append(searches, s)
	}
	h.Searches = append([]Search{}, searches...)
	if !slices.Contains(free, h.Weekend) {
		h.Weekend = "" // only a weekend that's actually free
	}
	if strings.TrimSpace(h.Draft.Message) == "" {
		h.Draft.To, h.Draft.Message = "", ""
	}
	return &h, nil
}

func searchURL(kind, query string) string {
	q := url.QueryEscape(query)
	switch kind {
	case "maps":
		return "https://www.google.com/maps/search/" + url.PathEscape(query)
	case "marketplace":
		return "https://www.facebook.com/marketplace/search/?query=" + q
	case "youtube":
		return "https://www.youtube.com/results?search_query=" + q
	default:
		return "https://www.google.com/search?q=" + q
	}
}

func (p Planner) context(ctx context.Context, ideaID int64) (*Idea, []*Todo, []string, error) {
	idea, err := p.Store.Idea(ctx, ideaID)
	if err != nil {
		return nil, nil, nil, err
	}
	todos, err := p.Store.Todos(ctx, ideaID)
	if err != nil {
		return nil, nil, nil, err
	}
	cals := p.Calendars
	if cals == nil {
		cals = &Calendars{Clock: p.Store.Clock, Location: p.Store.Location}
	}
	free, err := cals.FreeWeekends(ctx, p.Store, weeksAhead)
	if err != nil {
		return nil, nil, nil, err
	}
	return idea, todos, free, nil
}

func (p Planner) describe(settings Settings, idea *Idea, todos []*Todo, this *Todo, free []string) string {
	var b strings.Builder
	line := func(label, v string) {
		if v = strings.TrimSpace(v); v == "" {
			v = "(not given)"
		}
		fmt.Fprintf(&b, "%s: %s\n", label, v)
	}
	line("Today", p.Store.Today())
	line("Home", settings.Home)
	line("Goes with", settings.With)
	b.WriteString("\nThe idea:\n")
	line("Title", idea.Title)
	line("Details", idea.Description)
	line("Where", idea.Place)
	line("Cost", idea.Cost)
	line("How long", idea.Duration)
	if this != nil {
		b.WriteString("\nThis to-do:\n")
		line("To-do", this.Text)
		line("Due", this.Due)
		line("Notes so far", this.Notes)
	}
	b.WriteString("\nIts to-dos:\n")
	if len(todos) == 0 {
		b.WriteString("(none yet)\n")
	}
	for _, t := range todos {
		if this != nil && t.ID == this.ID {
			continue
		}
		mark := "[ ]"
		if t.Done {
			mark = "[x]"
		}
		fmt.Fprintf(&b, "- %s %s", mark, t.Text)
		if t.Due != "" {
			fmt.Fprintf(&b, " (due %s)", t.Due)
		}
		b.WriteString("\n")
	}
	fmt.Fprintf(&b, "\nFree weekends (Saturdays): %s\n", listOrNone(free))
	return b.String()
}
