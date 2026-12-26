# Podcast Management Tools Reference

Every tool below is contributed by the **Podcast Management** connector, which
connects to the My Ministry Mission Podcast Management app (v2.18.0 or later).
An admin can enable or disable each tool individually under **Tools** (see
[Administrator Guide](02-Admin-Guide.md#tools)).

## Setting up the connection

1. In the Podcast Management app, go to **Admin → Settings → API Access** and
   create a token. Choose the user it acts as and its access:
   - **Read only** — Claude can look things up but never change anything.
   - **Read and write** — Claude can also create and update records and save
     production documents. Writes only work if the chosen user is an
     **admin** or **editor**.
   Copy the token (it starts with `pma_`). It is shown once.
2. In this server's Web UI, go to **Connections → Add connection**, choose
   **Podcast Management**, enter the app's root URL (for example
   `https://podcast.example.com`, no `/api` suffix) and the token.
3. The dashboard health check shows the app version, token access, and user.
   You can also call `pm_get_me`.

**What the API can't do:** delete episodes, series, guests, or recordings, or
send email or newsletters (deciding a guest application records the decision but never sends
the decision email). Those stay in the app on purpose.

**Custom fields** (Podcast Management v3.14.0+): guests, recordings, episodes
and series have `custom_fields`, an object of field key → value. The create
and update tools take `custom_fields` with only the keys to change (`null`
clears one). `pm_list_lookups` lists each area's fields (key, type, choices,
required). Image fields can only be set in the app.

**Clearing a field:** update tools change only the fields you send. Send
`null` to clear an optional field (for example `"series_id": null` removes an
episode from its series).

**Rich-text fields** (guest topic/faith/product details, research notes,
series description, recording call summary, notes) accept plain text or
Markdown, which becomes paragraphs, or HTML, which the app sanitizes.

## Account and lookups

| Tool | What it does |
|---|---|
| `pm_get_me` | Who the token acts as, its scope, and whether writes are allowed. |
| `pm_list_lookups` | Ids and labels for episode, guest, recording, and series statuses, guest tags, production stages, guest workflow stages, email draft kinds, and production document types. |

## Producer

These need Podcast Management v2.19.0 or later.

| Tool | What it does |
|---|---|
| `pm_get_pipeline` | What needs attention: active episodes (most urgent first) with production stage, next step (`next.skill` is the podcast skill to run; `next.owner` is `claude`, `jason`, or `none`), blockers, and days until publish; guests in progress (`guests.active`, each with its workflow stage and next step); email drafts waiting for review; series context-log gaps; pending status suggestions. |
| `pm_list_status_suggestions` | Pending Stage Automation suggestions, optionally for one record. |
| `pm_apply_status_suggestion` | Apply one (changes the status). Claude only does this after Jason says yes. |
| `pm_dismiss_status_suggestion` | Dismiss one permanently. |

**Production stages** are worked out by the app from saved documents:
Planned → Researched → Outlined → Drafted → Ready to Record → Transcribed →
Staged → Live → Promoted. A theology review counts only if it passed and was
saved after the latest Claude-written script.

**Prompt:** *What needs my attention?* (`pm_whats_next`, group "Producer")
starts a pipeline review, using the podcast-producer skill when it's installed.

## Episodes

| Tool | What it does |
|---|---|
| `pm_list_episodes` | List episodes, highest number first. Filters: `q` (title or exact number), `status_id`, `series_id`. |
| `pm_get_episode` | Full episode: status, format, series, linked recording and guests, notes, Captivate fields, production document index, `sponsors` (Podcast Management v3.25.0+: who sponsors it, directly or through its series, with the read and `warnings`), `production` (stage, next step, blockers), `guest_track` for guest episodes (one merged track with `next` and `next2`), and pending status suggestions. |
| `pm_create_episode` | Create an episode. Only `episode_title` is required. Without `episode_number` it's a **Draft** (number and publish date assigned later, before publishing); `assign_next_number: true` gives it the next number now. Status defaults to "In Progress". Set `episode_format` (`solo`, `series`, `guest`, `cohost`, `fellowship`) so the producer knows which skill builds it. |
| `pm_update_episode` | Change title, number, status, series, publish date, linked recording, or run time. |

