package adventures

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/ahpalmer/consigliere/internal/clock"
	"github.com/teambition/rrule-go"
)

// Calendars reads the owner's calendars (M21) from their secret iCal addresses, for the weekend calendar on the
// Adventures page. Feeds are kept in memory for a few minutes and never written anywhere; only events that touch a
// Saturday or Sunday are handed out, with their title and time and nothing else.
type Calendars struct {
	// Name ("Andrew") → the calendar's secret address in iCal format (Google Calendar: Settings → the calendar →
	// Integrate calendar). From secrets: Adventures:Calendars:<name>.
	URLs     map[string]string
	HTTP     *http.Client
	Clock    clock.Clock
	Location *time.Location

	mu    sync.Mutex
	cache map[string]feed
}

type feed struct {
	at     time.Time
	events []vevent
	err    error
}

// refreshEvery is how long a feed is reused. Google itself only updates the secret address every few hours.
const refreshEvery = 15 * time.Minute

// maxFeed bounds a calendar download; years of history fit in a few MB.
const maxFeed = 20 << 20

// CalEvent is one occurrence of an event on a weekend day.
type CalEvent struct {
	Calendar string    `json:"calendar"`
	Title    string    `json:"title"`
	Start    time.Time `json:"start"`
	End      time.Time `json:"end"`
	AllDay   bool      `json:"allDay"`
	// Marked "free" in the calendar (Google: "Show as available"); shown, but doesn't make the weekend busy.
	Free bool `json:"free"`
	// The weekend days it falls on, YYYY-MM-DD.
	Days []string `json:"days"`
}

// Weekend is one Saturday and Sunday.
type Weekend struct {
	Saturday   string       `json:"saturday"`
	Sunday     string       `json:"sunday"`
	Events     []CalEvent   `json:"events"`
	Adventures []*Adventure `json:"adventures"`
	// free: nothing on. partly: only events with a time (a lunch, a game). booked: an all-day or multi-day event, or a
	// planned adventure.
	State string `json:"state"`
}

// CalendarError is a calendar that couldn't be read; the rest still show.
type CalendarError struct {
	Calendar string `json:"calendar"`
	Message  string `json:"message"`
}

// WeekendView is the weekends from a Saturday on, for the page.
type WeekendView struct {
	Today     string          `json:"today"`
	Calendars []string        `json:"calendars"`
	Errors    []CalendarError `json:"errors"`
	Weekends  []Weekend       `json:"weekends"`
}

func (c *Calendars) Names() []string {
	names := make([]string, 0, len(c.URLs))
	for n, u := range c.URLs {
		if strings.TrimSpace(u) != "" {
			names = append(names, n)
		}
	}
	sort.Strings(names)
	return names
}

// Weekends lists `weeks` weekends starting with the one `from` (a date in the owner's time zone) falls in or comes before,
// with each calendar's events and the planned adventures on them.
func (c *Calendars) Weekends(ctx context.Context, s *Store, from string, weeks int) (*WeekendView, error) {
	loc := c.Location
	start, err := time.ParseInLocation(time.DateOnly, from, loc)
	if err != nil {
		return nil, invalid("from is a date, YYYY-MM-DD")
	}
	if weeks <= 0 || weeks > 60 {
		return nil, invalid("weeks is 1 to 60")
	}
	// A Sunday belongs to the Saturday before it; a weekday looks ahead to the coming Saturday.
	if start.Weekday() == time.Sunday {
		start = start.AddDate(0, 0, -1)
	}
	for start.Weekday() != time.Saturday {
		start = start.AddDate(0, 0, 1)
	}
	end := start.AddDate(0, 0, 7*weeks)

	view := &WeekendView{Today: s.Today(), Calendars: c.Names(), Errors: []CalendarError{}, Weekends: []Weekend{}}
	byDay := map[string]int{} // weekend day → index in view.Weekends
	for d := start; d.Before(end); d = d.AddDate(0, 0, 7) {
		sat, sun := d.Format(time.DateOnly), d.AddDate(0, 0, 1).Format(time.DateOnly)
		byDay[sat], byDay[sun] = len(view.Weekends), len(view.Weekends)
		view.Weekends = append(view.Weekends, Weekend{Saturday: sat, Sunday: sun, Events: []CalEvent{}, Adventures: []*Adventure{}})
	}

	for _, name := range view.Calendars {
		events, err := c.load(ctx, name)
		if err != nil {
			view.Errors = append(view.Errors, CalendarError{Calendar: name, Message: err.Error()})
			continue
		}
		for _, occ := range expand(events, start, end, loc) {
			days := weekendDays(occ, loc)
			if len(days) == 0 {
				continue
			}
			occ.Calendar, occ.Days = name, days
			seen := map[int]bool{}
			for _, d := range days {
				if i, ok := byDay[d]; ok && !seen[i] {
					seen[i] = true
					view.Weekends[i].Events = append(view.Weekends[i].Events, occ)
				}
			}
		}
	}

	planned, err := s.list(ctx, `"Status" = 'planned' AND "Date" >= ? AND "Date" < ? ORDER BY "Date", "Time"`,
		start.Format(time.DateOnly), end.Format(time.DateOnly))
	if err != nil {
		return nil, err
	}
	for _, a := range planned {
		if i, ok := byDay[a.Date]; ok {
			view.Weekends[i].Adventures = append(view.Weekends[i].Adventures, a)
		}
	}

	for i := range view.Weekends {
		w := &view.Weekends[i]
		sort.SliceStable(w.Events, func(a, b int) bool { return w.Events[a].Start.Before(w.Events[b].Start) })
		w.State = "free"
		if len(w.Adventures) > 0 {
			w.State = "booked"
		}
		for _, e := range w.Events {
			switch {
			case e.Free:
			case e.AllDay || e.End.Sub(e.Start) >= 20*time.Hour:
				w.State = "booked"
			case w.State == "free":
				w.State = "partly"
			}
		}
	}
	return view, nil
}

