# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [2.0.0] - 2026-12-28

### Added
- **Mealie connector.** Connect a self-hosted Mealie (v3.33.0) with its URL and an API token. 22 `ml_` tools:
  search, read, create, update and import recipes; read and change the meal plan; read, add to and check off
  shopping lists, including adding a recipe's ingredients; and look up categories, tags, tools, foods, units
  and cookbooks. Ingredients are written as plain text and linked to Mealie's foods where they match. No tool
  deletes a recipe. Setup and tool list: Docs/11-ML-Tools-Reference.md.

## [1.16.0] - 2026-12-26

### Added
- **Newsletter drafts (Podcast Management v4.7.0+).** `pm_get_newsletter_material` returns the episodes, guests,
  dates and categories to write from; `pm_list_newsletters` and `pm_get_newsletter` read newsletters;
  `pm_create_newsletter_draft` and `pm_update_newsletter_draft` save drafts for Jason to review. Content is
  sent as blocks, which the app checks and styles. No tool sends, schedules, publishes or deletes a
  newsletter, and an update is refused if the draft changed after it was read.

## [1.15.3] - 2026-12-16

### Changed
- **Podcast Management v3.25.0 compatibility (sponsors).** `pm_get_episode` and `pm_get_series` return a
  `sponsors` list: each sponsor's name, link, product details, the read (`read_option` and `read_script`)
  and `warnings` (episode cancelled or moved, no publish date). Contact details, price and audio files
  are not included. The descriptions tell the skills to write the read in Jason's voice and credit the sponsor.

## [1.15.2] - 2026-12-06

### Changed
- **Podcast Management v3.16–3.17 compatibility.** `pm_list_guests` has a `form_id` filter (guests who
  applied through that intake form). `pm_get_guest` describes each application's new `returning` flag
  (the person was already a guest when they applied). `pm_decide_guest_application` notes that approving
  a returning application through the API copies none of its answers onto the guest; that's done on the
  guest page. v3.17.0 (the recordings slide-over) changed no API.

## [1.15.1] - 2026-12-05

### Fixed
- **Family Tree connection failing** (`ERR_SSL_TLSV1_UNRECOGNIZED_NAME`). `docker-compose.yml` pinned
  `family.gtastic.xyz` to the Docker host (`extra_hosts: host-gateway`), for when Nginx Proxy Manager
  served Family Tree there. Family Tree is now behind a Cloudflare Tunnel, so the host no longer serves
  that name and refused the TLS handshake. The override is removed; the name resolves through normal
  DNS. Redeploy the stack to apply it.
- When a connected app can't be reached, the error also says which addresses the MCP server resolved its
  host name to, since split DNS and stale records are the most common cause. A TLS "unrecognized name"
  refusal (`ERR_SSL_TLSV1_UNRECOGNIZED_NAME`) says the address isn't serving that site, usually because a
  local DNS record or an `extra_hosts` entry sends the name to a server with no site for it.

## [1.15.0] - 2026-12-05

### Fixed
- **"fetch failed" with no reason.** When a connection's app couldn't be reached (the Family Tree
  connection, most recently), every health check and tool call said only `fetch failed`: Node hides the
  real cause. Connector requests now name it, with a hint, e.g. "Family Tree unreachable at
  https://… (ECONNREFUSED 10.0.0.5:8995: nothing is accepting connections there. Is the app running,
  and is the port in the base URL right?)". DNS failures, refused and reset connections, TLS
  certificate problems and timeouts each get their own explanation. The message shows in the
  connection's health detail, the tool result Claude sees, and the Activity log.
