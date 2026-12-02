import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, type Todo } from "../api";
import { Badge, ErrorNote, Panel } from "../components";
import { useAction, useLoad } from "../hooks";
import { IdeaFacts, IdeaForm, Stars, when } from "./Adventures";

// One idea (M22): its details, its to-do list (find a teacher, buy used gear, rent the beach house by May), and the
// adventures planned from it.

export function IdeaPage() {
  const id = Number(useParams().id);
  const page = useLoad(() => api.idea(id), [id]);
  const [editing, setEditing] = useState(false);
  const { run, busy, error } = useAction();
  const navigate = useNavigate();
  const data = page.data;

  if (!data) {
    return (
      <>
        <Link to="/adventures/ideas" className="back">
          ← Ideas
        </Link>
        <ErrorNote message={page.error} />
      </>
    );
  }
  const { idea, todos, today } = data;
  const open = todos.filter((t) => !t.done);
  const done = todos.filter((t) => t.done);

  return (
    <>
      <Link to="/adventures/ideas" className="back">
        ← Ideas
      </Link>
      {editing ? (
        <Panel title="Edit idea">
          <IdeaForm initial={idea} id={idea.id} onCancel={() => setEditing(false)} onDone={() => void page.reload().then(() => setEditing(false))} />
        </Panel>
      ) : (
        <section className="panel idea">
          <div className="row">
            <h1 className="grow">{idea.title}</h1>
            <button
              className={idea.favorite ? "icon-btn fav on" : "icon-btn fav"}
              aria-label={idea.favorite ? "Unfavorite" : "Favorite"}
              aria-pressed={idea.favorite}
              disabled={busy}
              onClick={async () => (await run(() => api.favoriteIdea(idea.id, !idea.favorite))) && page.reload()}
            >
              {idea.favorite ? "♥" : "♡"}
            </button>
          </div>
          <IdeaFacts idea={idea} />
          <div className="row wrap">
            <button className="btn small primary" onClick={() => navigate(`/adventures?idea=${idea.id}`)}>
              Plan it
            </button>
            <button className="btn small" onClick={() => setEditing(true)}>
              Edit
            </button>
          </div>
          <ErrorNote message={error} />
        </section>
      )}

      <Panel title={open.length ? `To do (${open.length})` : "To do"}>
        {todos.length === 0 && <p className="muted">Break it into steps: who to call, what to buy, what to book and by when.</p>}
        <ul className="checklist todos">
          {open.map((t, i) => (
            <TodoRow
              key={t.id}
              t={t}
              today={today}
              onChange={page.reload}
              move={
                open.length > 1
                  ? async (dir) => {
                      const ids = open.map((o) => o.id);
                      const j = i + dir;
                      if (j < 0 || j >= ids.length) return;
                      [ids[i], ids[j]] = [ids[j]!, ids[i]!];
                      if (await run(() => api.orderTodos(idea.id, ids))) await page.reload();
                    }
                  : undefined
              }
              first={i === 0}
              last={i === open.length - 1}
            />
          ))}
        </ul>
        <AddTodo ideaId={idea.id} onAdded={page.reload} />
        {done.length > 0 && (
          <details className="done-todos">
            <summary className="muted">Done ({done.length})</summary>
            <ul className="checklist todos">
              {done.map((t) => (
                <TodoRow key={t.id} t={t} today={today} onChange={page.reload} />
              ))}
            </ul>
          </details>
        )}
      </Panel>

      {data.adventures.length > 0 && (
        <Panel title="Planned from this idea">
          <ul className="history">
            {data.adventures.map((a) => (
              <li key={a.id} className="history-row">
                <div className="row wrap">
                  <strong className="grow">{a.title}</strong>
                  <span className="muted small">{when(a.date, a.time, today)}</span>
                </div>
                {a.status === "done" && <Stars value={a.rating} />}
                {a.status === "skipped" && <span className="muted small">Didn't happen</span>}
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  );
}

function AddTodo({ ideaId, onAdded }: { ideaId: number; onAdded: () => Promise<void> }) {
  const [text, setText] = useState("");
  const [due, setDue] = useState("");
  const { run, busy, error } = useAction();
  return (
    <form
      className="add-todo"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!text.trim()) return;
        if (await run(() => api.addTodo(ideaId, { text, due }))) {
          setText("");
          setDue("");
          await onAdded();
        }
      }}
    >
      <input value={text} placeholder="Add a to-do" aria-label="New to-do" onChange={(e) => setText(e.target.value)} />
      <input type="date" value={due} aria-label="Due (optional)" title="Due (optional)" onChange={(e) => setDue(e.target.value)} />
      <button className="btn small primary" disabled={busy || !text.trim()}>
        Add
      </button>
      <ErrorNote message={error} />
    </form>
  );
}

function TodoRow({
  t,
  today,
  onChange,
  move,
  first,
  last,
}: {
  t: Todo;
  today: string;
  onChange: () => Promise<void>;
  move?: (dir: -1 | 1) => Promise<void>;
  first?: boolean;
  last?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(t.text);
  const [due, setDue] = useState(t.due);
  const [notes, setNotes] = useState(t.notes);
  const { run, busy, error } = useAction();
  const overdue = !t.done && t.due !== "" && t.due < today;
  const save = async () => {
    if (await run(() => api.updateTodo(t.id, { text, due, notes }))) {
      setEditing(false);
      await onChange();
    }
  };

  return (
    <li className={t.done ? "done todo" : "todo"}>
      <div className="todo-main">
        <label>
          <input
            type="checkbox"
            checked={t.done}
            disabled={busy}
            onChange={async (e) => (await run(() => api.updateTodo(t.id, { done: e.target.checked }))) && onChange()}
          />
          <span>{t.text}</span>
        </label>
        {t.source === "suggested" && <Badge>suggested</Badge>}
        {t.due && !t.done && <Badge tone={overdue ? "bad" : t.due <= today ? "warn" : "neutral"}>{overdue ? `was due ${when(t.due, "", today)}` : `by ${when(t.due, "", today)}`}</Badge>}
        <span className="todo-actions">
          {move && (
            <>
              <button className="icon-btn" aria-label="Move up" disabled={busy || first} onClick={() => void move(-1)}>
                ↑
              </button>
              <button className="icon-btn" aria-label="Move down" disabled={busy || last} onClick={() => void move(1)}>
                ↓
              </button>
            </>
          )}
          <button className="icon-btn" aria-label={editing ? "Close" : "Edit and notes"} aria-expanded={editing} onClick={() => setEditing(!editing)}>
            {editing ? "×" : t.notes ? "✎ notes" : "✎"}
          </button>
        </span>
      </div>
      {editing && (
        <div className="subform">
          <div className="form-grid">
            <label className="field wide">
              To-do
              <input value={text} onChange={(e) => setText(e.target.value)} />
            </label>
            <label className="field">
              Due (optional)
              <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
            </label>
            <label className="field wide">
              Notes
              <textarea rows={4} value={notes} placeholder="Phone numbers, links, what you found" onChange={(e) => setNotes(e.target.value)} />
            </label>
          </div>
          <div className="row">
            <button className="btn small primary" disabled={busy} onClick={() => void save()}>
              Save
            </button>
            <button
              className="btn small ghost danger"
              disabled={busy}
              onClick={async () => confirm("Delete this to-do?") && (await run(() => api.deleteTodo(t.id))) && onChange()}
            >
              Delete
            </button>
          </div>
        </div>
      )}
      {!editing && t.notes && <p className="muted small prewrap todo-notes">{t.notes}</p>}
      <ErrorNote message={error} />
    </li>
  );
}