// FreeWeekends lists the Saturdays of the next `weeks` weekends with nothing on, from today: for the planner's
// suggestions (M23).
func (c *Calendars) FreeWeekends(ctx context.Context, s *Store, weeks int) ([]string, error) {
	view, err := c.Weekends(ctx, s, s.Today(), weeks)
	if err != nil {
		return nil, err
	}
	var free []string
	for _, w := range view.Weekends {
		if w.State == "free" && w.Sunday >= view.Today {
			free = append(free, w.Saturday)
		}
	}
	return free, nil
}

// weekendDays are the Saturdays and Sundays an occurrence covers, in the owner's time zone.
func weekendDays(e CalEvent, loc *time.Location) []string {
	start, end := e.Start.In(loc), e.End.In(loc)
	if !end.After(start) {
		end = start.Add(time.Minute)
	}
	var days []string
	day := time.Date(start.Year(), start.Month(), start.Day(), 0, 0, 0, 0, loc)
	for ; day.Before(end) && len(days) < 62; day = day.AddDate(0, 0, 1) {
		if wd := day.Weekday(); wd == time.Saturday || wd == time.Sunday {
			days = append(days, day.Format(time.DateOnly))
		}
	}
	return days
}

func (c *Calendars) load(ctx context.Context, name string) ([]vevent, error) {
	c.mu.Lock()
	cached, ok := c.cache[name]
	c.mu.Unlock()
	now := c.Clock.Now()
	if ok && now.Sub(cached.at) < refreshEvery {
		return cached.events, cached.err
	}
	events, err := c.fetch(ctx, c.URLs[name])
	if err != nil && ok && cached.err == nil && now.Sub(cached.at) < 6*time.Hour {
		return cached.events, nil // a hiccup at Google: the last good copy is close enough
	}
	c.mu.Lock()
	if c.cache == nil {
		c.cache = map[string]feed{}
	}
	c.cache[name] = feed{at: now, events: events, err: err}
	c.mu.Unlock()
	return events, err
}

func (c *Calendars) fetch(ctx context.Context, url string) ([]vevent, error) {
	url = strings.TrimSpace(url)
	if rest, ok := strings.CutPrefix(url, "webcal://"); ok {
		url = "https://" + rest
	}
	if !strings.HasPrefix(url, "https://") {
		return nil, errors.New("the address should start with https:// (the calendar's secret address in iCal format)")
	}
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, errors.New("the address isn't a valid URL")
	}
	client := c.HTTP
	if client == nil {
		client = http.DefaultClient
	}
	resp, err := client.Do(req)
	if err != nil {
		// Never echo the URL: it's the secret.
		return nil, errors.New("couldn't reach the calendar")
	}
	defer resp.Body.Close()
	switch {
	case resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusForbidden || resp.StatusCode == http.StatusUnauthorized:
		return nil, fmt.Errorf("the calendar refused the address (%d): it may have been reset; copy the new secret address", resp.StatusCode)
	case resp.StatusCode != http.StatusOK:
		return nil, fmt.Errorf("the calendar answered %d", resp.StatusCode)
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxFeed+1))
	if err != nil {
		return nil, errors.New("couldn't read the calendar")
	}
	if len(raw) > maxFeed {
		return nil, errors.New("the calendar is too big to read")
	}
	events, err := parseICS(string(raw), c.Location)
	if err != nil {
		return nil, err
	}
	return events, nil
}

