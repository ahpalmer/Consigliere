package web

import (
	"errors"
	"log/slog"
	"net/http"
	"strconv"
	"strings"

	"github.com/ahpalmer/consigliere/internal/adventures"
	"github.com/ahpalmer/consigliere/internal/llm"
)

// The Adventures section (M13): the idea bank, planned and past adventures, and generated ideas. Off (404) unless the
// data pack has adventures/settings.yaml.

func (s *Server) adventureRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/adventures", s.adventuresOn(s.listAdventures))
	mux.HandleFunc("POST /api/adventures", s.adventuresOn(s.planAdventure))
	mux.HandleFunc("PUT /api/adventures/{id}", s.adventuresOn(s.updateAdventure))
	mux.HandleFunc("POST /api/adventures/{id}/rate", s.adventuresOn(s.rateAdventure))
	mux.HandleFunc("POST /api/adventures/{id}/skip", s.adventuresOn(s.skipAdventure))
	mux.HandleFunc("DELETE /api/adventures/{id}", s.adventuresOn(s.deleteAdventure))
	mux.HandleFunc("GET /api/adventures/ideas", s.adventuresOn(s.listIdeas))
	mux.HandleFunc("POST /api/adventures/ideas", s.adventuresOn(s.addIdea))
	mux.HandleFunc("PUT /api/adventures/ideas/{id}", s.adventuresOn(s.updateIdea))
	mux.HandleFunc("POST /api/adventures/ideas/{id}/favorite", s.adventuresOn(s.favoriteIdea))
	mux.HandleFunc("DELETE /api/adventures/ideas/{id}", s.adventuresOn(s.archiveIdea))
	mux.HandleFunc("POST /api/adventures/generate", s.adventuresOn(s.generateIdeas))
	mux.HandleFunc("GET /api/adventures/weekends", s.adventuresOn(s.weekends))
	mux.HandleFunc("GET /api/adventures/ideas/{id}", s.adventuresOn(s.ideaPage))
	mux.HandleFunc("POST /api/adventures/ideas/{id}/todos", s.adventuresOn(s.addTodo))
	mux.HandleFunc("POST /api/adventures/ideas/{id}/todos/order", s.adventuresOn(s.orderTodos))
	mux.HandleFunc("POST /api/adventures/ideas/{id}/todos/suggest", s.adventuresOn(s.suggestTodos))
	mux.HandleFunc("POST /api/adventures/todos/{id}/help", s.adventuresOn(s.helpWithTodo))
	mux.HandleFunc("PUT /api/adventures/todos/{id}", s.adventuresOn(s.updateTodo))
	mux.HandleFunc("DELETE /api/adventures/todos/{id}", s.adventuresOn(s.deleteTodo))
}

// ideaPage is one idea with its to-do list (M22) and the adventures planned from it.
func (s *Server) ideaPage(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	idea, err := s.Adventures.Idea(r.Context(), id)
	if err != nil {
		adventureError(w, err)
		return
	}
	todos, err := s.Adventures.Todos(r.Context(), id)
	if err != nil {
		serverError(w, err)
		return
	}
	planned, err := s.Adventures.FromIdea(r.Context(), id)
	if err != nil {
		serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"today": s.Adventures.Today(), "idea": idea, "todos": todos, "adventures": planned})
}

func (s *Server) addTodo(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	var body struct{ Text, Notes, Due, Source string }
	if !readJSON(w, r, &body) {
		return
	}
	t, err := s.Adventures.AddTodo(r.Context(), id, body.Text, body.Notes, body.Due, body.Source)
	if err != nil {
		adventureError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, t)
}

func (s *Server) orderTodos(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	var body struct{ IDs []int64 }
	if !readJSON(w, r, &body) {
		return
	}
	todos, err := s.Adventures.OrderTodos(r.Context(), id, body.IDs)
	if err != nil {
		adventureError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"todos": todos})
}

