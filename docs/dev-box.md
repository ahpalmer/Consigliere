# The dev box

A VM where Claude Code works on your repositories while your own computer is off (M16-M19 in the
[roadmap](roadmap.md)). You reach it two ways: Tailscale SSH for a shell, and the Claude app, through Claude Code's Remote
Control, with sessions opened from the dashboard's [Code page](#the-code-page).

It's kept apart from the bots on purpose: its own resource group, network, Key Vault and identity. Claude Code
sessions run commands and read outside text (web pages, issues, packages), so a session that gets talked into
something must not be able to reach a bot's secrets. The bots' VMs also stay small and always on, while this one can
sleep.

| What | Where | Applied by |
|---|---|---|
| Azure resources: VM, network, Key Vault, identity, nightly shutdown, budget | `infra/dev.bicep`, `infra/dev.bicepparam` | you, with `az deployment sub create` |
| The VM's setup: Tailscale SSH, the `dev` user, git, tmux, gh, Go, Node, .NET, PowerShell, Claude Code | `deploy/dev/setup.sh` | you the first time, with `deploy/dev.sh setup` (safe to rerun); then `.github/workflows/dev-box.yml` on merge |
| What runs on it: repo sync, the GitHub token helpers, the push guard, the agent for the Code page | `deploy/dev/box/` | copied in by `deploy/dev.sh setup` |
| Which repos | `code/repos.yaml` in your data pack | you, by pushing a change to it |

## How it fits together

- **No public ports.** The network security group has no allow rules, like the bots'. Outbound is open, so Claude,
  GitHub, package registries and the web all work. Tailscale connects out too, and `tailscaled` answers SSH on the
  tailnet only.
- **Tailscale SSH, as `dev`.** You sign in with your tailnet identity: no SSH keys, no passwords. The tailnet policy
  decides who may sign in. `dev` has no sudo, so sessions can't change the machine. Admin goes through
  `deploy/dev.sh setup`, which runs as root through `az vm run-command`.
- **Azure rights: its own vault only.** The VM's identity, `id-consigliere-dev`, can read the dev box's Key Vault and
  nothing else: no bot's resources, no subscription rights. The Azure CLI isn't installed.
- **Tools.** Everything is pinned to a release at least two weeks old with its published hash. Go, Node, the .NET 10
  SDK (plus the .NET 8 runtime) and PowerShell 7 live in `/usr/local`; `go install`, `npm -g` and `dotnet tool` go to
  the user's home. Claude Code uses Anthropic's installer on the stable channel and updates itself. Windows-only
  projects (`net*-windows`) can be edited and compiled here, but run only on Windows.
- **Repos.** `dev-sync.timer` reads `code/repos.yaml` from GitHub's copy of your data pack every hour (and at boot), clones
  missing repos into `~/src/<name>` and fetches the rest. It fast-forwards a repo's default branch only when it's
  checked out with no local changes, and never resets, switches branches or deletes anything.
- **GitHub access: one token.** A fine-grained token for the listed repos only, with read/write on contents and pull
  requests and nothing else. Without the Workflows permission, sessions can't change `.github/workflows`, which deploy
  and reach Azure. It lives in the dev box's Key Vault; git (through `git-credential-keyvault`) and `gh` read it on
  each use, so it's never on disk. Anything running as `dev` can read it too, so its scope and expiry are the limits.
  Commits use your name and your GitHub noreply address.
- **Data repos can't be pushed to `main`.** A bot syncs its data pack's `main` every few minutes, and GitHub's free plan
  can't protect a private repo's branches, so a push there would go live with no review. Repos marked `protect_main`
  get a pre-push hook that refuses `main`: sessions push a branch, and you merge it on GitHub. Code repos rely on
  GitHub's rulesets (pull request + CI) instead.
- **Sleep.** The VM shuts down (deallocated) every night at 03:00 Eastern, so a forgotten one doesn't bill all month.
  The disk and everything on it stay, Claude's conversations included. The Code page wakes it; so do the Azure app
  (Virtual machines → consigliere-dev → Start) and `deploy/dev.sh start`.

## Cost

Pay-as-you-go in East US 2, per month:

| | Always on | Stopped |
|---|---|---|
| VM (`Standard_B2ps_v2`: 2 vCPU, 8 GiB, Arm64, $0.067/hour) | ~$49 | $0 |
| OS disk (64 GiB Standard SSD) | ~$5 | ~$5 |
| Public IP (outbound only) | ~$3.70 | ~$3.70 |
| **Total** | **~$58** | **~$9** |

Four hours a day comes to about $17. The budget emails you at 80% of $60 and when the month's forecast passes it.

