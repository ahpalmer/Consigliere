package adventures

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// The fixture's today is Thursday, December 3, 2026, in New York.
const testFeed = "BEGIN:VCALENDAR\r\n" +
	"VERSION:2.0\r\n" +
	// Saturday soccer, 10 to noon, weekly; not on the 12th, and the 19th's moved to Friday.
	"BEGIN:VEVENT\r\nUID:soccer\r\nSUMMARY:Soccer\r\nDTSTART;TZID=America/New_York:20261205T100000\r\n" +
	"DTEND;TZID=America/New_York:20261205T120000\r\nRRULE:FREQ=WEEKLY;BYDAY=SA\r\n" +
	"EXDATE;TZID=America/New_York:20261212T100000\r\n" +
	"BEGIN:VALARM\r\nACTION:DISPLAY\r\nSUMMARY:not the event\r\nEND:VALARM\r\nEND:VEVENT\r\n" +
	"BEGIN:VEVENT\r\nUID:soccer\r\nSUMMARY:Soccer (moved)\r\nRECURRENCE-ID;TZID=America/New_York:20261219T100000\r\n" +
	"DTSTART;TZID=America/New_York:20261218T100000\r\nDTEND;TZID=America/New_York:20261218T120000\r\nEND:VEVENT\r\n" +
	// A weekend away: all day Saturday and Sunday the 26th and 27th, with a folded title.
	"BEGIN:VEVENT\r\nUID:trip\r\nSUMMARY:Beach w\r\n eekend\r\nDTSTART;VALUE=DATE:20261226\r\nDTEND;VALUE=DATE:20261228\r\nEND:VEVENT\r\n" +
	// A weekday meeting: never shown.
	"BEGIN:VEVENT\r\nUID:work\r\nSUMMARY:Standup\r\nDTSTART:20261209T150000Z\r\nDTEND:20261209T153000Z\r\nEND:VEVENT\r\n" +
	// A birthday marked free: shown, but the weekend stays free.
	"BEGIN:VEVENT\r\nUID:bday\r\nSUMMARY:Mom's birthday\r\nDTSTART;VALUE=DATE:20270103\r\nTRANSP:TRANSPARENT\r\nEND:VEVENT\r\n" +
	// Cancelled: gone.
	"BEGIN:VEVENT\r\nUID:off\r\nSUMMARY:Called off\r\nDTSTART;VALUE=DATE:20270109\r\nSTATUS:CANCELLED\r\nEND:VEVENT\r\n" +
	// 1am UTC on Sunday is 8pm Saturday in New York.
	"BEGIN:VEVENT\r\nUID:show\r\nSUMMARY:Concert\\, downtown\r\nDTSTART:20270110T010000Z\r\nDURATION:PT3H\r\nEND:VEVENT\r\n" +
	"END:VCALENDAR\r\n"

func TestWeekendCalendar(t *testing.T) {
	f := newFixture(t, "cadence_days: 14\n")
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/gone.ics" {
			http.NotFound(w, r)
			return
		}
		fmt.Fprint(w, testFeed)
	}))
	defer srv.Close()
	cals := &Calendars{URLs: map[string]string{"Andrew": srv.URL + "/a.ics", "Josephine": srv.URL + "/gone.ics", "Unset": ""},
		HTTP: srv.Client(), Clock: f.clock, Location: f.store.Location}
	if _, err := f.store.Plan(f.ctx, Adventure{Title: "Hike", Date: "2027-01-16"}); err != nil {
		t.Fatal(err)
	}

	view, err := cals.Weekends(f.ctx, f.store, "2026-12-03", 7)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Join(view.Calendars, ",") != "Andrew,Josephine" {
		t.Errorf("calendars = %v", view.Calendars)
	}
	if len(view.Errors) != 1 || view.Errors[0].Calendar != "Josephine" || strings.Contains(view.Errors[0].Message, srv.URL) {
		t.Errorf("errors = %+v (one, for Josephine, without the secret address)", view.Errors)
	}
	got := map[string]string{}
	for _, w := range view.Weekends {
		var titles []string
		for _, e := range w.Events {
			titles = append(titles, e.Title)
		}
		for _, a := range w.Adventures {
			titles = append(titles, "adventure "+a.Title)
		}
		got[w.Saturday] = w.State + ": " + strings.Join(titles, ", ")
	}
	want := map[string]string{
		"2026-12-05": "partly: Soccer",
		"2026-12-12": "free: ",
		"2026-12-19": "free: ",
		"2026-12-26": "booked: Beach weekend, Soccer",
		"2027-01-02": "partly: Soccer, Mom's birthday",
		"2027-01-09": "partly: Soccer, Concert, downtown",
		"2027-01-16": "booked: Soccer, adventure Hike",
	}
	if len(view.Weekends) != len(want) {
		t.Fatalf("weekends = %v", got)
	}
	for sat, w := range want {
		if got[sat] != w {
			t.Errorf("%s = %q, want %q", sat, got[sat], w)
		}
	}

	free, err := cals.FreeWeekends(f.ctx, f.store, 7)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Join(free, ",") != "2026-12-12,2026-12-19" {
		t.Errorf("free = %v", free)
	}
}

func TestCalendarFeedIsReusedAndBadAddressesExplained(t *testing.T) {
	f := newFixture(t, "cadence_days: 14\n")
	hits := 0
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/not-ics" {
			fmt.Fprint(w, "<html>Sign in</html>")
			return
		}
		hits++
		fmt.Fprint(w, testFeed)
	}))
	defer srv.Close()
	cals := &Calendars{URLs: map[string]string{"A": srv.URL}, HTTP: srv.Client(), Clock: f.clock, Location: f.store.Location}
	for range 3 {
		if _, err := cals.Weekends(f.ctx, f.store, "2026-12-05", 2); err != nil {
			t.Fatal(err)
		}
	}
	f.clock.Advance(16 * time.Minute)
	cals.Weekends(f.ctx, f.store, "2026-12-05", 2)
	if hits != 2 {
		t.Errorf("fetched %d times, want 2 (once, then again after 15 minutes)", hits)
	}

	for url, want := range map[string]string{"http://example.com/x.ics": "https://", srv.URL + "/not-ics": ""} {
		bad := &Calendars{URLs: map[string]string{"B": url}, HTTP: srv.Client(), Clock: f.clock, Location: f.store.Location}
		view, err := bad.Weekends(f.ctx, f.store, "2026-12-05", 1)
		if err != nil || len(view.Errors) != 1 || !strings.Contains(view.Errors[0].Message, want) {
			t.Errorf("%s: %+v, %v", url, view, err)
		}
	}
	if _, err := cals.Weekends(f.ctx, f.store, "Dec 5", 1); err == nil {
		t.Error("a bad date should be refused")
	}
}
