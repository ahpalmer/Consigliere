package adventures

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strings"
	"time"

	"github.com/ahpalmer/consigliere/internal/store"
)

// Todo is one step toward an idea (M22): "find a teacher", "buy used gear", "rent the beach house by May".
type Todo struct {
	ID     int64  `json:"id"`
	IdeaID int64  `json:"ideaId"`
	Text   string `json:"text"`
	Notes  string `json:"notes"`
	// Optional, YYYY-MM-DD.
	Due        string     `json:"due"`
	Done       bool       `json:"done"`
	Position   int        `json:"position"`
	Source     string     `json:"source"`
	CreatedAt  time.Time  `json:"createdAt"`
	DoneAt     *time.Time `json:"doneAt"`
	RemindedOn string     `json:"-"`
}

// TodoInput is what the owner sets; nil fields are left as they are.
type TodoInput struct {
	Text  *string `json:"text"`
	Notes *string `json:"notes"`
	Due   *string `json:"due"`
	Done  *bool   `json:"done"`
}

// MaxTodos bounds one idea's list.
const MaxTodos = 100

const todoColumns = `"Id", "IdeaId", "Text", "Notes", "Due", "Done", "Position", "Source", "CreatedAt", "DoneAt", coalesce("RemindedOn", '')`

func scanTodo(r interface{ Scan(...any) error }) (*Todo, error) {
	var t Todo
	var created string
	var done sql.NullString
	if err := r.Scan(&t.ID, &t.IdeaID, &t.Text, &t.Notes, &t.Due, &t.Done, &t.Position, &t.Source, &created, &done, &t.RemindedOn); err != nil {
		return nil, err
	}
	var err error
	if t.CreatedAt, err = store.ParseTime(created); err != nil {
		return nil, err
	}
	if done.Valid {
		at, err := store.ParseTime(done.String)
		if err != nil {
			return nil, err
		}
		t.DoneAt = &at
	}
	return &t, nil
}

func cleanTodo(text, notes, due string) (string, string, string, error) {
	text, notes, due = strings.TrimSpace(text), strings.TrimSpace(notes), strings.TrimSpace(due)
	switch {
	case text == "":
		return "", "", "", invalid("say what the to-do is")
	case len(text) > 500:
		return "", "", "", invalid("keep a to-do under 500 characters; put the rest in its notes")
	case len(notes) > 20000:
		return "", "", "", invalid("the notes are too long")
	}
	if due != "" {
		if _, err := time.Parse(time.DateOnly, due); err != nil {
			return "", "", "", invalid("due is a date, YYYY-MM-DD")
		}
	}
	return text, notes, due, nil
}

// Todos is an idea's list: open ones in order, then the done ones, most recently done first.
func (s *Store) Todos(ctx context.Context, ideaID int64) ([]*Todo, error) {
	return s.todos(ctx, `"IdeaId" = ? ORDER BY "Done", CASE WHEN "Done" = 0 THEN "Position" END, "DoneAt" DESC, "Id"`, ideaID)
}

func (s *Store) todos(ctx context.Context, where string, args ...any) ([]*Todo, error) {
	rows, err := s.DB.QueryContext(ctx, `SELECT `+todoColumns+` FROM "AdventureTodos" WHERE `+where, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []*Todo{}
	for rows.Next() {
		t, err := scanTodo(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

func (s *Store) Todo(ctx context.Context, id int64) (*Todo, error) {
	t, err := scanTodo(s.DB.QueryRowContext(ctx, `SELECT `+todoColumns+` FROM "AdventureTodos" WHERE "Id" = ?`, id))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	return t, err
}

// AddTodo puts a to-do at the end of an idea's open list. source is "manual" or "suggested".
func (s *Store) AddTodo(ctx context.Context, ideaID int64, text, notes, due, source string) (*Todo, error) {
	text, notes, due, err := cleanTodo(text, notes, due)
	if err != nil {
		return nil, err
	}
	if _, err := s.Idea(ctx, ideaID); err != nil {
		return nil, err
	}
	if source != "suggested" {
		source = "manual"
	}
	var count, next int
	if err := s.DB.QueryRowContext(ctx, `SELECT count(*), coalesce(max("Position"), 0) + 1 FROM "AdventureTodos" WHERE "IdeaId" = ?`, ideaID).Scan(&count, &next); err != nil {
		return nil, err
	}
	if count >= MaxTodos {
		return nil, invalid("an idea can have %d to-dos; clear out some done ones", MaxTodos)
	}
	res, err := s.DB.ExecContext(ctx, `INSERT INTO "AdventureTodos" ("IdeaId", "Text", "Notes", "Due", "Position", "Source", "CreatedAt")
		VALUES (?, ?, ?, ?, ?, ?, ?)`, ideaID, text, notes, due, next, source, s.now())
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return s.Todo(ctx, id)
}

// UpdateTodo changes what's given. A new due date sends its reminder again.
func (s *Store) UpdateTodo(ctx context.Context, id int64, in TodoInput) (*Todo, error) {
	t, err := s.Todo(ctx, id)
	if err != nil {
		return nil, err
	}
	text, notes, due := t.Text, t.Notes, t.Due
	if in.Text != nil {
		text = *in.Text
	}
	if in.Notes != nil {
		notes = *in.Notes
	}
	if in.Due != nil {
		due = *in.Due
	}
	if text, notes, due, err = cleanTodo(text, notes, due); err != nil {
		return nil, err
	}
	reminded := any(nil)
	if due == t.Due && t.RemindedOn != "" {
		reminded = t.RemindedOn
	}
	done, doneAt := t.Done, any(nil)
	if t.DoneAt != nil {
		doneAt = store.FormatTime(*t.DoneAt)
	}
	if in.Done != nil && *in.Done != t.Done {
		done, doneAt = *in.Done, nil
		if done {
			doneAt = s.now()
		}
	}
	if _, err := s.DB.ExecContext(ctx, `UPDATE "AdventureTodos" SET "Text" = ?, "Notes" = ?, "Due" = ?, "Done" = ?, "DoneAt" = ?, "RemindedOn" = ?
		WHERE "Id" = ?`, text, notes, due, done, doneAt, reminded, id); err != nil {
		return nil, err
	}
	return s.Todo(ctx, id)
}

func (s *Store) DeleteTodo(ctx context.Context, id int64) error {
	res, err := s.DB.ExecContext(ctx, `DELETE FROM "AdventureTodos" WHERE "Id" = ?`, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrNotFound
	}
	return nil
}

// OrderTodos puts an idea's to-dos in the given order; any left out keep their place after them.
func (s *Store) OrderTodos(ctx context.Context, ideaID int64, ids []int64) ([]*Todo, error) {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	for i, id := range ids {
		res, err := tx.ExecContext(ctx, `UPDATE "AdventureTodos" SET "Position" = ? WHERE "Id" = ? AND "IdeaId" = ?`, i+1, id, ideaID)
		if err != nil {
			return nil, err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return nil, invalid("to-do %d isn't on this idea", id)
		}
	}
	if _, err := tx.ExecContext(ctx, `UPDATE "AdventureTodos" SET "Position" = "Position" + ? WHERE "IdeaId" = ? AND "Id" NOT IN (SELECT value FROM json_each(?))`,
		len(ids)+MaxTodos, ideaID, jsonIDs(ids)); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.Todos(ctx, ideaID)
}

func jsonIDs(ids []int64) string {
	raw, _ := json.Marshal(ids)
	return string(raw)
}
