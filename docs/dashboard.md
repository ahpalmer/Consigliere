# The dashboard

A React + TypeScript app (`web/`) served by the agent itself. `npm run build` writes it into `internal/web/dist`, and
`go build` embeds that folder, so the binary carries the app. There's no separate web server.

| Page | What it's for |
|---|---|
| Pipeline | To-dos (interviews, thank-yous, follow-ups, ghost checks, next steps), then Active / Waiting / Completed. Add a job the radar didn't find. |
| Pursuit | Checklist (tick and untick), people you know at the company (from the LinkedIn export in the data pack, `profile/connections.csv`), a Glassdoor link for researching the company, applied / followed up / interview / complete / reopen, notes, history, drafts: apply kit (with the DOCX), prep pack, thank-you, and offers: paste one in to see it next to your current package (`comp/current.yaml`) year by year, what leaving gives up, and what to ask. |
| Suggested | What to apply to next, from the options not in the pipeline yet. **Make these active**: strong matches (`Pipeline:SuggestHighScore`, priority companies counting their bonus) to work on by hand. **Ready to apply**: decent matches (`Pipeline:SuggestMediumScore`) where the application is prepared for you: a tailored resume to download, drafted answers (why this company, a short cover letter) and your standard details with copy buttons, and a link straight to the form (Lever's `/apply`, Ashby's `/application`, Greenhouse's form anchor). The best few are prepared every morning (`Pipeline:AutoPrepareKits` on `Pipeline:PrepareCron`); Prepare does any other. "I applied" moves it to Waiting. Forms can't be pre-filled from a link, and nothing is ever submitted for you. |
| Options | Every scored job, ranked, with search and tier, category, score and pay filters. A job that lists pay shows it against what you make now (from `comp/current.yaml`): ▲ beats your total pay, ≈ could, ▼ falls short; hover for the gap to your base and your total. The pay filter narrows to jobs that list pay, could beat your total, or beat it at the bottom of the range. Browsing doesn't mark anything as sent, so the Telegram digest is unaffected. |
| Item | One posting: its listed pay against your base and your total pay, why it scored the way it did, the posting text, a Glassdoor link for researching the company, 👍/👎, Make active. **Paste full posting** replaces an alert email's snippet with the whole posting and re-scores the job (jobs from alert emails get a nudge to do it). |
| Status | Kill switch, scoring backlog, Claude usage since start, last run of every source. |
| Adventures | A second section, next to Jobs, only when the data pack has `adventures/settings.yaml` (the switcher in the top bar). **Upcoming**: the weekend calendar (M21) on top: the next 3 months with weekdays dimmed and weekends large, each free, partly taken (only events with a time) or booked (all-day events and planned adventures), from the calendars in `Adventures:Calendars`, with the number of free weekends up top; tap a free weekend to plan something on it. Below it, what's planned, soonest first, with any prep and its day; plan one from scratch or from an idea; past ones wait for a ⭐1-5 rating (or "didn't happen"). **Ideas**: the idea bank (favorites first, then the best rated), search, add, edit, ♥, Plan it; `ideas:` in the settings file adds starting ideas, each once. Each idea opens to its own page with a **to-do list** (M22): add steps with an optional due date, tick, reorder, keep notes on each; done ones fold away, and an adventure planned from the idea links back to it. The bot helps (M23): **✨ Suggest steps** proposes the missing steps for the idea (tick the ones to add), and **✨** on a to-do works out how to get it done: a few steps, searches to run (Google, Maps, Facebook Marketplace, YouTube: links built from its queries, never URLs it made up), a message to send when it means writing to someone (copy it; nothing is sent), and a free weekend from the calendar when the step needs a date; keep what's useful in the to-do's notes. Telegram mentions each to-do 3 days before it's due, once. **Generate**: say what you're after (budget, weather, distance) and get 5 ideas shaped by your ratings, favorites and `likes`; save the good ones or plan one straight away. **History**: everything done or skipped, with ratings and notes you can change. Telegram, every morning (`Adventures:ReminderCron`): prep that's due, the day before, the day of, the rating the day after (with ⭐ buttons), and a nudge when nothing's planned and the last adventure was `cadence_days` ago. |
| Code | Only when the data pack sets up a dev box ([dev-box.md](dev-box.md#the-code-page)): each repo, active or not, with **Continue Coding** and **New Session**, which wake the dev box first when it's asleep. |

Telegram and the dashboard share everything: a draft started from either one shows up in the dashboard, and a step
ticked in one is ticked in the other.

## Run it

```bash
cd web && npm ci && npm run build && cd ..   # once, and after changing anything in web/
go run ./cmd/consigliere                      # dashboard at http://127.0.0.1:8080
```

For hot reload while working on the app, keep the agent running and start `npm run dev` in `web/`; Vite serves the app
at http://localhost:5173 and forwards `/api` to the agent.

## Settings

| Setting | Default | |
|---|---|---|
| `Web:Listen` | `127.0.0.1:8080` | Empty turns the dashboard off. |
| `Web:Token` | (none) | Sign-in secret. Required whenever `Web:Listen` isn't loopback; the agent refuses to start otherwise. |

| `Adventures:Calendars:<name>` | (none) | The weekend calendar's feeds, one per person (`Adventures:Calendars:Andrew`). Secrets only. |

```bash
go run ./cmd/consigliere secrets set "Web:Token" "$(openssl rand -base64 32)"
```

### Connecting a calendar

Each calendar is read from its **secret address in iCal format**: read only, nothing to sign in to, and resetting it
in Google cuts the bot off. In Google Calendar on a computer: Settings → under *Settings for my calendars*, the
calendar → *Integrate calendar* → **Secret address in iCal format** (a link ending in `basic.ics`). Anyone with that
link can read the calendar, so it goes in the bot's secrets, never in a file in a repo:

```bash
go run ./cmd/consigliere secrets set "Adventures:Calendars:Andrew" "https://calendar.google.com/calendar/ical/…/basic.ics"
bash deploy/push-secrets.sh "<path to secrets.json>"
bash deploy/restart.sh   # the bot reads secrets when it starts
```

The bot keeps each feed in memory for 15 minutes and stores nothing; only events that touch a Saturday or Sunday
reach the page, with their title and time. Google refreshes the secret address every few hours, so a new event can
take a while to show. Events marked *free* (Google's "Show as available", like birthdays) show but leave the weekend
free. A calendar that can't be read shows a warning, and the rest still work.

## Security

The dashboard can do everything the owner can (except send anything: there is still no submit or send tool), so it's
built to be reachable only privately:

- **Network.** Loopback only. On the VM, `tailscale serve` publishes it to your own devices at
  `https://<bot>.<tailnet>.ts.net` (not Funnel, and the VM has no inbound ports), and `Web:Token` comes from Key Vault
  ([deploy.md](deploy.md)).
- **Sign-in.** With a token set, every API call needs the session cookie (HttpOnly, SameSite=Strict, an HMAC derived from
  the token, so rotating the token signs everyone out) or `Authorization: Bearer <token>`. Wrong tokens cost a second.
- **No token, loopback only.** Without a token the API also checks the `Host` header, so a web page that rebinds its
  DNS to 127.0.0.1 can't use it.
- **Cross-site requests.** Writes must be `application/json`, which a cross-site form can't send.
- **Headers.** A strict Content-Security-Policy (`default-src 'self'`, no framing), `nosniff`, and `no-referrer`, so
  opening a posting never tells the employer's site where you came from.