## One-time setup

Run these from the repo root in Git Bash, signed in to your **personal** Azure account (`az account show`).

1. **Tailscale policy.** In the admin console → Access controls, add a tag for the dev box and let your devices
   sign in to it as `dev`:
   ```jsonc
   "tagOwners": {
     "tag:dev": ["autogroup:admin"],
   },
   "ssh": [
     // keep any rules already here
     {"action": "accept", "src": ["autogroup:member"], "dst": ["tag:dev"], "users": ["dev"]},
   ],
   ```
   If the policy doesn't allow all traffic between your devices, also allow `tcp:22` from `autogroup:member` to
   `tag:dev`. Use `"action": "check"` instead of `"accept"` to re-confirm in the browser every 12 hours.

2. **Azure resources** (a few minutes):
   ```bash
   export CONSIGLIERE_OWNER_OBJECT_ID=$(az ad signed-in-user show --query id -o tsv)
   export CONSIGLIERE_BUDGET_EMAIL=<where budget alerts go>
   az deployment sub what-if -n consigliere-dev -l eastus2 -f infra/dev.bicep -p infra/dev.bicepparam   # preview
   az deployment sub create  -n consigliere-dev -l eastus2 -f infra/dev.bicep -p infra/dev.bicepparam -o none
   ```

3. **Tailscale auth key.** Admin console → Settings → Keys → *Generate auth key*: not reusable, pre-approved, tagged
   `tag:dev` (a tagged device's key never expires). Save it without echoing it:
   ```bash
   bash deploy/dev.sh tailscale-auth-key
   ```

4. **GitHub token.** GitHub → Settings → Developer settings → Personal access tokens → *Fine-grained tokens* →
   *Generate new token*:
   - Name `consigliere-dev`, expiration 90 days, resource owner you.
   - Repository access: *Only select repositories*, every repo in `code/repos.yaml`.
   - Repository permissions: **Contents** and **Pull requests** read and write. Leave everything else at *No access*
     (Metadata turns on by itself).

   Save it (GitHub checks it and reads its expiry first):
   ```bash
   bash deploy/dev.sh github-token
   ```
   To renew, make a new one the same way and run this again; the dev box uses it on the next push.

5. **Repo list.** Put `code/repos.yaml` in your data pack and push it:
   ```yaml
   repos:
     - { name: Consigliere, url: https://github.com/<you>/Consigliere.git }
     - { name: Consigliere-data, url: https://github.com/<you>/Consigliere-data.git, protect_main: true }
   ```

6. **Set up the VM** (about 10 minutes the first time; rerun any time to update the tools):
   ```bash
   export DEV_PACK_REPO=https://github.com/<you>/<data pack>.git
   export GIT_USER_NAME=<your name>
   export GIT_USER_EMAIL=<id>+<you>@users.noreply.github.com   # GitHub → Settings → Emails
   bash deploy/dev.sh setup
   ```
   It ends with the repos it has and `ready: ssh dev@consigliere-dev.<tailnet>.ts.net`.

   **After this, merges do it for you.** `.github/workflows/dev-box.yml` reruns the setup whenever a merge to main
   changes `deploy/dev/`, `deploy/dev.sh` or `deploy/lib.sh`. It signs in as `id-consigliere-dev-github`, which can
   only read the dev box's deployment, start and deallocate its VM, and run the setup on it. If the VM is asleep it
   wakes it for the setup and puts it back to sleep after. A rerun keeps the name, email and data pack URL the box
   already has. To turn it on, once:
   - **Settings → Environments → New environment** `dev-box`. Under *Deployment branches*, *Selected branches*: `main`.
   - In it, **Environment secrets**: `AZURE_CLIENT_ID` (the `githubClientId` output of
     `az deployment sub show -n consigliere-dev --query properties.outputs.githubClientId.value -o tsv`),
     `AZURE_TENANT_ID` and `AZURE_SUBSCRIPTION_ID` (the same as the `production` environment's).
   - **Secrets and variables → Actions → Variables**: repository variable `DEV_BOX_SETUP_ENABLED` = `true`.

   Actions → dev-box → *Run workflow* reruns it on demand.

7. **Sign in.** With Tailscale on:
   - **PC:** `ssh dev@consigliere-dev` (Windows' built-in OpenSSH works; so does `tailscale ssh dev@consigliere-dev`).
   - **Phone:** an SSH app such as Termius. Host `consigliere-dev`, user `dev`, no password or key.

   Then check: `ls ~/src`, `go version`, `node --version`, `dotnet --info`, `pwsh --version`, `gh auth status`,
   `claude --version`.

## The Code page

The dashboard's Code page lists the repos in `code/repos.yaml`. Each is **Active** (green) while it has a Claude Code
session open, or **Inactive** (red), with two buttons:

- **Continue Coding** opens a session in the repo running `claude --continue`: its last conversation, or a new one if
  it has none. If the repo already has a session open, it says so instead of forking that conversation.
- **New Session** opens another session with a new conversation, next to any already open.

While the box is up, each repo also shows its branch, uncommitted changes, commits to push or pull, its last
commit, and its open pull requests (fetched from GitHub every few minutes). Each open session has a **Stop** button;
its conversation stays on disk for the next Continue Coding.

Each repo's **Plan** link opens its roadmap: the dev box reads `docs/roadmap.md` (or the file a repo's entry in
`code/repos.yaml` names with `plan: <path>`) from its clone's default branch, and from each branch with an open pull
request where it differs. A plan with a milestone table (`| **M20** | what | status |`) shows its open milestones
first, each with its details paragraph and any branch that says otherwise ("On feature/m13: Built"), and the done
ones folded away; any other plan is shown as is. While the box sleeps, the page shows the last copy the bot read, and
says when.

Each open session also has **🎙 Voice** ([voice.md](voice.md)): tap, talk, and what you said is typed into the
session after a 3-second countdown (tap to cancel), as if typed at its keyboard. When Claude finishes, its reply is
read aloud (trimmed for listening), and if it stops to ask for approval the page says so; the screen stays on while
the page is open. **Voice check** (top of the page)
tries the phone's listening and speaking first.

In Telegram, `/code` lists the same, `/code <repo>` opens a session (`/code <repo> new` for a fresh conversation),
and `/code stop <session>` ends one.

Either way the session runs with Remote Control on, so a few seconds later it's in the Claude app → Code, named
`<repo>-<n>`. If the dev box is asleep, the button wakes it first, and the session opens about a minute later; the
page shows the progress. Any number of sessions can be open at once, across repos and in the same one, though two in
one repo edit the same files. A session ends when Claude does (`/exit`, from the app too) and when the VM sleeps at
03:00; the conversation stays on disk for the next Continue Coding.

How it works:

- **The agent** (`deploy/dev/box/bin/dev-agent`, `dev-agent.service`, as `dev`) answers on the dev box's tailnet
  address, port 8790, and only to tailnet machines tagged `tag:consigliere` (it asks `tailscale whois` who's calling).
  It can list, open and stop sessions, type a line into one of them and read back its latest turn (voice coding), read
  each repo's state (git and `gh`, read only), and say how long the box has been idle, nothing else. A session is a tmux session running `dev-session`, which starts
  `claude [--continue] --remote-control=<name> --settings /opt/consigliere-dev/claude-voice.json` in `~/src/<repo>`
  (the settings add the voice hooks, `dev-voice-hook`, which write each turn to `~/.local/state/dev-voice/`). Over SSH, `tmux ls` lists them and
  `tmux attach -t <name>` shows the terminal (Ctrl+B then D to leave it running).
- **Waking:** when the agent doesn't answer, the bot asks Azure for the VM's state and starts it, as its own identity
  (`id-consigliere-app`), which has a custom role on this one VM: read it, start it, and deallocate it. It can't change
  the VM or run commands on it.
- **Sleeping:** every 15 minutes the bot asks the agent how long nothing has happened (no session printing anything,
  no one logged in over SSH). After `sleep_after_hours` (default 3; 0 never) it deallocates the VM and says so in
  Telegram. The nightly 03:00 shutdown still applies.
- **Settings** live in the data pack, so only a bot whose pack has them gets the page:
  ```yaml
  dev_box:
    agent: http://consigliere-dev.<tailnet>.ts.net:8790
    vm: /subscriptions/<id>/resourceGroups/rg-consigliere-dev/providers/Microsoft.Compute/virtualMachines/consigliere-dev
    sleep_after_hours: 3   # optional; 0 keeps it up until the nightly shutdown
  ```
- **Each repo is trusted once.** Claude Code asks "trust this folder?" the first time it runs in a folder, and a
  session waiting on that question never reaches the app. Answer it over SSH once per repo (`cd ~/src/<repo>`,
  `claude`, Yes, `/exit`), including for repos added later.

## Everyday commands

```bash
bash deploy/dev.sh start   # start it (about a minute)
bash deploy/dev.sh stop    # stop and deallocate: compute stops billing, the disk stays
bash deploy/dev.sh setup   # reapply the setup by hand (merges to main do it: Actions → dev-box)
```

On the dev box, run `dev-sync` to sync right away and see what it does.
