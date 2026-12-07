import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, type SuggestedTodo, type Todo, type TodoHelp } from "../api";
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
        {todos.length === 0 && <p className="muted">Break it into steps: who to call, what to buy, what to book and by when. Or let the bot suggest some.</p>}
        <Suggest ideaId={idea.id} today={today} onAdded={page.reload} />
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
  const [helping, setHelping] = useState(false);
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
          {!t.done && (
            <button className="icon-btn" aria-label="Help with this" aria-expanded={helping} title="Help with this" onClick={() => setHelping(!helping)}>
              ✨
            </button>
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
      {helping && <HelpPanel t={t} today={today} onChange={onChange} onClose={() => setHelping(false)} />}
      {!editing && t.notes && <p className="muted small prewrap todo-notes">{t.notes}</p>}
      <ErrorNote message={error} />
    </li>
  );
}

// --- the bot's help (M23) ---

/** Steps the bot suggests for the idea, ticked by default; only the ticked ones are added. */
function Suggest({ ideaId, today, onAdded }: { ideaId: number; today: string; onAdded: () => Promise<void> }) {
  const [steps, setSteps] = useState<SuggestedTodo[] | null>(null);
  const [picked, setPicked] = useState<boolean[]>([]);
  const ask = useAction();
  const add = useAction();
  if (!steps) {
    return (
      <div className="row">
        <button
          className="btn small"
          disabled={ask.busy}
          onClick={async () => {
            const out = await ask.run(() => api.suggestTodos(ideaId));
            if (out) {
              setSteps(out.steps);
              setPicked(out.steps.map(() => true));
            }
          }}
        >
          {ask.busy ? "Thinking…" : "✨ Suggest steps"}
        </button>
        <ErrorNote message={ask.error} />
      </div>
    );
  }
  const chosen = steps.filter((_, i) => picked[i]);
  return (
    <div className="subform suggestions">
      <strong>Suggested steps</strong>
      {steps.length === 0 && <p className="muted">Nothing new to suggest: the list already covers it.</p>}
      <ul className="checklist">
        {steps.map((st, i) => (
          <li key={st.text}>
            <label>
              <input type="checkbox" checked={picked[i] ?? false} onChange={(e) => setPicked(picked.map((p, j) => (j === i ? e.target.checked : p)))} />
              <span>
                {st.text}
                {st.due && <span className="muted small"> · by {when(st.due, "", today)}</span>}
                {st.why && <span className="muted small"> · {st.why}</span>}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="row">
        <button
          className="btn small primary"
          disabled={add.busy || chosen.length === 0}
          onClick={async () => {
            const ok = await add.run(async () => {
              for (const st of chosen) await api.addTodo(ideaId, { text: st.text, due: st.due, source: "suggested" });
              return true;
            });
            if (ok) {
              setSteps(null);
              await onAdded();
            }
          }}
        >
          Add {chosen.length === 1 ? "this step" : `these ${chosen.length}`}
        </button>
        <button className="btn small ghost" onClick={() => setSteps(null)}>
          Never mind
        </button>
      </div>
      <ErrorNote message={add.error} />
    </div>
  );
}

/** Help as plain text, for keeping in the to-do's notes. */
export function helpAsNotes(h: TodoHelp): string {
  const parts = [h.summary];
  if (h.steps.length) parts.push(h.steps.map((s, i) => `${i + 1}. ${s}`).join("\n"));
  if (h.searches.length) parts.push(h.searches.map((s) => `${s.label}: ${s.url}`).join("\n"));
  if (h.draft.message) parts.push(`Message${h.draft.to ? ` to ${h.draft.to}` : ""}:\n${h.draft.message}`);
  return parts.filter(Boolean).join("\n\n");
}

function HelpPanel({ t, today, onChange, onClose }: { t: Todo; today: string; onChange: () => Promise<void>; onClose: () => void }) {
  const [help, setHelp] = useState<TodoHelp | null>(null);
  const [copied, setCopied] = useState(false);
  const ask = useAction();
  const save = useAction();
  const load = async () => {
    const out = await ask.run(() => api.todoHelp(t.id));
    if (out) setHelp(out);
  };
  useEffect(() => {
    void load();
    // Ask once when the panel opens; "Ask again" asks again.
  }, []);
  if (!help) {
    return (
      <div className="subform help">
        {ask.busy ? <p className="muted">Working out how to get this done…</p> : <ErrorNote message={ask.error} />}
        {!ask.busy && (
          <div className="row">
            <button className="btn small" onClick={() => void load()}>
              Try again
            </button>
            <button className="btn small ghost" onClick={onClose}>
              Close
            </button>
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="subform help">
      <p>{help.summary}</p>
      {help.steps.length > 0 && (
        <ol className="steps">
          {help.steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
      )}
      {help.searches.length > 0 && (
        <div className="row wrap">
          {help.searches.map((s) => (
            <a key={s.url} className="btn small" href={s.url} target="_blank" rel="noreferrer">
              {s.label} ↗
            </a>
          ))}
        </div>
      )}
      {help.draft.message && (
        <div className="draft-box">
          <span className="muted small">Message{help.draft.to && ` to ${help.draft.to}`}</span>
          <p className="prewrap">{help.draft.message}</p>
          <button
            className="btn small"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(help.draft.message);
                setCopied(true);
              } catch {
                setCopied(false);
              }
            }}
          >
            {copied ? "Copied ✓" : "Copy"}
          </button>
        </div>
      )}
      <div className="row wrap">
        {help.weekend && help.weekend !== t.due && (
          <button
            className="btn small primary"
            disabled={save.busy}
            onClick={async () => (await save.run(() => api.updateTodo(t.id, { due: help.weekend }))) && onChange()}
          >
            Put it on {when(help.weekend, "", today)} (free)
          </button>
        )}
        <button
          className="btn small"
          disabled={save.busy}
          onClick={async () => {
            const notes = [t.notes, helpAsNotes(help)].filter(Boolean).join("\n\n");
            if (await save.run(() => api.updateTodo(t.id, { notes }))) {
              onClose();
              await onChange();
            }
          }}
        >
          Keep in notes
        </button>
        <button className="btn small ghost" disabled={ask.busy} onClick={() => void load()}>
          {ask.busy ? "Thinking…" : "Ask again"}
        </button>
        <button className="btn small ghost" onClick={onClose}>
          Close
        </button>
      </div>
      <ErrorNote message={save.error || ask.error} />
    </div>
  );
}
