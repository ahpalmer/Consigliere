// Typed client for the Go API (internal/web/api.go). Shapes mirror the JSON there.

export type Stage = "active" | "waiting" | "completed";

export interface Step {
  key: string;
  label: string;
  doneAt: string | null;
}

export interface Pursuit {
  id: number;
  ref: string;
  itemId: number | null;
  company: string;
  title: string;
  url: string;
  stage: Stage;
  outcome: string;
  stageReached: string;
  notes: string;
  activatedAt: string;
  appliedAt: string | null;
  interviewAt: string | null;
  followUpAt: string | null;
  ghostCheckAt: string | null;
  completedAt: string | null;
  fit: number | null;
  tier: string;
  steps: Step[];
  nextStep: string;
  followUpDue: boolean;
  ghostCheckDue: boolean;
}

export interface Todo {
  kind: "interview" | "thanks" | "followup" | "ghost" | "next";
  pursuit: Pursuit;
  label: string;
  prepDone: boolean;
}

export interface Summary {
  counts: Record<Stage, number>;
  softCap: number;
  paused: boolean;
  todos: Todo[];
  funnel: { applied: number; interviewed: number; offers: number };
  outcomes: Record<string, number>;
}

export type DraftKind = "kit" | "cover" | "prep" | "thanks";

/** A drafted answer to an application question (why this company, cover letter). */
export interface Answer {
  label: string;
  text: string;
}

export interface Draft {
  id: number;
  pursuitId: number | null;
  itemId: number | null;
  kind: DraftKind;
  title: string;
  status: "pending" | "ready" | "failed";
  text: string;
  error: string;
  fileName: string;
  answers: Answer[];
  createdAt: string;
  finishedAt: string | null;
}

export interface PursuitEvent {
  at: string;
  kind: string;
  detail: string;
}

export interface Person {
  name: string;
  position: string;
  company: string;
  connectedOn: string;
  url: string;
}

/** A page for the owner to open in their own browser; the bot never fetches it. */
export interface SearchLink {
  label: string;
  url: string;
}

/** Who the owner knows at the company, from their LinkedIn export in the data pack. */
export interface People {
  haveExport: boolean;
  known: Person[];
  similar: Person[];
  groups: string[];
  searches: SearchLink[];
  problems: string[];
}

export interface PursuitDetail {
  pursuit: Pursuit;
  events: PursuitEvent[];
  drafts: Draft[];
  outcomes: string[];
  people: People | null;
  research: SearchLink[];
}

export interface Option {
  id: number;
  company: string;
  title: string;
  locations: string;
  url: string;
  source: string;
  comp: string;
  postedAt: string | null;
  firstSeenAt: string;
  tier: string;
  category: string;
  fit: number | null;
  rankScore: number;
  priority: "high" | "normal" | "low";
  summary: string;
  reasons: string[];
  gaps: string[];
  feedback: number | null;
  sent: boolean;
  pursuit: { id: number; ref: string; stage: Stage } | null;
  /** The listed pay against what you make now; null when none is listed or there's no current package. */
  pay: PostingPay | null;
  /** How fit is made up. rankScore is fitParts.fit plus any priority-company adjustment. */
  fitParts: FitParts;
}

export interface FitParts {
  /** The model's resume match; null until scored. */
  resume: number | null;
  location: number;
  /** Null when there's no current package to compare pay with. */
  pay: number | null;
  /** False when the posting lists no pay and pay is the stand-in score. */
  payListed: boolean;
  fit: number;
}

/** What you make now: base, and total yearly pay (bonus, match, stock, health, perks). */
export interface PayNow {
  base: number;
  total: number;
}

/** A posting's listed range (usually base) against pay now: listed minus now, [low, high]. */
export interface PostingPay {
  verdict: "above" | "overlaps" | "below";
  vsBase: [number, number];
  vsTotal: [number, number];
  now: PayNow;
}

