import { Link } from "react-router-dom";
import { api, type CalEvent, type Weekend, type WeekendView } from "../api";
import { ErrorNote } from "../components";
import { useLoad } from "../hooks";

// The weekend calendar (M21): the next three months with the weekdays dimmed and the weekends large, each marked
// free, partly taken or booked from both calendars and the planned adventures, so free weekends can be counted at a
// glance. A free weekend links to planning one on it.

const DAY = 86_400_000;
const toDay = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const toIso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export interface Cell {
  date: string;
  day: number;
  inMonth: boolean;
  weekend: boolean;
  past: boolean;
  /** The weekend this Saturday or Sunday belongs to, when it's in the range shown. */
  info?: Weekend;
  /** That day's events, and adventures planned on it. */
  events: CalEvent[];
  adventures: string[];
}

export interface Month {
  key: string;
  label: string;
  weeks: Cell[][];
}

/** Months from today's through the last weekend's, Monday first, each day knowing its weekend. */
export function monthGrid(view: Pick<WeekendView, "today" | "weekends">): Month[] {
  const byDay = new Map<string, Weekend>();
  for (const w of view.weekends) {
    byDay.set(w.saturday, w);
    byDay.set(w.sunday, w);
  }
  const last = view.weekends.at(-1)?.sunday ?? view.today;
  const months: Month[] = [];
  let y = +view.today.slice(0, 4);
  let m = +view.today.slice(5, 7) - 1;
  while (Date.UTC(y, m, 1) <= toDay(last)) {
    const first = Date.UTC(y, m, 1);
    const offset = (new Date(first).getUTCDay() + 6) % 7; // Monday = 0
    let day = first - offset * DAY;
    const weeks: Cell[][] = [];
    while (weeks.length === 0 || new Date(day).getUTCMonth() === m) {
      const week: Cell[] = [];
      for (let i = 0; i < 7; i++, day += DAY) {
        const date = toIso(day);
        const info = byDay.get(date);
        week.push({
          date,
          day: new Date(day).getUTCDate(),
          inMonth: new Date(day).getUTCMonth() === m,
          weekend: i >= 5,
          past: date < view.today,
          info,
          events: info?.events.filter((e) => e.days.includes(date)) ?? [],
          adventures: info?.adventures.filter((a) => a.date === date).map((a) => a.title) ?? [],
        });
      }
      weeks.push(week);
    }
    months.push({
      key: `${y}-${m}`,
      label: new Date(first).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" }),
      weeks,
    });
    m++;
    if (m === 12) {
      m = 0;
      y++;
    }
  }
  return months;
}

/** Free and partly-free weekends still ahead (this one counts until Sunday's over). */
export function countWeekends(view: Pick<WeekendView, "today" | "weekends">) {
  const ahead = view.weekends.filter((w) => w.sunday >= view.today);
  return {
    free: ahead.filter((w) => w.state === "free").length,
    partly: ahead.filter((w) => w.state === "partly").length,
    total: ahead.length,
  };
}

function time(e: CalEvent): string {
  if (e.allDay) return "";
  const d = new Date(e.start);
  const h = d.getHours();
  const m = d.getMinutes();
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""}${h < 12 ? "a" : "p"} `;
}

const stateLabel = { free: "Free", partly: "Something on", booked: "Booked" };

function DayCell({ c }: { c: Cell }) {
  if (!c.weekend) {
    return <div className={`cal-day weekday${c.inMonth ? "" : " out"}${c.past ? " past" : ""}`}>{c.day}</div>;
  }
  const state = c.info?.state;
  const cls = `cal-day weekend${c.inMonth ? "" : " out"}${c.past ? " past" : ""}${state ? ` ${state}` : ""}`;
  const body = (
    <>
      <span className="cal-date">{c.day}</span>
      {c.adventures.map((t) => (
        <span key={t} className="cal-item adventure">
          ✨ {t}
        </span>
      ))}
      {c.events.map((e, i) => (
        <span key={`${e.title}-${i}`} className={`cal-item${e.free ? " free" : ""}`} title={`${e.calendar}: ${e.title}`}>
          {time(e)}
          {e.title}
        </span>
      ))}
    </>
  );
  if (state === "free" && !c.past && c.inMonth) {
    return (
      <Link className={cls} to={`/adventures?date=${c.date}`} aria-label={`${c.date}: free. Plan something`}>
        {body}
      </Link>
    );
  }
  return (
    <div className={cls} aria-label={state ? `${c.date}: ${stateLabel[state]}` : undefined}>
      {body}
    </div>
  );
}

/** `refresh` changes when the planned adventures do, so they show up on their weekend. */
export function WeekendCalendar({ refresh }: { refresh: string }) {
  const load = useLoad(() => api.weekends(13), [refresh]);
  const view = load.data;
  if (!view) return <ErrorNote message={load.error} />;
  const counts = countWeekends(view);
  const months = monthGrid(view);
  return (
    <section className="panel weekend-cal" aria-label="Weekend calendar">
      <div className="row wrap">
        <h2 className="grow">
          <span className="cal-count">{counts.free}</span> free weekend{counts.free === 1 ? "" : "s"} in the next 3 months
        </h2>
        <span className="muted small">
          {counts.partly > 0 && `${counts.partly} more with something on · `}
          {view.calendars.length > 0 ? `From ${view.calendars.join(" and ")}'s calendars` : "No calendars connected yet"}
        </span>
      </div>
      {view.errors.map((e) => (
        <p key={e.calendar} className="banner warn">
          Couldn't read {e.calendar}'s calendar: {e.message}
        </p>
      ))}
      <div className="cal-legend muted small">
        <span className="cal-key free" /> free <span className="cal-key partly" /> something on <span className="cal-key booked" /> booked
      </div>
      <div className="cal-months">
        {months.map((mo) => (
          <div key={mo.key} className="cal-month">
            <h3>{mo.label}</h3>
            <div className="cal-grid">
              {["M", "T", "W", "T", "F", "Sat", "Sun"].map((d, i) => (
                <div key={i} className={i >= 5 ? "cal-head weekend" : "cal-head"}>
                  {d}
                </div>
              ))}
              {mo.weeks.flat().map((c) => (
                <DayCell key={c.date} c={c} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