func (s *Server) updateTodo(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	var body adventures.TodoInput
	if !readJSON(w, r, &body) {
		return
	}
	t, err := s.Adventures.UpdateTodo(r.Context(), id, body)
	if err != nil {
		adventureError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, t)
}

func (s *Server) deleteTodo(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	if err := s.Adventures.DeleteTodo(r.Context(), id); err != nil {
		adventureError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
}

// weekends is the weekend calendar (M21): ?from=YYYY-MM-DD (default today) and ?weeks= (default 13, about 3 months).
func (s *Server) weekends(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	from := q.Get("from")
	if from == "" {
		from = s.Adventures.Today()
	}
	weeks := 13
	if v := q.Get("weeks"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil {
			writeError(w, http.StatusBadRequest, "weeks is a number")
			return
		}
		weeks = n
	}
	cals := s.Calendars
	if cals == nil {
		cals = &adventures.Calendars{Clock: s.Clock, Location: s.Adventures.Location}
	}
	view, err := cals.Weekends(r.Context(), s.Adventures, from, weeks)
	if err != nil {
		adventureError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, view)
}

func (s *Server) adventuresEnabled() bool {
	if s.Adventures == nil {
		return false
	}
	_, ok, err := adventures.LoadSettings(s.Pack)
	return ok && err == nil
}

// adventuresOn serves the section only when it's set up, and first adds any starting ideas the settings file gained,
// so they show up on the next page load rather than the next morning.
func (s *Server) adventuresOn(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		settings, ok, err := adventures.LoadSettings(s.Pack)
		if s.Adventures == nil || !ok || err != nil {
			writeError(w, http.StatusNotFound, "Adventures aren't set up (add "+adventures.SettingsPath+" to the data pack).")
			return
		}
		if err := s.Adventures.AddStartingIdeas(r.Context(), settings); err != nil {
			slog.Warn("couldn't add the starting adventure ideas", "err", err)
		}
		next(w, r)
	}
}

// adventureError: not found is 404, the owner's own mistakes are 400.
func adventureError(w http.ResponseWriter, err error) {
	var bad *adventures.InvalidError
	switch {
	case errors.Is(err, adventures.ErrNotFound):
		writeError(w, http.StatusNotFound, "not found")
	case errors.As(err, &bad):
		writeError(w, http.StatusBadRequest, bad.Error())
	default:
		serverError(w, err)
	}
}

func (s *Server) listAdventures(w http.ResponseWriter, r *http.Request) {
	upcoming, err := s.Adventures.Upcoming(r.Context())
	if err != nil {
		serverError(w, err)
		return
	}
	history, err := s.Adventures.History(r.Context())
	if err != nil {
		serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"today": s.Adventures.Today(), "upcoming": upcoming, "history": history})
}

func (s *Server) planAdventure(w http.ResponseWriter, r *http.Request) {
	var body adventures.Adventure
	if !readJSON(w, r, &body) {
		return
	}
	a, err := s.Adventures.Plan(r.Context(), body)
	if err != nil {
		adventureError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, a)
}

func (s *Server) updateAdventure(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	var body adventures.Adventure
	if !readJSON(w, r, &body) {
		return
	}
	a, err := s.Adventures.Update(r.Context(), id, body)
	if err != nil {
		adventureError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, a)
}

func (s *Server) rateAdventure(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	var body struct {
		Rating int    `json:"rating"`
		Review string `json:"review"`
	}
	if !readJSON(w, r, &body) {
		return
	}
	a, err := s.Adventures.Rate(r.Context(), id, body.Rating, body.Review)
	if err != nil {
		adventureError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, a)
}

func (s *Server) skipAdventure(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	a, err := s.Adventures.Skip(r.Context(), id)
	if err != nil {
		adventureError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, a)
}

func (s *Server) deleteAdventure(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	if err := s.Adventures.Delete(r.Context(), id); err != nil {
		adventureError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"deleted": true})
}