export type PayFilter = "" | "listed" | "reach" | "beats";

export interface OptionsPage {
  options: Option[];
  total: number;
  tiers: string[];
  categories: string[];
  unscored: number;
  defaultMinScore: number;
  payNow: PayNow | null;
}

/** An option to act on: high ones to make active, medium ones with a prepared application. */
export interface Suggestion extends Option {
  applyUrl: string;
  kit: Draft | null;
}

/** A standard application-form answer (name, email, work authorization). */
export interface ApplicantField {
  label: string;
  value: string;
}

export interface SuggestionsPage {
  high: Suggestion[];
  medium: Suggestion[];
  applicant: ApplicantField[];
  highMinScore: number;
  mediumMinScore: number;
}

export interface Status {
  paused: boolean;
  startedAt: string;
  scoring: { running: boolean; pending: number };
  usage: { model: string; calls: number; inputTokens: number; outputTokens: number; cachedTokens: number }[];
  sources: {
    name: string;
    ats: string;
    board: string;
    priority: string;
    lastRun: string | null;
    fetched: number;
    new: number;
    error: string;
  }[];
}

/** A Claude Code session on the dev box: a terminal in one repo, reachable from the Claude app. */
export interface CodeSession {
  name: string;
  repo: string;
  startedAt: string;
}

export interface CodeRepo {
  name: string;
  sessions: CodeSession[];
  /** A session asked for while the dev box was asleep, opened once it's up. */
  waiting: "" | "continue" | "new";
  error: string;
  /** From the dev box's clone while it's up (known); empty while it sleeps. */
  known: boolean;
  branch: string;
  changes: number;
  ahead: number | null;
  behind: number | null;
  lastCommit: { subject: string; at: string } | null;
  /** Open pull requests; null when GitHub didn't answer. */
  prs: { number: number; title: string; url: string; branch: string; draft: boolean }[] | null;
}

/** A repo's plan (M20), read by the dev box; stale while it sleeps. */
export interface CodePlan {
  repo: string;
  path: string;
  branch: string;
  asOf: string | null;
  readAt: string;
  stale: boolean;
  found: boolean;
  milestones: {
    id: string;
    title: string;
    status: string;
    open: boolean;
    details: string;
    onBranches: { branch: string; status: string; new: boolean }[];
  }[];
  text: string;
  branches: string[];
}

export type DevBoxState = "running" | "booting" | "starting" | "asleep" | "stopping" | "deallocating" | "unknown";

export interface CodeStatus {
  enabled: boolean;
  vm: DevBoxState;
  vmError: string;
  repos: CodeRepo[];
}

/** One row of a package in an offer comparison: whole dollars per year, and the total. */
export interface CompLine {
  label: string;
  amounts: number[];
  total: number;
  note: string;
}

export interface CompColumn {
  lines: CompLine[];
  totals: number[];
  total: number;
  /** Private equity: paper value, never counted in totals. */
  private: CompLine[];
}

export interface Forfeit {
  label: string;
  amount: number;
  note: string;
  private: boolean;
}

export interface Comparison {
  start: string;
  years: number;
  current: CompColumn;
  incoming: CompColumn;
  difference: number[];
  differenceTotal: number;
  forfeited: Forfeit[];
  questions: string[];
  assumptions: string[];
  warnings: string[];
  notes: string[];
}

/** An offer pasted in on a pursuit: the text, the package read from it (YAML), and how it compares. */
export interface Offer {
  id: number;
  pursuitId: number;
  text: string;
  package: string;
  company: string;
  createdAt: string;
  updatedAt: string;
  comparison: Comparison | null;
  error: string;
}