// --- iCalendar (RFC 5545), just what a calendar view needs ---

type vevent struct {
	uid, title   string
	start, end   time.Time
	allDay, free bool
	cancelled    bool
	rule         string
	exdates      []time.Time
	recurrenceID time.Time // set on a changed occurrence of a recurring event
	hasDuration  bool
	duration     time.Duration
	durationDays int
}

type icsProp struct {
	name, value string
	params      map[string]string
}

func unfold(text string) []string {
	text = strings.ReplaceAll(text, "\r\n", "\n")
	var lines []string
	for _, l := range strings.Split(text, "\n") {
		if (strings.HasPrefix(l, " ") || strings.HasPrefix(l, "\t")) && len(lines) > 0 {
			lines[len(lines)-1] += l[1:]
			continue
		}
		lines = append(lines, l)
	}
	return lines
}

func parseProp(line string) (icsProp, bool) {
	// The value starts at the first colon that isn't inside a quoted parameter.
	inQuote, colon := false, -1
	for i, r := range line {
		if r == '"' {
			inQuote = !inQuote
		} else if r == ':' && !inQuote {
			colon = i
			break
		}
	}
	if colon < 0 {
		return icsProp{}, false
	}
	head := strings.Split(line[:colon], ";")
	p := icsProp{name: strings.ToUpper(head[0]), value: line[colon+1:], params: map[string]string{}}
	for _, kv := range head[1:] {
		k, v, _ := strings.Cut(kv, "=")
		p.params[strings.ToUpper(k)] = strings.Trim(v, `"`)
	}
	return p, true
}