- Connector requests time out after 30 seconds instead of waiting indefinitely.
- A 2xx response that isn't JSON (a login or proxy page) is reported as a wrong base URL instead of
  an empty result (Family Tree's health check used to call that "0 trees accessible"). An HTML error
  page is shortened to its title.
- A failure to write the tool or prompt call log no longer fails the call itself.

### Added
- **Server log.** The server now logs to stdout/stderr (`docker logs`, Portainer) and keeps the last
  500 lines for **Activity → Server Log** (admins; also on each connection's Activity tab, filtered to
  that connection). It records failed health checks and recoveries, requests to connected apps that
  failed (with the cause) or returned 401/403/5xx, failed tool and prompt calls, startup, and
  unhandled errors. Each line names the connection it was for. `LOG_LEVEL` (`debug`, `info`, `warn`,
  `error`; default `info`) sets the detail: `debug` also logs every successful upstream request.
  Query strings, tokens and tool arguments are never logged. See Tech_Docs/08-Deployment.md → Logging.
- **Podcast Management v3.13–v3.15 support:**
  - `pm_decide_guest_application`: approve, decline or reopen one of a guest's intake applications,
    with a note. The app updates the guest's statuses and standing; no email is sent.
  - `pm_list_guests` filters by `standing` and `pending_application` (the intake queue), and lists
    each guest's `standing` and `pending_applications`.
  - `custom_fields` on the create and update tools for guests, recordings, episodes and series
    (Podcast Management v3.14.0+).

### Changed
- `pm_get_guest`, `pm_get_episode`, `pm_get_series`, `pm_get_recording`, `pm_list_lookups` and
  `pm_get_pipeline` describe what Podcast Management now returns: guest `standing` and `applications`
  (with the intake form's name), `custom_fields` and their definitions, status `system_key`s, and
  `intake_pending` items as applications with a `guest_id`.
- `pm_update_guest` and `pm_create_guest` explain that Pending Approval and Declined can't be set
  (they follow the guest's applications) and that intake applicants are already guests.
- `pm_list_intake_submissions` and `pm_get_intake_submission` are marked deprecated, pointing to
  `pm_list_guests` / `pm_get_guest`. They still work: the podcast-producer skill calls them, and
  Podcast Management keeps the endpoints until nothing does.

## [1.14.2] - 2026-12-04

### Fixed
- `pm_get_guest` and `pm_get_intake_submission` name `great_guest`, the guest's answer to "Why would you
  be a great guest on My Ministry Mission?". The intake tool used to call it "bio", so Claude didn't
  recognise it as that answer when running `/podcast-guest-research`. Podcast Management v3.11.0+ returns
  the field as `great_guest` on intake submissions too.

## [1.14.1] - 2026-10-26

### Changed
- `pm_get_episode` describes `listen_url` (Podcast Management v3.2.0+): the episode's public
  page from the Captivate feed, so `/podcast-publication-live` doesn't need to ask for it.

## [1.14.0] - 2026-10-25

### Added
- **Performance** (Podcast Management v3.0.0+): `pm_get_performance` returns the monthly
  review (downloads against the previous month, the 3-month average and a year earlier;
  episodes released that month) and which themes, formats and lengths hold listeners,
  with the strongest and weakest episodes and plain-English findings. Optional `month`
  (YYYY-MM) and `window` (`12m` or `all`). Admin tokens only.

## [1.13.0] - 2026-10-25

### Added
- **Coverage and themes** (Podcast Management v3.0.0+): `pm_get_coverage`
  (scripture by book, uncovered books, repeated passages, theme coverage and gaps),
  `pm_list_themes`, `pm_list_untagged_episodes`, and `pm_set_episode_themes`
  (tag up to 50 episodes at a time).
- Episode fields include `series_slot` (which episode of the series plan it is),
  readable and settable on create and update; episodes also list their `themes`.

## [1.12.1] - 2026-10-25

### Changed
- `pm_get_episode` describes `guest_track` (Podcast Management v3.0.0+): for a guest
  episode, one track merging production with the guest's workflow.
- `pm_get_pipeline` describes the merged track and `next2` (Podcast Management v3.0.0+).

## [1.12.0] - 2026-10-18

### Added
- **Guest email drafts** (Podcast Management v2.28.0+): `pm_create_email_draft`,
  `pm_list_email_drafts`, `pm_get_email_draft`, and `pm_list_email_templates`.
  Claude can save intro call invitations, declines, rundowns, and thank-you
  emails for Jason to review; nothing can be sent through the connector.
- `call_transcript` document type for an intro call's Descript transcript on
  a recording.

### Changed
- `pm_get_pipeline`, `pm_get_guest`, and `pm_get_recording` describe the new
  guest workflow stage (`guests.active`, `guest_stage`) and email drafts.
- `pm_update_recording`: the call summary can be written without asking unless
  `interview_call_summary_edited_in_app` is true.

## [1.11.0] - 2026-10-17

### Changed
- **Episodes can be Drafts** (Podcast Management v2.26.0+): `pm_create_episode`
  without `episode_number` creates a Draft with no number instead of taking
  the next number. `assign_next_number: true` keeps the old behavior.
  `pm_update_episode` with `episode_number: null` turns an episode back into
  a Draft. Episode results include `is_draft`.

## [1.10.0] - 2026-10-17

### Added
- `pm_get_document` takes `as_text` to return a document's body as plain
  text (Podcast Management v2.23.0+), cheaper to read for transcripts.

### Changed
- Tool descriptions reflect that every production document is now rich text
  in the app (Podcast Management v2.23.0).

## [1.9.1] - 2026-10-17

### Changed
- `pm_save_document` notes that publication packs (`publication_stage`) are
  stored as formatted text too (Podcast Management v2.20.0).

## [1.9.0] - 2026-10-17

Producer workflow support for the Podcast Management connector (requires
Podcast Management v2.19.0).

### Added
- `pm_get_pipeline` — what needs attention across the show: active episodes
  with their derived production stage, next step (and the podcast skill to
  run), blockers, and days until publish; guest work waiting; series
  context-log gaps; and pending status suggestions.
- `pm_list_status_suggestions`, `pm_apply_status_suggestion`,
  `pm_dismiss_status_suggestion` for the app's Stage Automation suggestions.
- `episode_format` (`solo`, `series`, `guest`, `cohost`, `fellowship`) on
  `pm_create_episode` / `pm_update_episode`.
- The connector's first prompt, **What needs my attention?**
  (`pm_whats_next`), in a new "Producer" group.

### Changed
- `pm_get_episode` describes the new `production` and `status_suggestions`
  fields; `pm_save_document` explains that narratives and discussion guides
  are stored as formatted HTML for the app's script editor.

## [1.8.0] - 2026-10-16

Adds a third connector: the My Ministry Mission **Podcast Management** app.

### Added
- **Podcast Management connector** (`podcast-management`, tools prefixed
  `pm_`) against the app's new JSON API (Podcast Management v2.18.0+). 26
  tools: episodes, series, guests, and recordings (list, get, create,
  update), notes, guest intake submissions (read-only), lookups, the token
  check, and **production documents** — versioned research briefs,
  outlines, narratives, theology reviews, context logs, and publication
  packs saved on an episode, series, guest, or recording.
  `pm_get_series_context_log` assembles a series' context log from its
  episodes. There are no delete tools; the app's API has no delete
  endpoints. See [Docs/10-PM-Tools-Reference.md](Docs/10-PM-Tools-Reference.md).
- Add-connection form hints for Podcast Management (base URL and `pma_`
  token).

### Changed
- The Tools grid files `*_series` tools under "Series" instead of "Serie".

## [1.7.0] - 2026-10-07

Catches the Geektastic Realms connector up with Realms v2.32–v3.0.1.

### Added
- **Player summary** — `gr_create_entry` and `gr_update_entry` take
  `player_summary`, the spoiler-free teaser Realms' public portal shows
  players instead of `summary`, and `gr_get_entry` returns it. Requires
  Geektastic Realms v3.0.2 (older versions ignore it).
- **Campaign visibility** — `gr_create_campaign` and `gr_update_campaign`
  take `visibility` (`private`, `members`, `public`; defaults to `private`),
  and campaign results include it. Only public campaigns appear on the
  public portal. Requires Geektastic Realms v3.0.2.

### Changed
- **Deletes go to the Trash.** `gr_delete_entry`, `gr_delete_section`,
  `gr_delete_encounter` and `gr_delete_handout` no longer say "no undo":
  since Realms v2.35.0 they put what they delete in the world's Trash for
  30 days, restorable by a DM in the web UI. See
  [Docs/05-GR-Tools-Reference.md](Docs/05-GR-Tools-Reference.md#a-note-on-deletes).

## [1.6.6] - 2026-10-04

### Added
- **Family relationship type** — `ft_create_family` and `ft_update_family`
  take `relationship_type` (`married`, `unmarried`, `civil_union`,
  `unknown`), and `ft_get_family` describes it: a family's parents weren't
  necessarily married. Requires Geektastic Family Tree v2.1.2 (older
  versions ignore it). See
  [Docs/07-FT-Tools-Reference.md](Docs/07-FT-Tools-Reference.md).

### Fixed
- **`ft_update_family` could clear a partner.** Family Tree's `PUT` sets
  `husband_id` and `wife_id` together, so passing only one of them (or
  only `relationship_type`) blanked the other. The client now reads the
  family and merges your changes before sending, so only the fields you
  pass change.

## [1.6.5] - 2026-09-30

Cleans up everything about prompts to match the tools experience. See
[Docs/02-Admin-Guide.md](Docs/02-Admin-Guide.md#prompts).

### Added
- **Prompt titles and groups.** Every Geektastic Realms prompt has a readable
  title (e.g. **Session prep**, **Faction builder**) and a group (**Game
  prep**, **Builders**, **Reviewers**). Titles are also sent to MCP clients,
  so clients that show them list prompts by name instead of `gr_session_prep`.
- **Prompt side panel.** Clicking a prompt on a connection's Prompts tab opens
  a panel with its on/off switch, description, a **Try it** form and its last
  20 calls. The open prompt is in the page address (`?prompt=…`).
- **Better prompt form**, in the panel and the Testing Playground: large boxes
  for arguments that take pasted documents or notes, one-click suggestions for
  arguments with common values (tone, faction type, power level, module
  length, relationship to players — free text still allowed), required
  arguments checked before previewing, and **Show MCP request** (the
  `prompts/get` JSON).
- **Readable results.** Each rendered message shows its role, length and a
  **Copy** button (**Copy all** for several), in a scrollable box.
- **Ctrl+K finds prompts by title** and opens them — admins on the prompt's
  panel, members in the Testing Playground (members get prompt results too
  now).
- **`GET /api/prompts/:connectionId/:promptName`** and
  **`POST /api/prompts/bulk`**; optional `title` / `category` on
  `PromptDefinition` and `multiline` / `suggestions` hints on
  `PromptArgumentDefinition` (see
  [Tech_Docs/07-Connector-SDK.md](Tech_Docs/07-Connector-SDK.md)).

### Changed
- **Prompts tab** shows prompts as grouped cards (title, name, short
  description, argument counts, on/off switch) instead of a wide table, with
  **Enable all** / **Disable all**.
- **Testing Playground's Prompts mode** lists prompts by title, grouped by
  connection and kind, and keeps the mode and chosen prompt in the page
  address. **Run prompt** is now **Preview prompt**, with a note that
  previewing never changes anything or sends anything to an AI model.

## [1.6.4] - 2026-09-30

Adds quick search and smarter tool forms. See
[Docs/03-User-Guide.md](Docs/03-User-Guide.md#search-ctrlk).

### Added
- **Search (Ctrl+K / ⌘K).** Jump to any page, connection, tool or prompt by
  typing part of its name, what it acts on or what it does. Also opened from
  **Search** in the sidebar (or the phone header). Admins land on the tool's
  side panel; members land on the tool in the Testing Playground.
- **Show MCP request** under every tool form: the `tools/call` JSON an MCP
  client would send with your inputs, with **Copy request**. Results get
  **Copy result**, and JSON results are pretty-printed.

### Changed
- **Tool forms use the right control for each input.** Number boxes for
  numbers, dropdowns for fixed choices, a checkbox (or a **(not set)** dropdown
  when optional) for true/false, and JSON boxes whose grey text lists every
  field you can include. **Insert required fields** fills in the minimum.
  Applies to both the Testing Playground and the tool side panel.
- **Fields are checked before running.** Missing required fields, invalid
  numbers and bad JSON are highlighted instead of sending the call.
- **Testing Playground** groups tools by connection in its dropdown and keeps
  the chosen tool in the page address.

### Fixed
- **Blank optional fields were sent as empty strings** (and blank optional
  true/false fields as `false`). They're now left out of the call, as an MCP
  client would.

## [1.6.3] - 2026-09-30

Reorganizes the Web UI around connections. Each connection gets its own page
with its tools, prompts, activity and settings, and the sidebar is regrouped.
See [Docs/02-Admin-Guide.md](Docs/02-Admin-Guide.md#a-connections-page).

### Added
- **Connection pages** (`/connections/<id>`) with five tabs: **Overview**
  (health, **Test now**, tools and prompts on, recent calls), **Tools** (the
  grid and side panel, for this connection), **Prompts**, **Activity** (this
  connection's calls only) and **Settings** (name, base URL, API key,
  enable/disable, delete).
- **Phone layout.** Below tablet width the sidebar folds behind a **Menu**
  button, and wide tables scroll sideways instead of stretching the page.
- **`GET /api/connections/:id`**, and an optional `?connectionId=` filter on
  `GET /api/tools` and `GET /api/prompts`.

### Changed
- **Sidebar regrouped.** Overview, Activity and Testing Playground at the top;
  **Configure** with Connections and a link (with a health dot) for each
  connection; **Access** with Tokens, OAuth Clients and Users; then Account.
- **The global Tools and Prompts pages are gone** — they're tabs on each
  connection page now. Old `/tools` and `/prompts` links redirect, and 1.6.2
  links to a tool (`/tools?tool=…`) open that tool on its connection page.
- **Dashboard is now Overview, and Logs is now Activity.** Their addresses
  (`/` and `/logs`) are unchanged. Admins can click a connection on Overview
  to open its page.
- **Connections page** shows each connection as a card linking to its page;
  **Add connection** opens the form, and a new connection's page opens once
  it's added.
- **Changing a connection's base URL no longer needs the API key again.**
  `PATCH /api/connections/:id` now merges `config` over the stored settings
  instead of replacing them, so a blank API key keeps the current one.

## [1.6.2] - 2026-09-30

Adds a side panel to the **Tools** page, so everything about one tool is in
one place. See [Docs/02-Admin-Guide.md](Docs/02-Admin-Guide.md#tools).

### Added
- **Tool side panel.** Clicking a tool on the Tools page opens a panel with
  its on/off switch, description, inputs (type, required, allowed values), a
  **Try it** form that runs it like the Testing Playground, and its last 20
  calls. Tools that create, change or delete data warn before you run them.
  The open tool is in the page address (`/tools?tool=…`) so you can link to
  it; **Esc** closes the panel.
- **`GET /api/tools/:connectionId/:toolName`** — one tool's input schema,
  connection state and recent calls, for the panel.

### Changed
- **Clicking a tool pill opens its panel** instead of turning it on or off.
  Use the panel's switch, the row switches or the presets to turn tools on
  and off.
- The Testing Playground and the panel share one **Try it** form, and its
  labels are now linked to their fields for screen readers.

### Fixed
- **MCP clients saw version `1.5.1`** for every release since then. The
  server now reports the version from the root `package.json`.
- **Type errors in the Logs page** that made `pnpm typecheck` fail.

## [1.6.1] - 2026-09-30

Redesigns the **Tools** page for the 140-odd tools the two connectors now
offer. See [Docs/02-Admin-Guide.md](Docs/02-Admin-Guide.md#tools).

### Changed
- **Tools page is a grid.** Each connection's tools are grouped into rows by
  what they act on (Campaign, Encounter, Person, Research task…) and columns
  by what they do: **Read**, **Create & edit**, **Delete**. Each tool is a
  pill you click to turn on or off; hover for its full name and description.
  About 65 table rows per connection become about 15.
- **Row switches and presets.** A checkbox turns a whole row on or off, and
  each connection has **Enable all**, **Read-only** and **Disable all**.
  Read-only leaves only the Read column on.
- **Search and filter.** Search by tool or row name, and filter to enabled or
  disabled tools.

### Added
- **MCP tool annotations.** Read tools are sent with `readOnlyHint: true` and
  delete tools with `destructiveHint: true`, so MCP clients can tell which
  tools only look things up.
- **`category` and `access` on `ToolDefinition`** (both optional) and
  `describeTool()`, which derives them from the tool name when they're not
  set. See [Tech_Docs/07-Connector-SDK.md](Tech_Docs/07-Connector-SDK.md).
- **`POST /api/tools/bulk`** — turn many tools of one connection on or off in
  one transaction.

### Fixed
- Wide page content no longer pushes the whole admin UI sideways; it scrolls
  inside the main area instead.

## [1.6.0] - 2026-09-30

Catches the Family Tree connector up with Geektastic Family Tree v2.1.0's
API. Every new tool and field notes that it needs v2.1.0; the existing
tools keep working against older Family Tree versions. See
[Docs/07-FT-Tools-Reference.md](Docs/07-FT-Tools-Reference.md).

### Added
- **Face tag tools** — `ft_list_face_tags`, `ft_tag_person_in_media` (a
  person plus the box around their face, as 0–1 fractions of the image;
  tagging someone again moves their box, and tagging attaches the photo to
  them) and `ft_delete_face_tag`. `ft_get_media` now returns the photo's
  `tags`, and `ft_get_person`'s media items carry `face_tag` and
  `tagged_people`.
- **Research task links and search log** — `ft_link_research_task` /
  `ft_unlink_research_task` (more people and sources on one task), and
  `ft_log_search_attempt` / `ft_delete_search_attempt` (what was searched
  and the result, including not found). `ft_create_research_task` accepts
  `individual_ids`/`source_ids`; `ft_get_research_task` returns
  `linked_people`, `linked_sources`, `search_attempts` and `notes`.
- **Research task priority and due date** — `priority` and `due_date` on
  create and update, and `ft_list_research_tasks` filters by `priority`,
  `overdue` and `individual_id`.

### Fixed
- **`ft_update_research_task` could wipe fields.** Its fields were all
  optional, but Family Tree's `PUT` replaced title, description and status
  together: leaving out `title` failed with a `422`, and leaving out
  `description` or `status` blanked the description or reset the status
  to `open`. The client now reads the task and merges your changes before
  sending, so only the fields you pass change — against any Family Tree
  version (v2.1.0 also made `PUT` a partial update on its side).

## [1.5.7] - 2026-08-07

### Added
- **`gr_import_player_character`/`gr_refresh_player_character` responses now
  carry a `warning` field** (new `GrPlayerCharacterImportResult` type in
  `client.ts`) — the portrait download is always best-effort and never fails
  the character import/refresh itself, but a failure was previously
  swallowed with no way to tell why. `warning` is `null` when the portrait
  came through fine or there wasn't one to fetch, otherwise a human-readable
  reason (a common cause: D&D Beyond's avatar CDN independently blocking
  GR's server, distinct from the character JSON fetch itself succeeding).
  Both tools' descriptions now tell the model to check it. Requires GR
  `geektastic-realms` v2.20.6. See
  [Docs/05-GR-Tools-Reference.md](Docs/05-GR-Tools-Reference.md).

## [1.5.6] - 2026-08-07

### Added
- **`raw_json` fallback on `gr_import_player_character`/`gr_refresh_player_character`**
  — GR's own server-side fetch from D&D Beyond can be blocked by their
  Cloudflare bot protection (confirmed happening for cloud-hosted GR
  instances, unrelated to a character's privacy setting). Both tools now
  accept an optional `raw_json` field: fetch
  `https://character-service.dndbeyond.com/character/v5/character/{id}`
  yourself and pass the response through instead of GR fetching it — an MCP
  client's own outbound request isn't subject to the same block. Each tool's
  description now tells the model to do exactly this when it sees an HTTP
  403 error. Requires GR `geektastic-realms` v2.20.2. See
  [Docs/05-GR-Tools-Reference.md](Docs/05-GR-Tools-Reference.md).

## [1.5.5] - 2026-08-07

### Added
- **Player Characters tools (Roadmap 3.9 Phase B)** — `gr_list_player_characters`,
  `gr_get_player_character`, `gr_import_player_character` (takes a D&D Beyond
  character URL or bare numeric ID via `source`, not raw fields — re-importing
  an already-imported character updates it in place), `gr_update_player_character`
  (manual-override fields only: `player_name`/`notes`/`campaign_id`), and
  `gr_refresh_player_character` (re-fetch from D&D Beyond, always preserving
  the manual-override fields), plus `gr_delete_player_character`. World-scoped,
  same shape as the roll-table world library — no `module_id` involved.
  Requires GR `geektastic-realms` v2.19.0. See
  [Docs/05-GR-Tools-Reference.md](Docs/05-GR-Tools-Reference.md).

## [1.5.4] - 2026-08-07

### Added
- **Documented GR's new Act/Chapter/Scene hierarchy dependency** — `sectionSchema`'s
  `parent_id` field now `.describe()`s the rule (a Chapter's `parent_id` must point
  at an Act, a Scene's at a Chapter; GR returns `422` otherwise), and
  `gr_create_section`/`gr_update_section`'s tool descriptions reference it —
  `gr_update_section` in particular notes that GR validates the *final*
  type/parent combination, not just whichever field a given call changes. Also
  added to `Docs/05-GR-Tools-Reference.md`. No schema shape change and no new
  capability — GR (v2.17.6) added the actual enforcement; this keeps the tool
  descriptions accurate so a model doesn't have to discover the rule via a
  rejected call.

## [1.5.3] - 2026-08-02

### Added
- **Documented Geektastic Realms' rich-text formatting convention** — every
  `body_html`/`text`-shaped field's Zod schema now `.describe()`s what HTML
  it actually supports: standard tags, six GR-specific styled callout blocks
  (read-aloud, DM note, encounter block, treasure, boxed text, DM secret —
  all just `<div class="...">` wrappers the sanitizer's allow-list already
  preserves), and, for a section's own `body_html` only, four
  reference-embed blocks that expand into live encounter/handout/roll-table/
  quest cards. None of this was new capability — GR's HTML sanitizer has
  always preserved this exact markup, since it's the same HTML the web
  app's own block editor produces — it just wasn't documented anywhere an
  MCP client could discover it. New
  [Docs/09-GR-Rich-Text-Formatting.md](Docs/09-GR-Rich-Text-Formatting.md)
  is the full reference with examples; `gr_create_section`'s tool
  description and `Docs/05-GR-Tools-Reference.md` both link to it.

## [1.5.2] - 2026-08-02

### Added
- **`gr_get_campaign` now returns a campaign's module list and rollup stats**
  (Roadmap 3.7 Phase D) — `modules` (id/title/slug/status) and `stats`
  (`sections_total`/`sections_done`/`sections_in_progress`, `session_count`,
  `last_played_on`), aggregated across every adventure in the campaign.
  `gr_create_campaign`/`gr_update_campaign` return the same richer shape;
  `gr_list_campaigns` stays lightweight.
- **`gr_list_quest_items`/`gr_get_quest_item`/`gr_create_quest_item`/
  `gr_update_quest_item`/`gr_delete_quest_item` all gained an optional
  `campaign_id`**, alongside the existing `module_id` (now also optional) —
  pass whichever scope the item belongs to. Lets a quest/secret live on a
  whole campaign instead of one adventure, for threads that span multiple
  modules (a season-long villain arc). Matches the precedent
  `gr_create_roll_table` already set for optional `module_id` (module-scoped
  vs. world-level), rather than adding a parallel set of campaign-only tools.
  A campaign-scoped item never has a `section_id`. Built against new GR-side
  endpoints under `/api/v1/campaigns/{id}/quest-items` — the existing
  module-scoped endpoints and this package's own module-scoped call sites are
  completely unchanged.

## [1.5.1] - 2026-07-31

### Added
- **`gr_list_categories`** — lists a world's entry categories (NPCs, Factions,
  Locations, etc.) with each one's full custom field schema: key, label,
  type, required, `writable` (false for image/gallery/map — file-upload
  fields with no JSON equivalent in `custom_fields`), `options`
  (select/multiselect), and `reference_category_id` (reference). Gives the
  model the schema it needs before calling `gr_create_entry`/`gr_update_entry`
  without already knowing a world's category setup. Built against a new
  `GET /api/v1/categories` on the Geektastic Realms side (`entries` scope,
  same as the existing entry tools). See
  [Docs/05-GR-Tools-Reference.md](Docs/05-GR-Tools-Reference.md).

## [1.5.0] - 2026-07-29

### Added
- **Campaign Builder prompts (Phase 8).** Six new MCP prompts converting the
  `dm-campaign-builder` Claude Code skill's six modes into standalone,
  argument-driven prompts usable from any MCP client, not just Claude Code:
  `campaign_arc_builder`, `campaign_arc_reviewer`, `campaign_faction_builder`,
  `campaign_faction_reviewer`, `campaign_module_builder`,
  `campaign_module_reviewer`. Unlike the four existing prompts
  (`gr_session_prep` etc.), these read no live Geektastic Realms data — each
  is a static instructional template (transcribed verbatim from that skill's
  SKILL.md) plus the caller's argument values interpolated in, bundled onto
  the existing `geektastic-realms` connector (`src/geektastic/campaign/`)
  rather than a new connector, so using them needs no extra field-less
  "connection" in the dashboard. `campaign_module_reviewer` includes the
  source skill's villain-offer workflow verbatim. See
  [Docs/08-GR-Prompts-Reference.md](Docs/08-GR-Prompts-Reference.md) and
  [Tech_Docs/07-Connector-SDK.md](Tech_Docs/07-Connector-SDK.md).

## [1.4.5] - 2026-07-29

### Added
- **Related Articles** — 5 new Geektastic Realms tools:
  `gr_list_related_articles` / `gr_get_related_article` /
  `gr_create_related_article` / `gr_update_related_article` /
  `gr_delete_related_article`. A "related article" links an existing entry to
  a module, optionally attributed to a section — the same feature the GR web
  app calls "Related Articles," previously web-app-only. Required a
  corresponding new general-purpose API surface on the Geektastic Realms side
  (`Api\RelatedArticleController`, `GET/POST /api/v1/modules/{id}/related-articles`,
  `GET/PATCH/DELETE .../related-articles/{linkId}`) — see that project's
  CHANGELOG.md and Tech_Docs/API.md. `gr_get_module`'s outline and
  `gr_get_section`'s full detail both now also include `related_articles`
  (module-level/per-section stubs in the outline, full detail in section
  detail — mirroring exactly how Handouts/Roll Tables already split).
  Section-attributed links roll up into the module's own list, matching the
  web app's existing "roll up to the adventure-level panel" behavior — no new
  rollup behavior invented, just exposed. See
  [Docs/05-GR-Tools-Reference.md](Docs/05-GR-Tools-Reference.md) "Related
  articles" and
  [Tech_Docs/07-Connector-SDK.md](Tech_Docs/07-Connector-SDK.md).

## [1.4.4] - 2026-07-28

### Added
- **Structured Activities & Feature Details field coverage (Phase 7.2, GR
  Roadmap 2.8, general API added in GR `geektastic-realms` v2.0.0–v2.0.2).** No
  new tools — `featureSchema`/`itemSchema` (used by `gr_create_statblock`/
  `gr_update_statblock`/`gr_get_statblock`) gained fields, same pattern as
  Phase 7.1's spellcasting fields. `featureSchema` gained `level`,
  `repeatable`, `is_magical`/`is_trait`, and `uses` (`{max,
  recovery_period}`); both `featureSchema` and `itemSchema` gained
  `activities[]` — structured Attack/Check/Damage/Heal/Save activities
  (activation, range, target, type-specific fields, and one or more
  `damage_parts` — `{formula, damage_type}` — on Attack/Save/Damage/Heal, so a
  poisoned dagger's Attack activity can carry both its weapon damage and a
  poison coating as separate parts). Deliberately no "cast" `activity_type` —
  Innate Spellcasting's Cast activities are generated entirely on the Foundry
  Connect module side from the existing `spells[]` list once spells are
  cloned during sync, not sent by any client. See
  [Docs/05-GR-Tools-Reference.md](Docs/05-GR-Tools-Reference.md) "Stat
  blocks".

## [1.4.3] - 2026-07-25

### Added
- `gr_list_quest_items` / `gr_get_quest_item` / `gr_create_quest_item` /
  `gr_update_quest_item` / `gr_delete_quest_item` — GR's Quest Log (Roadmap
  3.3, general API added in GR `geektastic-realms` v1.35.4): short index-card
  **quests** and **secrets/clues** for a module, each with a title, rich-text
  description, status (`unrevealed` / `revealed` / `resolved`), and optional
  links to an entry/section/revealing session. `gr_list_quest_items` is
  lightweight (no rich-text body); `gr_get_quest_item` returns full detail
  with resolved link titles.

## [1.4.2] - 2026-07-24

### Added
- `gr_get_current_date` / `gr_set_current_date` — GR's world-level current
  in-world date (GR `geektastic-realms` v1.35.0, Roadmap 3.6): a pointer to
  "now" in the campaign calendar, settable from the web app's Calendar page.
  Lets a client date newly-generated journal-style content (session recaps,
  history events) correctly. Requires `history` scope. `gr_set_current_date`
  overwrites the pointer — it does not append a log entry.
- `gr_create_session` / `gr_update_session` / `gr_get_session` now support an
  optional in-world date stamp on a session log — `age_id`/`year_in_epoch`/
  `month_number`/`day`, the same shape as a history event's date fields.
  Independent of `played_on` (the real-world date) and of the world's
  current-date pointer — logging a session doesn't move "now" forward.

## [1.4.1] - 2026-07-24

### Changed
- Documented two Geektastic Family Tree platform changes that landed since
  the connector was last updated (`v0.22.0`–`v0.25.0`) — no schema/endpoint
  changes were needed since neither altered `/api/v1/*`'s shape, only what
  it returns/allows for a given token:
  - **Living-person privacy** (`v0.22.0`) — a living person's private
    details are redacted for viewer/contributor-role tokens; noted on
    `ft_get_person` and in `Docs/07-FT-Tools-Reference.md`.
  - **API token access level + expiry** (`v0.25.0`) — Family Tree tokens can
    now be scoped **read-only** and given an expiry date; `ft_get_gaps_report`/
    `ft_get_duplicates_report` now require editor/admin role (403 otherwise).
    `Docs/02-Admin-Guide.md` now recommends creating the Family Tree
    connection's token **read-only**, matching Family Tree's own documented
    guidance for "a research assistant (e.g. an MCP server)" — a read-only
    token gets a clean 403 on any write before it reaches an endpoint, so
    the connector can never mutate tree data unless deliberately given a
    full-access token.
  - Confirmed via `geektastic-family-tree/CHANGELOG.md` and `docs/API.md`'s
    own git history that no other release between `v0.18.0` and the current
    `v1.6.2` touched the JSON API's documented surface — every other feature
    in that range (task priorities/due dates, checklist dismissals, external
    search links, search attempt log, task findings notes) is web-UI-only.

## [1.4.0] - 2026-07-23

### Added
- **MCP Prompts support** (ROADMAP.md Phase 8, part 1) — a second MCP
  capability alongside Tools. Connectors can now optionally contribute
  `PromptDefinition`s (`AppConnector.getPrompts?`) in addition to tools;
  `packages/connectors/src/registry.ts` gained `aggregatePrompts()` mirroring
  `aggregateTools()`, and `mcp/server.ts`'s `buildMcpServer()` registers them
  via the SDK's `registerPrompt`, wiring up `prompts/list`/`prompts/get`
  automatically. New Prisma models `PromptSetting`/`PromptCallLog` mirror
  `ToolSetting`/`ToolCallLog` (kept as separate tables rather than folding
  prompts into the existing tool tables — lower-risk, and consistent with
  every prior purely-additive phase in this changelog). New admin API
  (`/api/prompts`, `/api/prompt-logs`, `/api/playground/prompts*`) and Web UI
  (a new **Prompts** admin page; a Tool/Prompt tab on the Testing Playground
  and the Logs page) mirror the existing Tools surface.
- **Four Geektastic Realms prompts** (`packages/connectors/src/geektastic/prompts.ts`),
  each actively fetching bounded context via the existing
  `GeektasticRealmsClient` before handing the model a task:
  - `gr_session_prep` — reads a module's outline plus its most recent session
    log, then asks the model to pull the next unplayed section(s) itself and
    draft a full prep sheet.
  - `gr_recap_writer` — turns raw session notes into a polished player recap
    plus a DM-facing continuity list, using the previous session's recap for
    continuity if a `module_id` is given.
  - `gr_statblock_from_description` — turns a natural-language creature
    concept into a CR-calibrated stat block design brief, ready for
    `gr_create_statblock`.
  - `gr_populate_encounter` — searches existing stat blocks and asks the
    model to pick a CR-budget-balanced adversary roster, ready for
    `gr_create_encounter`.
  - Unlike tools, MCP prompt arguments are always plain strings on the wire,
    and `GetPromptResult` has no `isError` convention — a failed prompt call
    is logged to `PromptCallLog` and then rethrown, letting the MCP SDK
    surface a proper JSON-RPC error rather than a "successful" result with an
    error message baked into it.
- New docs: `Docs/08-GR-Prompts-Reference.md` (end-user reference for the
  four prompts); `Tech_Docs/04-MCP-Protocol.md`, `07-Connector-SDK.md`
  (including a codified "response-size discipline" convention for prompt
  handlers), `02-Data-Model.md`, and `03-API-Reference.md` all gained Prompts
  coverage.

## [1.3.4] - 2026-07-23

### Added
- `gr_create_roll_table`, `gr_update_roll_table`, `gr_list_roll_tables`, and
  `gr_get_roll_table` now support the world-level roll table library (GR
  `geektastic-realms` v1.34.2, Roadmap 3.4) — omit `module_id` to create/read/update
  a table in the world's shared library instead of inside one module. A world-level
  table has no `section_id` and is embeddable via `/rolltable` into any module in
  the world. Previously `module_id` was required, so there was no way to create a
  table at the world level through the MCP server at all.

## [1.3.3] - 2026-07-22

### Added
- `spellcastingSchema.caster_level` (1-20, GR `geektastic-realms` v1.29.0) — the
  spellcaster's level, e.g. the "10" in "Eryssa is a 10th-level warlock."
- `statblockSchema.saving_throw_proficiencies` — six booleans (`str`/`dex`/`con`/
  `int`/`wis`/`cha`), always present unlike `spellcasting`. Whole-object on write:
  omit the key to leave unchanged, or post it to set exactly those six (any ability
  missing from the object becomes `false`).

## [1.3.2] - 2026-07-22

### Fixed
- `spellcastingSchema.ability` is now optional (GR `geektastic-realms` v1.28.1) — GR
  found its own API was silently dropping `spellcasting.description` whenever no
  ability was set, since it required both together server-side. A client can now
  post `spellcasting: { description: "..." }` alone.

## [1.3.1] - 2026-07-22

### Added
- `spellcastingSchema` gained a `description` field (GR `geektastic-realms` v1.28.0)
  — a plain-text spellcasting summary, e.g. "Eryssa is a 10th-level warlock…",
  round-tripped alongside `ability`/`save_dc_override`/`attack_override` through
  `gr_create_statblock`/`gr_update_statblock`/`gr_get_statblock`.

## [1.3.0] - 2026-07-22

### Added
- **Structured spellcasting on `gr_create_statblock`/`gr_update_statblock`/
  `gr_get_statblock`** — GR shipped `spellcasting`/`spells` on stat blocks
  (Foundry VTT integration Stage 14) across `geektastic-realms` v1.25.0–v1.27.0,
  the last of which added the `/api/v1/statblocks` equivalent this connector talks
  to. `statblockSchema` now accepts an optional `spellcasting` object
  (`ability`/`save_dc_override`/`attack_override`) and an optional `spells[]` array
  (`name`/`level`/`usage_type`/`uses_per_day`, `usage_type` one of `slot`, `pact`,
  `at_will`, `per_day`). Same replace-all semantics as `features`/`items` — omitting
  `spells` on update clears it. See `Docs/05-GR-Tools-Reference.md` "Stat blocks".

## [1.2.0] - 2026-07-17

### Added
- **24 new Geektastic Realms tools** (`packages/connectors/src/geektastic/`),
  closing every gap tracked in `ROADMAP.md` Phase 7 against the GR API
  shipped in `geektastic-realms` v1.18.0–1.19.0:
  - **Roll tables**: `gr_list_roll_tables` / `gr_get_roll_table` /
    `gr_create_roll_table` / `gr_update_roll_table` — the single most
    generative-AI-friendly content type (wandering monsters, loot, rumors).
    List is lightweight (no rows); `gr_get_roll_table` returns full detail.
    Sending `rows` on update replaces the entire list, matching the
    `adversaries` semantics already established for encounters.
  - **Campaign writes**: `gr_create_campaign` / `gr_update_campaign`
    (campaigns were read-only through this connector until now).
  - **Individual reads**: `gr_get_encounter` / `gr_get_handout` — fetch one
    by id without pulling the whole section.
  - **Session logs**: `gr_list_sessions` / `gr_get_session` /
    `gr_create_session` / `gr_update_session` — write a session recap from a
    DM's notes, or read past sessions for "previously on…" continuity.
    Sending `sections_covered` on update replaces the entire list.
  - **World history**: `gr_list_eras` / `gr_get_era` / `gr_create_era` /
    `gr_update_era` and `gr_list_events` / `gr_get_event` / `gr_create_event` /
    `gr_update_event`. These require the connection's token to carry GR's new
    `history` resource scope (separate from `entries`/`modules`/`campaigns`/
    `foundry`) — a 403 here most likely means that scope hasn't been granted.
  - **Deletes**: `gr_delete_entry` / `gr_delete_section` /
    `gr_delete_encounter` / `gr_delete_handout` — all four are irreversible;
    disable them individually under **Tools** if a deployment shouldn't allow
    deletion at all.
  - `client.ts` gained matching typed methods/interfaces (`GrRollTable`,
    `GrSession`, `GrEra`, `GrHistoryEvent`, `GrOkResponse`, ...); `index.ts`
    gained typed Zod schemas for each new resource. Total GR tool count:
    22 → 46. See [Docs/05-GR-Tools-Reference.md](Docs/05-GR-Tools-Reference.md).

## [1.1.2] - 2026-07-16

### Added
- `ft_add_child` / `ft_update_child_relation`'s `father_relation`/
  `mother_relation` now accept `no_relation` alongside `birth`/`adopted`/
  `foster`/`step`/`unknown`, matching Geektastic Family Tree's `v0.18.0`
  addition. Unlike `unknown` (a relation exists but isn't known),
  `no_relation` means that parent isn't related to the child at all — the
  child stays linked into the family, but is excluded from that side's
  pedigree/descendant/relationship calculations on the Family Tree side.

## [1.1.1] - 2026-07-16

### Added
- `ft_list_notes` / `ft_create_note` now accept `surname` (a plain name
  string, e.g. `"McConnell"`) as an alternative owner to the existing
  `event_id`/`individual_id`/`family_id`/`source_id`/`repository_id`/
  `place_id`/`media_id` fields, matching Geektastic Family Tree's `v0.17.1`
  API addition (surname notes aren't a table-backed entity — matched against
  `names.surname` — so no new tool was needed, just a schema update in
  `packages/connectors/src/family-tree/index.ts`).

## [1.1.0] - 2026-07-16

### Added
- **Geektastic Family Tree connector** (`packages/connectors/src/family-tree/`),
  the second app connector after Geektastic Realms — registered in
  `packages/connectors/src/registry.ts`, no server-side changes needed since
  connections/tools/UI are all connector-agnostic already.
  - `family-tree/client.ts` — REST client against `geektastic-family-tree/docs/API.md`'s
    `/api/v1/*`, mirroring the Geektastic Realms client's shape (bearer token,
    JSON error parsing).
  - `family-tree/index.ts` — 69 `ft_*` tools covering trees, people (+ names,
    pedigree, descendants), families (+ children), events, places, sources,
    repositories, citations, notes, media (metadata/delete only — file upload
    is multipart/form-data and stays a web-app-only action), research tasks,
    DNA matches, and the search/relationship/gap/duplicate research tools.
  - `healthCheck` calls `GET /trees` and reports how many trees the
    connection's token can access.
  - `apps/web/src/pages/Connections.tsx` generalized its baseUrl+apiKey quick-add
    form (previously hardcoded to `geektastic-realms`) to a small per-connector
    lookup table so both known connector types get the guided form instead of
    the raw-JSON fallback.
  - New `Docs/07-FT-Tools-Reference.md`; `Docs/02-Admin-Guide.md` and
    `Docs/README.md` updated to cover adding a Family Tree connection.
  - Not yet exposed as tools: media upload/replace (multipart file upload).

## [1.0.5] - 2026-07-08

### Added
- `gr_create_encounter` / `gr_update_encounter` now accept an `adversaries`
  array (`{ entry_id, quantity }`) to set which creatures are in the fight,
  matching a corresponding change on the Geektastic Realms side
  (`Api\EncounterController` now validates and stores adversary links).
  Sending `adversaries` on update **replaces the whole list**, not a
  diff/append — find candidate `entry_id`s with `gr_search_statblocks` first.
  Every encounter returned by `gr_create_encounter`, `gr_update_encounter`,
  and `gr_get_section` now includes a resolved `adversaries` array
  (`{ entry_id, name, category, quantity }`).

## [1.0.4] - 2026-07-07

### Fixed
- `gr_get_module` could return a response large enough (hundreds of KB on a
  module with dozens of scenes) to exceed tool-response size limits outright,
  making some modules effectively unreadable through the MCP server. Matches a
  corresponding change on the Geektastic Realms side: `gr_get_module` now
  returns a lightweight outline (no `body_html`; encounters/handouts are
  name-only stubs) instead of the full tree.

### Added
- `gr_get_section` — fetch one Act/Chapter/Scene/Appendix's full content
  (body, complete encounters/handouts, one level of lightweight children) by
  module id + section id, now that `gr_get_module` no longer includes it.
- `gr_search_sections` — find a section by title across every module in a
  world without already knowing which module it's in.

## [1.0.3] - 2026-07-07

### Added
- **14 new tools** covering generic lore entries and adventure modules, against the
  Geektastic Realms API's new `gr-entry-v1`/`gr-module-v1` endpoints:
  - `gr_search_entries` / `gr_get_entry` / `gr_create_entry` / `gr_update_entry` —
    any category's lore entries (not just statblocks), with a `custom_fields`
    object keyed by each field's stable `key`. Zod schema uses a loose
    `z.record(z.string(), z.unknown())` for `custom_fields` since a category's
    field set is arbitrary and unknown at connector-build-time.
  - `gr_list_modules` / `gr_get_module` / `gr_create_module` / `gr_update_module`
  - `gr_create_section` / `gr_update_section` — Acts, Chapters, Scenes, Appendices
  - `gr_create_handout` / `gr_update_handout`
  - `gr_create_encounter` / `gr_update_encounter`
  - `client.ts` gained matching typed methods/interfaces (`GrEntryDetail`,
    `GrModuleDetail`, `GrSection`, `GrHandout`, `GrEncounter`, ...); `index.ts`
    gained typed Zod schemas for entry/module/section/handout/encounter (the
    fixed fields are fully known ahead of time, unlike `custom_fields`).
- Roll Tables remain unexposed — noted as a gap in `ROADMAP.md`.

## [1.0.2] - 2026-07-06

### Fixed
- `POST /api/auth/login` calls `req.session.regenerate()` (correctly, to prevent
  session fixation), which wipes the session's `csrfToken` along with everything
  else — but the frontend kept using its old cached CSRF token, so the very first
  CSRF-protected request after a login (e.g. the Testing Playground, or approving
  an OAuth consent screen reached via the post-login redirect) failed with
  "Invalid or missing CSRF token" until the page was reloaded. The login response
  now includes a freshly-generated `csrfToken` for the new session
  (`apps/server/src/api/auth.routes.ts`), and the client updates its cached token
  from that response immediately (`apps/web/src/api/client.ts`'s new
  `setCsrfToken`, called from `AuthContext.login()`) instead of waiting for a
  request to fail first.

## [1.0.1] - 2026-07-06

### Fixed
- `GET /oauth/consent` returned "Cannot GET /oauth/consent" instead of loading the
  consent screen. The page is client-side (React Router, `apps/web`), reached via a
  redirect from `GET /oauth/authorize`, but the server's SPA catch-all in
  `apps/server/src/index.ts` blanket-excluded every `/oauth/*` path (reserving that
  prefix for the OAuth API routes), so the request fell through to Express's default
  404 instead of serving `index.html`. Added an explicit `GET /oauth/consent` route
  ahead of that exclusion.

## [1.0.0] - 2026-07-06

### Added
- **OAuth 2.1 authorization server support**, so the MCP endpoint can be added as a
  Claude.ai / Claude Desktop "Custom Connector" (which requires OAuth — unlike Claude
  Code CLI, which already worked via a manually-configured static Bearer token and
  continues to work unchanged).
  - New endpoints: `/.well-known/oauth-authorization-server` and
    `/.well-known/oauth-protected-resource` (discovery), `POST /oauth/register`
    (Dynamic Client Registration, RFC 7591 — lets Claude self-register with no manual
    Client ID needed), `GET /oauth/authorize` + `POST /oauth/authorize/decision`
    (login + consent screen), `POST /oauth/token` (authorization_code and
    refresh_token grants, RFC 6749-shaped errors, form-urlencoded body).
  - PKCE (S256) is mandatory; public clients only for v1 (no client secret storage),
    matching how Claude's DCR/CIMD clients authenticate.
  - Missing/invalid MCP tokens now get a `WWW-Authenticate: Bearer
    resource_metadata="..."` header on the `401`, which Claude needs to auto-discover
    the OAuth flow — this is the one visible change to the existing static-token path
    and is harmless/additive (Claude Code CLI ignores headers it doesn't use).
  - New admin **OAuth Clients** page (mirrors the existing Tokens page) for manually
    pre-registering a client and getting a Client ID to paste into a connector's
    advanced settings, for cases where DCR doesn't apply.
  - New required env var `PUBLIC_BASE_URL` (the server's own externally-reachable
    origin) — needed for the discovery metadata and `iss` parameter, which must be
    absolute URLs. Added to `.env.example` and `docker-compose.yml`.
  - New Prisma models: `OAuthClient`, `OAuthAuthorizationCode`, `OAuthAccessToken`,
    `OAuthRefreshToken`; added `oauthAccessTokenId` to `ToolCallLog` (its existing
    `tokenId` column is FK'd to `McpToken` only and can't hold an OAuth token's id).
  - Added `scripts/verify-oauth.sh` — simulates the full DCR → authorize → consent →
    token exchange → `/mcp` call → refresh-rotation dance via curl, without needing a
    real Claude.ai account.
  - Verified with a local build (portable Node + full 4-package build chain + web
    typecheck, all exit 0) and a runtime smoke test of the compiled server (env
    validation and all new module imports resolve; fails only at the expected point —
    no local Postgres available here to run the full curl-based flow end-to-end, see
    `scripts/verify-oauth.sh` for that against a real deployment).
- Initial project scaffold implementing Phases 1–5 of [ROADMAP.md](ROADMAP.md):
  - pnpm monorepo: `apps/server`, `apps/web`, `packages/shared`, `packages/connectors`.
  - `AppConnector` / `ToolDefinition` abstraction and registry (`packages/connectors`) for
    plugging in applications beyond Geektastic Realms.
  - Geektastic Realms connector with a REST client and initial tool set (`gr_search_statblocks`,
    `gr_get_statblock`, `gr_create_statblock`, `gr_update_statblock`, `gr_list_campaigns`,
    `gr_get_campaign`) — later replaced with a real implementation, see "Changed" below.
  - Express backend (`apps/server`) with Prisma/PostgreSQL: session-based multi-user auth with
    `admin`/`member` roles, admin-managed user accounts, AES-256-GCM secret encryption, CSRF
    protection, and rate limiting on login and the MCP endpoint.
  - MCP Streamable HTTP endpoint (`/mcp`) with bearer-token auth, dynamic tool aggregation from
    enabled connections/tools, and tool-call logging.
  - Management REST API (`/api`) covering auth, users, connections, tools, tokens, logs,
    dashboard summary, and a testing playground that reuses the same tool-handler path as `/mcp`.
  - React + Vite + Tailwind admin UI (`apps/web`): login, dashboard, connections, tools,
    tokens, testing playground, logs, users, and profile pages, with role-based visibility.
  - Multi-stage `Dockerfile` (`node:22-alpine`) and `docker-compose.yml` (app + official
    `postgres:16-alpine`) for Portainer-based deployment.
  - `ROADMAP.md` and `README.md` documenting architecture, decisions, setup, and known gaps.

### Changed
- Replaced the placeholder Geektastic Realms connector with a real
  implementation against `geektastic-realms/Docs/API.md`. Built on top of a
  parallel in-progress fix already on `main` (commit `88159a2`) that added a
  precise `gr-statblock-v1` Zod schema (`abilities`/`features`/`items` with
  the real enums from the docs) in place of the original catch-all — kept
  that schema and its `entry_id`/`category_id` snake_case field naming, and
  layered on:
  - All routes live under `/api/v1/` on the instance's root origin — the
    client now always prepends `/api/v1` itself, so the connection form's
    "Base URL" field just needs the instance's origin (no path suffix),
    with updated placeholder/help text to match.
  - `healthCheck` now surfaces the world name and Realms version in its
    detail message instead of a bare boolean.
  - Error responses now parse GR's real `{ ok: false, error: "..." }` body
    for a clean message instead of dumping raw response text.
  - `entry_id`/`category_id`/campaign `id` inputs use `z.coerce.number()` so
    an MCP client passing either a string or number both work.
  - Verified with a local build: the full four-package build chain and the
    web app's typecheck both exit 0.

### Fixed
- Session cookie never persisted after login (refresh required re-login; token
  creation, password change, and the logs page all failed with
  "Not authenticated"). The cookie's `secure` flag was tied to
  `NODE_ENV === "production"`, but the deployed stack sets `NODE_ENV=production`
  while exposing the app over plain HTTP with no TLS-terminating reverse proxy
  in front — browsers silently refuse to store or send back a `Secure` cookie
  over an insecure connection, so every request after login looked
  unauthenticated. Tied `cookie.secure` to `TRUST_PROXY` instead
  (`apps/server/src/auth/session.ts`): set `TRUST_PROXY=true` once a
  TLS-terminating reverse proxy is actually in front of the server to
  re-enable secure cookies.
- `Tokens.tsx` and `Logs.tsx` silently swallowed request errors (no visible
  feedback on a failed token creation or logs fetch), which is what made the
  cookie bug above look like nothing was happening. Both now surface the
  actual error message.
- Docker build failing on `pnpm install` inside Portainer with
  `process "/bin/sh -c pnpm install --frozen-lockfile || pnpm install" did not
  complete successfully: exit code: 1`:
  - Upgraded Corepack before enabling it (`npm install -g corepack@latest`) —
    `node:22-alpine`'s bundled Corepack can predate npm's signing-key rotation,
    causing `pnpm install` to fail with "Cannot find matching keyid".
  - Pinned `"packageManager": "pnpm@11.10.0"` in the root `package.json` so
    Corepack installs a known version instead of resolving "latest" itself.
  - Installed `openssl` in the Alpine base image, required by Prisma's query
    engine binaries on musl.
  - Verified every pinned dependency version in every `package.json` actually
    exists on the npm registry and that all `package.json` files are valid
    JSON — ruled out as causes.
  - Removed the `--frozen-lockfile || install` fallback (there's no committed
    lockfile, so the first attempt always failed pointlessly and could muddy
    the build log with two merged error outputs) in favor of a single, direct
    `pnpm install` with bumped `fetch-retries`/`fetch-timeout` for resilience
    against flaky registry access. If the build still fails, the log will now
    show one unambiguous error instead of two conflated attempts.
  - After the Corepack upgrade was confirmed live (via a later build log that
    got past the earlier `apk add openssl` / `npm install -g corepack@latest`
    steps) and still failed at `pnpm install`, replaced Corepack-managed pnpm
    activation with a direct `npm install -g pnpm@11.10.0` in the Alpine base
    image. Corepack's fetch-then-verify-signature flow for activating a
    pinned package manager was still failing even with an upgraded Corepack;
    installing pnpm as a plain global npm package bypasses that verification
    path entirely.
  - Bypassing Corepack still hit the identical `pnpm install` failure, which
    finally pointed at the real cause: pnpm 10+ blocks dependency
    postinstall/build scripts by default (Prisma's query-engine download,
    esbuild's binary fetch via vite/tsx) unless approved via
    `pnpm approve-builds` — a prompt that can't run in a non-interactive
    Docker build, so `pnpm install` fails outright. Added
    `dangerouslyAllowAllBuilds: true` to `pnpm-workspace.yaml` (acceptable for
    this private, self-hosted, single-operator deployment; can be tightened to
    an explicit `allowBuilds:` allowlist later).
- Docker build failing at the `tsc`/`vite` build step (`pnpm --filter
  @geektastic/shared build && ...`, exit code 2). Installed a local, portable
  Node.js to actually run the build and see real compiler errors instead of
  guessing further, which surfaced several genuine bugs never caught before
  since this code had never been compiled:
  - Removed the unnecessary TypeScript `references` field from
    `packages/connectors/tsconfig.json` and `apps/server/tsconfig.json`
    (`TS6306: Referenced project ... must have setting "composite": true`).
    Project references require `composite: true` on every referenced project
    and are only meaningful for `tsc --build` orchestration; our build script
    invokes `tsc -p` per package directly in dependency order, so cross-package
    types already resolve fine via each package's compiled `dist/index.d.ts`.
  - Added `@types/node` to `packages/connectors` (needed for the global
    `fetch`/`RequestInit` types used in the Geektastic Realms REST client).
  - Added `@types/pg` to `apps/server`.
  - Set `"declaration": false` on `apps/server`'s `tsconfig.json` — it's an
    application, not a library other packages import, so it doesn't need to
    emit `.d.ts` files. This also fixed a batch of
    `TS2742: The inferred type of 'X' cannot be named` errors on every
    exported Express `Router`, caused by pnpm's nested `node_modules` layout
    making some transitive `@types` packages unnameable in declaration output.
  - Fixed `ensureCsrfToken`'s parameter type in `apps/server/src/auth/session.ts`:
    `express-session`'s `Session` class does not itself extend `SessionData`
    (only `req.session`, typed as the intersection `Session &
    Partial<SessionData>`, does) — the augmented `csrfToken` field wasn't
    visible through the bare `Session` type.
  - Fixed the Express `Request` augmentation in `apps/server/src/mcp/auth.ts`:
    augmenting `"express-serve-static-core"` by module name failed to resolve
    (`TS2664`) since it's only a transitive dependency; switched to the
    standard `declare global { namespace Express { interface Request {...} } }`
    pattern.
  - Added an index signature to `ToolResult` in `packages/shared/src/index.ts`
    so it structurally matches the MCP SDK's expected tool-handler return type
    (`TS2345`/`TS2742` on `server.registerTool`'s callback).
  - Generated and committed `pnpm-lock.yaml` (there wasn't one before) and
    switched the Dockerfile back to `pnpm install --frozen-lockfile` in both
    the `deps` and `runtime` stages for reproducible builds.
  - Verified end-to-end: a clean `pnpm install`, `prisma generate`, and the
    exact four-package build chain from the Dockerfile all complete with exit
    code 0, and the compiled server starts up and fails only at the expected
    point (no local Postgres available) rather than on any code/import error.

### Known gaps
- No Prisma migration history yet; the container runs `prisma db push` instead of
  `prisma migrate deploy` until an initial migration is generated and committed.
- No automated tests yet.