export class SignInRequired extends Error {
  constructor() {
    super("Sign in required");
  }
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method, headers: {} as Record<string, string>, credentials: "same-origin" };
  // Every write sends JSON, even without a body: the server refuses anything else (no cross-site forms).
  if (method !== "GET") {
    (init.headers as Record<string, string>)["Content-Type"] = "application/json";
    init.body = JSON.stringify(body ?? {});
  }
  const res = await fetch(path, init);
  if (res.status === 401 && path !== "/api/login") {
    throw new SignInRequired();
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    throw new ApiError(data.error ?? `Request failed (${res.status})`, res.status);
  }
  return data as T;
}

const get = <T>(path: string) => request<T>("GET", path);
const send = <T>(method: string, path: string, body?: unknown) => request<T>(method, path, body);

// --- Adventures (M13) ---

export type Cost = "" | "$" | "$$" | "$$$" | "$$$$";

export interface Idea {
  id: number;
  title: string;
  description: string;
  place: string;
  cost: Cost;
  duration: string;
  tags: string[];
  source: "manual" | "generated";
  favorite: boolean;
  createdAt: string;
  /** Times done, and the average stars they got (0 when never rated). */
  done: number;
  avgRating: number;
  /** Its to-do list (M22): how many, and how many are still open. */
  todos: number;
  openTodos: number;
}

/** One step toward an idea (M22). */
export interface Todo {
  id: number;
  ideaId: number;
  text: string;
  notes: string;
  /** YYYY-MM-DD, or "". */
  due: string;
  done: boolean;
  position: number;
  source: "manual" | "suggested";
  createdAt: string;
  doneAt: string | null;
}

/** A step the bot suggests for an idea (M23); nothing's saved until it's added. */
export interface SuggestedTodo {
  text: string;
  due: string;
  why: string;
}

/** The bot's help with one to-do (M23). */
export interface TodoHelp {
  summary: string;
  steps: string[];
  searches: { label: string; kind: "web" | "maps" | "marketplace" | "youtube"; query: string; url: string }[];
  draft: { to: string; message: string };
  /** A free weekend's Saturday, for a to-do that needs a date, or "". */
  weekend: string;
}

export type TodoInput = Partial<Pick<Todo, "text" | "notes" | "due" | "done">>;

export type IdeaInput = Pick<Idea, "title" | "description" | "place" | "cost" | "duration" | "tags"> & { favorite?: boolean; source?: string };

export interface Adventure {
  id: number;
  ideaId: number | null;
  title: string;
  place: string;
  notes: string;
  /** YYYY-MM-DD, the owner's day. */
  date: string;
  /** HH:MM, or "". */
  time: string;
  prepNote: string;
  prepDue: string;
  status: "planned" | "done" | "skipped";
  rating: number | null;
  review: string;
  createdAt: string;
  completedAt: string | null;
}

/** One occurrence of a calendar event on a weekend (M21). */
export interface CalEvent {
  calendar: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  /** Marked "free" in the calendar: shown, but the weekend still counts as free. */
  free: boolean;
  /** The weekend days it's on, YYYY-MM-DD. */
  days: string[];
}

export type WeekendState = "free" | "partly" | "booked";

export interface Weekend {
  saturday: string;
  sunday: string;
  events: CalEvent[];
  adventures: Adventure[];
  state: WeekendState;
}

export interface WeekendView {
  today: string;
  calendars: string[];
  errors: { calendar: string; message: string }[];
  weekends: Weekend[];
}

export type AdventureInput = Pick<Adventure, "title" | "place" | "notes" | "date" | "time" | "prepNote" | "prepDue"> & { ideaId?: number | null };