func unescape(s string) string {
	r := strings.NewReplacer(`\n`, " ", `\N`, " ", `\,`, ",", `\;`, ";", `\\`, `\`)
	return strings.TrimSpace(r.Replace(s))
}

// icsTime reads a DATE or DATE-TIME. All-day dates and floating times are the owner's.
func icsTime(p icsProp, loc *time.Location) (time.Time, bool, error) {
	v := strings.TrimSpace(p.value)
	if p.params["VALUE"] == "DATE" || len(v) == 8 {
		t, err := time.ParseInLocation("20060102", v, loc)
		return t, true, err
	}
	if strings.HasSuffix(v, "Z") {
		t, err := time.Parse("20060102T150405Z", v)
		return t, false, err
	}
	in := loc
	if tz := p.params["TZID"]; tz != "" {
		if l, err := time.LoadLocation(tz); err == nil {
			in = l
		}
	}
	t, err := time.ParseInLocation("20060102T150405", v, in)
	return t, false, err
}

func icsDuration(v string) (time.Duration, int, error) {
	v = strings.TrimPrefix(strings.TrimPrefix(v, "+"), "P")
	var d time.Duration
	days, inTime, num := 0, false, ""
	for _, r := range v {
		switch {
		case r >= '0' && r <= '9':
			num += string(r)
		case r == 'T':
			inTime = true
		default:
			n, err := strconv.Atoi(num)
			if err != nil {
				return 0, 0, fmt.Errorf("bad duration %q", v)
			}
			num = ""
			switch {
			case r == 'W':
				days += 7 * n
			case r == 'D':
				days += n
			case inTime && r == 'H':
				d += time.Duration(n) * time.Hour
			case inTime && r == 'M':
				d += time.Duration(n) * time.Minute
			case inTime && r == 'S':
				d += time.Duration(n) * time.Second
			default:
				return 0, 0, fmt.Errorf("bad duration %q", v)
			}
		}
	}
	return d, days, nil
}

func parseICS(text string, loc *time.Location) ([]vevent, error) {
	lines := unfold(text)
	if len(lines) == 0 || !strings.HasPrefix(strings.ToUpper(strings.TrimSpace(lines[0])), "BEGIN:VCALENDAR") {
		return nil, errors.New("that address didn't return a calendar (use the secret address in iCal format)")
	}
	var events []vevent
	var cur *vevent
	depth := 0 // components inside the event (alarms)
	for _, line := range lines {
		p, ok := parseProp(line)
		if !ok {
			continue
		}
		switch {
		case p.name == "BEGIN" && strings.EqualFold(p.value, "VEVENT"):
			cur, depth = &vevent{}, 0
			continue
		case cur == nil:
			continue
		case p.name == "BEGIN":
			depth++
			continue
		case p.name == "END" && depth > 0:
			depth--
			continue
		case p.name == "END" && strings.EqualFold(p.value, "VEVENT"):
			if !cur.start.IsZero() && !cur.cancelled {
				switch {
				case !cur.end.IsZero():
				case cur.hasDuration:
					cur.end = cur.start.AddDate(0, 0, cur.durationDays).Add(cur.duration)
				case cur.allDay:
					cur.end = cur.start.AddDate(0, 0, 1)
				default:
					cur.end = cur.start
				}
				events = append(events, *cur)
			}
			cur = nil
			continue
		case depth > 0:
			continue
		}
		// One odd property doesn't lose the event; one without a readable start is dropped above.
		switch p.name {
		case "UID":
			cur.uid = p.value
		case "SUMMARY":
			cur.title = unescape(p.value)
		case "DTSTART":
			cur.start, cur.allDay, _ = icsTime(p, loc)
		case "DTEND":
			cur.end, _, _ = icsTime(p, loc)
		case "DURATION":
			var err error
			cur.duration, cur.durationDays, err = icsDuration(p.value)
			cur.hasDuration = err == nil
		case "RRULE":
			cur.rule = p.value
		case "EXDATE":
			for _, v := range strings.Split(p.value, ",") {
				q := p
				q.value = v
				if t, _, e := icsTime(q, loc); e == nil {
					cur.exdates = append(cur.exdates, t)
				}
			}
		case "RECURRENCE-ID":
			cur.recurrenceID, _, _ = icsTime(p, loc)
		case "STATUS":
			cur.cancelled = strings.EqualFold(p.value, "CANCELLED")
		case "TRANSP":
			cur.free = strings.EqualFold(p.value, "TRANSPARENT")
		}
	}
	return events, nil
}

// maxOccurrences bounds one recurring event within the window.
const maxOccurrences = 500

// expand turns events into the occurrences that overlap [from, to): recurring ones are expanded, minus their
// exceptions, and changed occurrences replace the ones they move.
func expand(events []vevent, from, to time.Time, loc *time.Location) []CalEvent {
	moved := map[string][]time.Time{} // uid → original starts of changed occurrences
	for _, e := range events {
		if !e.recurrenceID.IsZero() {
			moved[e.uid] = append(moved[e.uid], e.recurrenceID)
		}
	}
	var out []CalEvent
	add := func(e vevent, start time.Time) {
		end := start.Add(e.end.Sub(e.start))
		if e.allDay {
			// Whole days, so a daylight-saving change doesn't shift them by an hour.
			days := int(e.end.Sub(e.start).Hours()/24 + 0.5)
			s := start.In(loc)
			start = time.Date(s.Year(), s.Month(), s.Day(), 0, 0, 0, 0, loc)
			end = start.AddDate(0, 0, max(days, 1))
		}
		if end.After(from) && start.Before(to) {
			title := e.title
			if title == "" {
				title = "Busy"
			}
			out = append(out, CalEvent{Title: title, Start: start, End: end, AllDay: e.allDay, Free: e.free})
		}
	}
	for _, e := range events {
		if e.rule == "" || !e.recurrenceID.IsZero() {
			add(e, e.start)
			continue
		}
		opt, err := rrule.StrToROptionInLocation(e.rule, e.start.Location())
		if err != nil {
			add(e, e.start)
			continue
		}
		opt.Dtstart = e.start
		r, err := rrule.NewRRule(*opt)
		if err != nil {
			add(e, e.start)
			continue
		}
		length := e.end.Sub(e.start)
		skip := append(slices.Clone(e.exdates), moved[e.uid]...)
		n := 0
		for _, start := range r.Between(from.Add(-length-24*time.Hour), to, true) {
			if n >= maxOccurrences {
				break
			}
			if slices.ContainsFunc(skip, func(x time.Time) bool { return sameOccurrence(x, start, e.allDay, loc) }) {
				continue
			}
			add(e, start)
			n++
		}
	}
	return out
}

func sameOccurrence(a, b time.Time, allDay bool, loc *time.Location) bool {
	if allDay {
		return a.In(loc).Format(time.DateOnly) == b.In(loc).Format(time.DateOnly)
	}
	return a.Equal(b)
}