Example: link episode 42 to recording 17 and schedule it.

```json
{ "id": 42, "changes": { "guest_recording_id": 17, "publish_date": "2026-11-04" } }
```

## Series

| Tool | What it does |
|---|---|
| `pm_list_series` | List series with status and episode count. |
| `pm_get_series` | Series description, episodes in order, notes, document index, and `sponsors` (Podcast Management v3.25.0+: who sponsors the whole series, with the read and `warnings`). |
| `pm_create_series` | Create a series. Only `title` is required; status defaults to "Not Started". |
| `pm_update_series` | Change title, description, external link, or status. |
| `pm_get_series_context_log` | The **Series Context Log**: each episode's latest `context_log` document, most recent episode first, stacked into `log`. `missing` lists episodes without one. |

## Guests

| Tool | What it does |
|---|---|
| `pm_list_guests` | List guests by last name, each with `standing` and `pending_applications`. Filters: `q` (name or email), `status_id`, `standing` (`approved`, `pending`, `declined`), `pending_application` (guests with an application waiting for a decision: the intake queue), `form_id` (guests who applied through that intake form; Podcast Management v3.16.0+). |
| `pm_get_guest` | Full profile: contact info, links, favorite verse, faith journey, topic and product details, research notes, statuses, tags, custom fields, recordings, notes, documents, email drafts, `guest_stage` (workflow stage, next step, blockers), `standing`, and `applications` (each with its form, `returning` when the person was already a guest when they applied, decision, note and the answers as submitted). |
| `pm_create_guest` | Create a guest (`first_name`, `last_name`, `email` required). Intake applicants are already guests. |
| `pm_update_guest` | Change any profile field. `status_ids`, `tag_ids`, and `other_links` replace the whole list. Pending Approval and Declined can't be set: they follow the guest's applications. |
| `pm_decide_guest_application` | Approve, decline, or reopen (`pending`) one of a guest's applications, with an optional note. Updates the guest's statuses and standing. Sends no email, and approving a returning application copies none of its answers onto the guest (do that on the guest page in the app). |

**Standing** (Podcast Management v3.13.0+): every intake application is on a
guest record. A guest is `approved` if any application is approved (or they
have none), `pending` if one is waiting and none is approved, and `declined`
only when every application is declined.

## Recordings

| Tool | What it does |
|---|---|
| `pm_list_recordings` | List recording sessions, most recent first. Filters: `q`, `status_id`, `guest_id`. |
| `pm_get_recording` | Dates, status, guests, linked episode, interview call summary (`interview_call_summary_edited_in_app` is true when Jason edited it), notes, documents, email drafts, and `guest_stage`. |
| `pm_create_recording` | Create a recording (`title` and at least one `guest_ids`; the first guest is primary). |
| `pm_update_recording` | Change title, guests, status, dates, or the Guest Interview Call Summary (ask first only if Jason edited it in the app). |

## Notes

| Tool | What it does |
|---|---|
| `pm_list_notes` | Notes on an episode, series, guest, or recording. |
| `pm_create_note` | Add a short note. Use `pm_save_document` for long outputs. |

## Production documents

Production documents are the saved outputs of the podcast AI skills: research
briefs, outlines, narratives, discussion guides, theology reviews, series
plans, context log entries, guest briefs, rundown emails, transcripts, and
publication packs. They appear in a **Production Documents** panel on the
record's page in the app, where they can be read, downloaded as `.md`, or
deleted.

| Tool | What it does |
|---|---|
| `pm_list_documents` | Documents on a record (no bodies). `latest: true` keeps only the newest version of each type. |
| `pm_get_document` | One document with its full body (rich text). Set `as_text` for plain text, e.g. for transcripts. |
| `pm_save_document` | Save a document. Saving the same `doc_type` on the same record again adds a new **version**; nothing is overwritten. Every document is stored as rich text for the app's editor: Markdown is converted on save (`[Speaker note: ...]` lines become speaker notes in scripts) and transcripts are kept verbatim. |