export const api = {
  session: () => get<{ signInRequired: boolean; signedIn: boolean; code?: boolean; adventures?: boolean }>("/api/session"),
  login: (token: string) => send<{ signedIn: boolean }>("POST", "/api/login", { token }),
  logout: () => send<{ signedIn: boolean }>("POST", "/api/logout"),

  summary: () => get<Summary>("/api/summary"),
  status: () => get<Status>("/api/status"),
  pause: () => send<{ paused: boolean }>("POST", "/api/pause"),
  resume: () => send<{ paused: boolean }>("POST", "/api/resume"),

  pursuits: (stage: Stage) => get<Pursuit[]>(`/api/pursuits?stage=${stage}`),
  pursuit: (id: number) => get<PursuitDetail>(`/api/pursuits/${id}`),
  activateItem: (itemId: number) =>
    send<{ pursuit: Pursuit; created: boolean; warning: string }>("POST", "/api/pursuits", { itemId }),
  activateManual: (url: string, company: string, title: string) =>
    send<{ pursuit: Pursuit; created: boolean; warning: string }>("POST", "/api/pursuits", { url, company, title }),
  setStep: (id: number, step: string, done: boolean) =>
    send<Pursuit>(done ? "PUT" : "DELETE", `/api/pursuits/${id}/steps/${encodeURIComponent(step)}`),
  applied: (id: number) => send<Pursuit>("POST", `/api/pursuits/${id}/applied`),
  followedUp: (id: number) => send<Pursuit>("POST", `/api/pursuits/${id}/followed-up`),
  keepWaiting: (id: number) => send<Pursuit>("POST", `/api/pursuits/${id}/keep-waiting`),
  reopen: (id: number) => send<Pursuit>("POST", `/api/pursuits/${id}/reopen`),
  interview: (id: number, at: string, note: string) =>
    send<Pursuit>("POST", `/api/pursuits/${id}/interview`, { at, note }),
  complete: (id: number, outcome: string, note: string) =>
    send<Pursuit>("POST", `/api/pursuits/${id}/complete`, { outcome, note }),
  addNote: (id: number, text: string) => send<Pursuit>("POST", `/api/pursuits/${id}/notes`, { text }),
  startDraft: (id: number, kind: DraftKind, notes: string) =>
    send<Draft>("POST", `/api/pursuits/${id}/drafts`, { kind, notes }),

  offers: (pursuitId: number) => get<{ offers: Offer[]; current: boolean; currentError: string }>(`/api/pursuits/${pursuitId}/offers`),
  addOffer: (pursuitId: number, text: string) => send<Offer>("POST", `/api/pursuits/${pursuitId}/offers`, { text }),
  updateOffer: (id: number, pkg: string) => send<Offer>("PUT", `/api/offers/${id}`, { package: pkg }),
  deleteOffer: (id: number) => send<{ deleted: boolean }>("DELETE", `/api/offers/${id}`),

  draft: (id: number) => get<Draft>(`/api/drafts/${id}`),
  draftFileUrl: (id: number) => `/api/drafts/${id}/file`,

  options: (q: { q?: string; tier?: string; category?: string; minScore?: number; pay?: PayFilter }) => {
    const params = new URLSearchParams();
    if (q.pay) params.set("pay", q.pay);
    if (q.q) params.set("q", q.q);
    if (q.tier) params.set("tier", q.tier);
    if (q.category) params.set("category", q.category);
    if (q.minScore !== undefined) params.set("minScore", String(q.minScore));
    return get<OptionsPage>(`/api/options?${params}`);
  },
  item: (id: number) =>
    get<{ item: Option; description: string; pastedAt: string | null; drafts: Draft[]; research: SearchLink[] }>(`/api/items/${id}`),
  /** Puts the full posting in place of what the source gave, and re-scores the job with it. */
  pastePosting: (id: number, text: string) => send<{ rescored: boolean }>("POST", `/api/items/${id}/posting`, { text }),
  feedback: (id: number, value: 1 | -1) => send<{ feedback: number }>("PUT", `/api/items/${id}/feedback`, { value }),
  coverLetter: (itemId: number, instructions: string) => send<Draft>("POST", `/api/items/${itemId}/cover`, { instructions }),

  suggestions: () => get<SuggestionsPage>("/api/suggestions"),
  prepareKit: (itemId: number) => send<Draft>("POST", `/api/items/${itemId}/kit`),
  appliedItem: (itemId: number) => send<Pursuit>("POST", `/api/items/${itemId}/applied`),

  adventures: () => get<{ today: string; upcoming: Adventure[]; history: Adventure[] }>("/api/adventures"),
  planAdventure: (a: AdventureInput) => send<Adventure>("POST", "/api/adventures", a),
  updateAdventure: (id: number, a: AdventureInput) => send<Adventure>("PUT", `/api/adventures/${id}`, a),
  rateAdventure: (id: number, rating: number, review: string) => send<Adventure>("POST", `/api/adventures/${id}/rate`, { rating, review }),
  skipAdventure: (id: number) => send<Adventure>("POST", `/api/adventures/${id}/skip`, {}),
  deleteAdventure: (id: number) => send<{ deleted: boolean }>("DELETE", `/api/adventures/${id}`),
  ideas: (q: string, favorites: boolean) =>
    get<{ ideas: Idea[] }>(`/api/adventures/ideas?${new URLSearchParams({ q, favorites: favorites ? "1" : "" })}`),
  addIdea: (i: IdeaInput) => send<Idea>("POST", "/api/adventures/ideas", i),
  updateIdea: (id: number, i: IdeaInput) => send<Idea>("PUT", `/api/adventures/ideas/${id}`, i),
  favoriteIdea: (id: number, favorite: boolean) => send<Idea>("POST", `/api/adventures/ideas/${id}/favorite`, { favorite }),
  archiveIdea: (id: number) => send<{ archived: boolean }>("DELETE", `/api/adventures/ideas/${id}`),
  idea: (id: number) => get<{ today: string; idea: Idea; todos: Todo[]; adventures: Adventure[] }>(`/api/adventures/ideas/${id}`),
  suggestTodos: (ideaId: number) => send<{ steps: SuggestedTodo[] }>("POST", `/api/adventures/ideas/${ideaId}/todos/suggest`, {}),
  todoHelp: (id: number) => send<TodoHelp>("POST", `/api/adventures/todos/${id}/help`, {}),
  addTodo: (ideaId: number, t: { text: string; notes?: string; due?: string; source?: "manual" | "suggested" }) => send<Todo>("POST", `/api/adventures/ideas/${ideaId}/todos`, t),
  updateTodo: (id: number, t: TodoInput) => send<Todo>("PUT", `/api/adventures/todos/${id}`, t),
  deleteTodo: (id: number) => send<{ deleted: boolean }>("DELETE", `/api/adventures/todos/${id}`),
  orderTodos: (ideaId: number, ids: number[]) => send<{ todos: Todo[] }>("POST", `/api/adventures/ideas/${ideaId}/todos/order`, { ids }),
  weekends: (weeks = 13) => get<WeekendView>(`/api/adventures/weekends?weeks=${weeks}`),
  generateIdeas: (constraints: string) => send<{ ideas: IdeaInput[] }>("POST", "/api/adventures/generate", { constraints }),

  code: () => get<CodeStatus>("/api/code"),
  startCodeSession: (repo: string, mode: "continue" | "new") =>
    send<{ session: string; waking: boolean }>("POST", `/api/code/repos/${encodeURIComponent(repo)}/sessions`, { mode }),
  codePlan: (repo: string) => get<CodePlan>(`/api/code/repos/${encodeURIComponent(repo)}/plan`),
  codeSessionTurn: (name: string) =>
    get<{ seq: number; kind: "" | "prompt" | "waiting" | "reply"; at: string; text: string }>(`/api/code/sessions/${encodeURIComponent(name)}/turn`),
  sayToCodeSession: (name: string, text: string) => send<{ sent: string }>("POST", `/api/code/sessions/${encodeURIComponent(name)}/say`, { text }),
  stopCodeSession: (name: string) => send<{ stopped: boolean }>("DELETE", `/api/code/sessions/${encodeURIComponent(name)}`),
};