func (s *Server) listIdeas(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	ideas, err := s.Adventures.Ideas(r.Context(), q.Get("q"), q.Get("favorites") == "1")
	if err != nil {
		serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ideas": ideas})
}

func (s *Server) addIdea(w http.ResponseWriter, r *http.Request) {
	var body adventures.Idea
	if !readJSON(w, r, &body) {
		return
	}
	i, err := s.Adventures.AddIdea(r.Context(), body)
	if err != nil {
		adventureError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, i)
}

func (s *Server) updateIdea(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	var body adventures.Idea
	if !readJSON(w, r, &body) {
		return
	}
	i, err := s.Adventures.UpdateIdea(r.Context(), id, body)
	if err != nil {
		adventureError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, i)
}

func (s *Server) favoriteIdea(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	var body struct {
		Favorite bool `json:"favorite"`
	}
	if !readJSON(w, r, &body) {
		return
	}
	i, err := s.Adventures.SetFavorite(r.Context(), id, body.Favorite)
	if err != nil {
		adventureError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, i)
}

func (s *Server) archiveIdea(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	if err := s.Adventures.ArchiveIdea(r.Context(), id); err != nil {
		adventureError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"archived": true})
}

// generateIdeas asks a model for 5 ideas fitting the constraints; they come back unsaved.
func (s *Server) generateIdeas(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Constraints string `json:"constraints"`
	}
	if !readJSON(w, r, &body) {
		return
	}
	if s.State.Paused() {
		writeError(w, http.StatusConflict, "Paused. Resume first.")
		return
	}
	settings, _, err := adventures.LoadSettings(s.Pack)
	if err != nil {
		serverError(w, err)
		return
	}
	ideas, err := s.IdeaGenerator.Generate(r.Context(), settings, strings.TrimSpace(body.Constraints))
	switch {
	case errors.Is(err, llm.ErrRefused):
		writeError(w, http.StatusUnprocessableEntity, "The model declined; try different constraints.")
	case err != nil:
		slog.Warn("couldn't generate adventure ideas", "err", err)
		writeError(w, http.StatusBadGateway, "Couldn't come up with ideas just now; try again.")
	default:
		writeJSON(w, http.StatusOK, map[string]any{"ideas": ideas})
	}
}

// planning runs one of the planner's calls: refused while paused, and the model's failures said plainly.
func (s *Server) planning(w http.ResponseWriter, r *http.Request, call func(adventures.Settings, int64) (any, error)) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	if s.TodoPlanner == nil {
		writeError(w, http.StatusNotFound, "The planner isn't set up.")
		return
	}
	if s.State.Paused() {
		writeError(w, http.StatusConflict, "Paused. Resume first.")
		return
	}
	settings, _, err := adventures.LoadSettings(s.Pack)
	if err != nil {
		serverError(w, err)
		return
	}
	out, err := call(settings, id)
	var bad *adventures.InvalidError
	switch {
	case errors.Is(err, adventures.ErrNotFound), errors.As(err, &bad):
		adventureError(w, err)
	case errors.Is(err, llm.ErrRefused):
		writeError(w, http.StatusUnprocessableEntity, "The model declined; try rewording the to-do.")
	case err != nil:
		slog.Warn("couldn't plan adventure to-dos", "err", err)
		writeError(w, http.StatusBadGateway, "Couldn't work that out just now; try again.")
	default:
		writeJSON(w, http.StatusOK, out)
	}
}

func (s *Server) suggestTodos(w http.ResponseWriter, r *http.Request) {
	s.planning(w, r, func(settings adventures.Settings, id int64) (any, error) {
		steps, err := s.TodoPlanner.Suggest(r.Context(), settings, id)
		return map[string]any{"steps": steps}, err
	})
}

func (s *Server) helpWithTodo(w http.ResponseWriter, r *http.Request) {
	s.planning(w, r, func(settings adventures.Settings, id int64) (any, error) {
		return s.TodoPlanner.Help(r.Context(), settings, id)
	})
}