Document types: `episode_ideas`, `research_brief`, `outline`, `narrative`,
`discussion_guide`, `theology_review`, `series_plan`, `series_consistency`,
`context_log`, `guest_research_brief`, `call_transcript`, `guest_call_brief`,
`guest_rundown_email`, `transcript`, `publication_stage`,
`publication_live`, `other`.

## Coverage and themes

| Tool | What it does |
|---|---|
| `pm_get_coverage` | Scripture by Bible book (episodes, last used), books never covered, most repeated passages, and theme coverage (episodes, last covered, by format), plus how many episodes are untagged. |
| `pm_get_performance` | The monthly review and which themes, formats and lengths hold listeners (1.0 = a typical episode), with the strongest and weakest episodes and findings. Optional `month` (YYYY-MM, default last full month) and `window` (`12m` or `all`). Admin tokens only. |
| `pm_list_themes` | The theme labels to tag with (up to 3 per episode). |
| `pm_list_untagged_episodes` | Episodes with no themes yet, each with a short description. Optional `limit` (default 40). |
| `pm_set_episode_themes` | Set 1 to 3 themes on up to 50 episodes at a time. |

## Guest email drafts

Claude drafts guest emails; Jason sends them. There is no tool that sends
email. Drafts appear under **Emails to Review** in the app (dashboard alert,
guest and recording pages), where Jason opens each one on the Send Email page,
edits it, and sends it. Sending marks the draft sent and logs it.

| Tool | What it does |
|---|---|
| `pm_create_email_draft` | Save an email for review. `kind`: `intro_invite`, `decline`, `rundown`, `thank_you`, or `other`. Needs `guest_id` or `recording_id` (the guest defaults to the recording's primary guest). Body in Markdown; merge tags such as `{{first_name}}` are filled in when Jason opens it. Returns `review_url`. |
| `pm_list_email_drafts` | Drafts without bodies. Filter: `status` (`draft`, `sent`, `discarded`), `guest_id`, `recording_id`. |
| `pm_get_email_draft` | One draft with its body. |
| `pm_list_email_templates` | Jason's saved email templates and the available merge tags, to start a draft from his own wording. |

## Newsletters

These need Podcast Management v4.7.0 or later. Claude drafts newsletters; Jason
reviews, edits and sends them in the app's builder. No tool sends, schedules,
publishes or deletes one. The token's user must be an admin or editor.

| Tool | What it does |
|---|---|
| `pm_get_newsletter_material` | What to write from: categories with their starting blocks, latest and upcoming episodes, guests, yearly counts, recent newsletters and open drafts. |
| `pm_list_newsletters` | Newsletters without their content. Filter: `status`, `category_id`. |
| `pm_get_newsletter` | One newsletter with its blocks, `version`, `to_do` (what is missing before sending) and `review_url`. |
| `pm_create_newsletter_draft` | Save a draft: `category`, `subject`, `preheader`, `blocks`, and optionally `issue_label` and `blog_title`. Invalid blocks are refused with every problem listed. |
| `pm_update_newsletter_draft` | Change a draft. Needs the `version` just read, and is refused if the draft has changed since. `blocks` replaces the whole list. |

## Guest intake submissions (read-only, deprecated)

Since Podcast Management v3.13.0, applications live on guest records: use
`pm_list_guests` with `pending_application` and `pm_get_guest`'s
`applications`. These two tools stay for the podcast-producer skill, which
still calls them; the app will remove the endpoints once nothing does. Ids are
application ids, and each item has its `guest_id`.

| Tool | What it does |
|---|---|
| `pm_list_intake_submissions` | Applications in the old submission shape. Filter: `status` (`pending`, `accepted` = approved, `rejected` = declined). |
| `pm_get_intake_submission` | Everything the applicant entered, plus `guest_id` and `admin_notes` (the decision note). Good input for the podcast-guest-research skill. |
