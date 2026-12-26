import { z } from "zod";
import type { AppConnector, ConnectorConfig, HealthCheckResult, PromptDefinition, ToolDefinition } from "../types.js";
import { PodcastClient, parseConfig } from "./client.js";

/**
 * Connector for the My Ministry Mission Podcast Management app's JSON API
 * (see API.md in the podcast-management-app repo). All routes live under
 * `/api/v1/` on the app's root origin — the client prepends `/api/v1`, so
 * `baseUrl` is just the origin. Auth is a Bearer token from Admin ->
 * Settings -> API Access (prefix `pma_`); it acts as the user it was issued
 * for. Read-only tokens (or tokens owned by a viewer) get 403 on every write.
 *
 * Besides the CRUD tools, the key workflow tools are:
 * - pm_save_document: store a podcast skill's output (research brief,
 *   outline, narrative, theology review, publication pack, context log...)
 *   on an episode/series/guest/recording. Saving the same doc_type again
 *   adds a new version rather than overwriting.
 * - pm_get_series_context_log: the stacked Series Context Log for a series,
 *   built from each episode's latest context_log document.
 */

const configSchema = z.object({
  baseUrl: z
    .string()
    .url()
    .describe("Root origin of the Podcast Management app, e.g. https://podcast.example.com (no /api suffix)"),
  apiKey: z.string().min(1).describe("API token from Admin -> Settings -> API Access (prefix pma_)"),
});

const id = z.coerce.number().int().positive();
const page = z.coerce.number().int().positive().optional().describe("1-based page number (default 1).");
const perPage = z.coerce.number().int().min(1).max(100).optional().describe("Results per page, 1-100 (default 25).");
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD")
  .nullable()
  .optional()
  .describe("YYYY-MM-DD; null clears it.");

const entityType = z
  .enum(["episode", "series", "guest", "recording"])
  .describe("Which kind of record the document or note belongs to.");

const docType = z
  .enum([
    "episode_ideas",
    "research_brief",
    "outline",
    "narrative",
    "discussion_guide",
    "theology_review",
    "series_plan",
    "series_consistency",
    "context_log",
    "guest_research_brief",
    "call_transcript",
    "guest_call_brief",
    "guest_rundown_email",
    "transcript",
    "publication_stage",
    "publication_live",
    "other",
  ])
  .describe(
    "What the document is. Typical owners: episode_ideas/research_brief/outline/narrative/discussion_guide/" +
      "theology_review/context_log/transcript/publication_stage/publication_live on an episode; series_plan/" +
      "series_consistency on a series; guest_research_brief/guest_call_brief on a guest; call_transcript (the " +
      "intro call's Descript transcript, kept verbatim)/guest_call_brief/guest_rundown_email on a recording.",
  );

const richText =
  "Plain text or Markdown is fine (converted to paragraphs); HTML is accepted and sanitized. null clears it.";

/** Loose on purpose: the app checks every block and field, and names each problem. */
const newsletterBlocks = z
  .array(z.object({ type: z.string() }).passthrough())
  .min(1)
  .max(40)
  .describe(
    "The newsletter in order, each {type, ...fields}. Fields marked * are needed before sending. Rich text allows **bold**, " +
      "*italic*, [words](https://...), blank lines and '- ' lists; everything else is one line. " +
      "hero: title*, text (rich), image, alt, layout (auto|full|side; use side for square pictures). " +
      "text: body* (rich), title, greeting (true adds 'Hi' and their first name). " +
      "episode: title*, text* (rich), image*, url*, meta, label, button. " +
      "guest: name*, text* (rich), image*, role, meta, label, button, url, link_text, link_url. " +
      "guests: title, items* (up to 4: name*, text* (rich), image*, role, meta, button, url). " +
      "scripture: quote* (rich, no quotation marks), ref*. " +
      "upcoming: title, items* (up to 8: when*, title*, note). " +
      "reading: title, items* (up to 10: ref*, note). " +
      "numbers: title, items* (up to 3: number*, label*). " +
      "image: image*, alt*, caption, url. " +
      "cta: title*, button*, url*, text (rich). " +
      "closing: text* (rich), blog_text (rich), sign_off, name, role.",
  );

const episodeFormat = z
  .enum(["solo", "series", "guest", "cohost", "fellowship"])
  .describe(
    "Which podcast skill builds the episode: solo → podcast-episode, series → podcast-series-production, " +
      "guest → podcast-guest-production, cohost → podcast-cohost, fellowship → podcast-fellowship-faith.",
  );

const customFields = z
  .record(
    z.string(),
    z.union([z.string(), z.number(), z.boolean(), z.array(z.string()), z.null()]),
  )
  .optional()
  .describe(
    "Custom fields (Podcast Management v3.14.0+): an object of field key → value, with only the keys to change; " +
      "null clears one. Keys, types, choices and which are required are in pm_list_lookups.custom_fields. Text, " +
      "dates (YYYY-MM-DD), URLs, emails and phones are strings; a dropdown or radio is one of its choices; a " +
      "checkbox is true/false; a checkbox group is a list of choices. Image fields can only be set in the app.",
  );

const episodeFields = z.object({
  episode_title: z.string().min(1).optional().describe("Must be unique across episodes."),
  episode_format: episodeFormat.nullable().optional(),
  episode_number: z.coerce
    .number()
    .int()
    .min(0)
    .nullable()
    .optional()
    .describe(
      "Must be unique. Omit on create to make a Draft (no number yet; assign it later in the app or here). " +
        "On update, null turns the episode back into a Draft.",
    ),
  episode_status_id: id.optional().describe("See pm_list_lookups.episode_statuses. On create, defaults to 'In Progress'."),
  series_slot: z.coerce
    .number()
    .int()
    .min(1)
    .max(500)
    .nullable()
    .optional()
    .describe(
      "Which episode of the series plan this is (the N in \"Episode N of M\" on the series page's Series Plan). " +
        "Set it when creating or working on a planned series episode; null takes it out of the plan.",
    ),
  series_id: id.nullable().optional().describe("Assign to a series (pm_list_series); null removes it from its series."),
  publish_date: date,
  guest_recording_id: id
    .nullable()
    .optional()
    .describe("Link this episode to a guest recording (pm_list_recordings); null unlinks it."),
  duration_seconds: z.coerce.number().int().min(0).nullable().optional().describe("Run time in seconds."),
  custom_fields: customFields,
});

const seriesFields = z.object({
  title: z.string().min(1).optional(),
  description: z.string().nullable().optional().describe(`Series description. ${richText}`),
  external_link: z.string().url().nullable().optional(),
  series_status_id: id
    .nullable()
    .optional()
    .describe("See pm_list_lookups.series_statuses. On create, defaults to 'Not Started'."),
  custom_fields: customFields,
});

const otherLink = z.object({ label: z.string().optional(), url: z.string().url() });

const guestFields = z.object({
  first_name: z.string().min(1).optional(),
  last_name: z.string().min(1).optional(),
  email: z.string().email().optional().describe("Must be unique across guests."),
  phone: z.string().nullable().optional(),
  time_zone: z.string().nullable().optional().describe("IANA name, e.g. America/Los_Angeles."),
  status_ids: z
    .array(id)
    .optional()
    .describe(
      "Replaces ALL of the guest's chosen statuses (pm_list_lookups.guest_statuses). On create, defaults to the " +
        "first status that can be chosen. Pending Approval and Declined (system_key pending_approval / declined) " +
        "can't be set here (422): they follow the guest's applications, so use pm_decide_guest_application.",
    ),
  tag_ids: z.array(id).optional().describe("Replaces ALL of the guest's tags (pm_list_lookups.guest_tags)."),
  bible_verse: z.string().nullable().optional().describe("The guest's favorite verse."),
  has_topic: z.boolean().optional(),
  topic_details: z.string().nullable().optional().describe(richText),
  great_guest: z.string().nullable().optional().describe(`Their answer to "Why would you be a great guest on My Ministry Mission?" (the intake form's great_guest). ${richText}`),
  faith_journey: z.string().nullable().optional().describe(richText),
  willing_to_share: z.boolean().optional(),
  has_product: z.boolean().optional(),
  product_details: z.string().nullable().optional().describe(`Product, service, or event. ${richText}`),
  website: z.string().url().nullable().optional(),
  podcast: z.string().url().nullable().optional(),
  facebook: z.string().url().nullable().optional(),
  twitter: z.string().url().nullable().optional(),
  instagram: z.string().url().nullable().optional(),
  linkedin: z.string().url().nullable().optional(),
  youtube: z.string().url().nullable().optional(),
  headshot_logo_url: z.string().url().nullable().optional(),
  other_links: z.array(otherLink).nullable().optional().describe("Replaces the whole Other Links list."),
  guest_research: z
    .string()
    .nullable()
    .optional()
    .describe(
      `The guest profile's Research Notes field. ${richText} For a full podcast-guest-research brief, prefer ` +
        "pm_save_document (doc_type guest_research_brief) so earlier versions are kept.",
    ),
  custom_fields: customFields,
});

const recordingFields = z.object({
  title: z.string().min(1).optional(),
  guest_ids: z
    .array(id)
    .optional()
    .describe("Replaces all guests on the recording; the first id is the primary guest."),
  recording_status_id: id.nullable().optional().describe("See pm_list_lookups.recording_statuses."),
  interest_date: date,
  intro_call_date: date,
  recording_date: date,
  interview_call_summary: z
    .string()
    .nullable()
    .optional()
    .describe(
      `The recording's Guest Interview Call Summary field. ${richText} If pm_get_recording shows ` +
        "interview_call_summary_edited_in_app: true, Jason edited it himself: ask before replacing it.",
    ),
  custom_fields: customFields,
});

function toResult(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
}

function toErrorResult(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  return { content: [{ type: "text" as const, text: message }], isError: true };
}

function client(cfg: ConnectorConfig): PodcastClient {
  return new PodcastClient(parseConfig(cfg));
}

function tool<S extends z.ZodType>(
  name: string,
  description: string,
  inputSchema: S,
  run: (input: z.infer<S>, cfg: ConnectorConfig) => Promise<unknown>,
  extra: Pick<ToolDefinition, "category" | "access"> = {},
): ToolDefinition {
  return {
    name,
    description,
    inputSchema,
    ...extra,
    async handler(input, cfg) {
      try {
        const parsed = inputSchema.parse(input);
        return toResult(await run(parsed, cfg));
      } catch (err) {
        return toErrorResult(err);
      }
    },
  };
}

function requireFields<T extends Record<string, unknown>>(obj: T, keys: (keyof T)[], what: string): void {
  const missing = keys.filter((k) => obj[k] === undefined || obj[k] === null || obj[k] === "");
  if (missing.length) throw new Error(`${what} requires: ${missing.join(", ")}`);
}

const tools: ToolDefinition[] = [
  // --- Account & lookups ---------------------------------------------------
  tool(
    "pm_get_me",
    "Who the connection's API token acts as (user, role), its scope (read or write), and whether writes are " +
      "allowed. Call this first if a write fails with 403.",
    z.object({}),
    (_i, cfg) => client(cfg).me(),
    { category: "Account" },
  ),
  tool(
    "pm_list_lookups",
    "Ids and labels for episode statuses, guest statuses (with system_key for the ones the app manages: " +
      "pending_approval, declined, no_response, on_hold), guest standings, guest tags, recording statuses, series " +
      "statuses, production stages, guest workflow stages, email draft kinds, and the production document types; " +
      "and custom_fields: each area's custom field definitions (key, label, type, required, choices). Use these " +
      "ids and keys in the other tools.",
    z.object({}),
    (_i, cfg) => client(cfg).lookups(),
    { category: "Lookup" },
  ),

  // --- Producer ----------------------------------------------------------------
  tool(
    "pm_get_pipeline",
    "What needs attention across the show: active episodes (soonest and most urgent first) with production stage, " +
      "next step (`next.skill` is the podcast skill to run; `next.owner` is claude, jason, or none), blockers, and " +
      "days until publish (guest episodes on one merged track; `next2` is a second step when one is due, e.g. record " +
      "the episode and send the rundown); guests in progress (`guests.active`: each guest's workflow stage, from Accepted to " +
      "Thanked, with the same next/blockers shape), intake_pending (applications waiting for a decision, each with " +
      "its guest_id), recordings without an episode; email drafts " +
      "waiting for Jason's review; series context-log gaps; and pending status suggestions. Start here for " +
      "'what needs my attention?'.",
    z.object({}),
    (_i, cfg) => client(cfg).pipeline(),
    { category: "Pipeline", access: "read" },
  ),
  tool(
    "pm_list_status_suggestions",
    "Pending Stage Automation suggestions (e.g. 'Theology review passed → change status to Ready to Record'). " +
      "Optionally for one record.",
    z.object({ entity_type: z.enum(["episode", "recording", "guest"]).optional(), entity_id: id.optional() }),
    (i, cfg) => client(cfg).listStatusSuggestions(i),
    { category: "Status suggestion" },
  ),
  tool(
    "pm_apply_status_suggestion",
    "Apply a pending status suggestion (changes the record's status, or adds the guest status). Only after Jason " +
      "says yes to that specific suggestion.",
    z.object({ id }),
    (i, cfg) => client(cfg).resolveStatusSuggestion(i.id, "apply"),
    { category: "Status suggestion", access: "write" },
  ),
  tool(
    "pm_dismiss_status_suggestion",
    "Dismiss a pending status suggestion so it never comes back. Only when Jason asks.",
    z.object({ id }),
    (i, cfg) => client(cfg).resolveStatusSuggestion(i.id, "dismiss"),
    { category: "Status suggestion", access: "write" },
  ),

  // --- Episodes --------------------------------------------------------------
  tool(
    "pm_list_episodes",
    "List episodes, highest episode number first. Filter by text (title or exact number), status, or series.",
    z.object({
      q: z.string().optional(),
      status_id: id.optional(),
      series_id: id.optional(),
      page,
      per_page: perPage,
    }),
    (i, cfg) => client(cfg).listEpisodes(i),
  ),
  tool(
    "pm_get_episode",
    "One episode with its status, format, series, linked recording and guests, notes, Captivate fields (incl. " +
      "shownotes, and `listen_url`: the episode's public page, filled once it's live), custom_fields, an index of its production documents (bodies via pm_get_document), `production` (derived stage, " +
      "documents present, theology review result, next step with the skill to run, blockers), `guest_track` for a guest " +
      "episode (one track merging production with the guest's workflow, with next and next2), and any pending " +
      "`status_suggestions`. `sponsors` lists who has paid for or been approved to sponsor the episode (directly or through " +
      "its series): name, link, product details, the read (`read_option` script, host or audio, and `read_script`) and " +
      "`warnings` to check (episode cancelled or moved, no publish date). Work a sponsor's read into the narrative in " +
      "Jason's voice and credit the sponsor in the publication outputs; never include a sponsor's contact details or price.",
    z.object({ id }),
    (i, cfg) => client(cfg).getEpisode(i.id),
  ),
  tool(
    "pm_create_episode",
    "Create an episode. Only episode_title is required. Without episode_number it's a Draft: all pre-production " +
      "work (research, outline, script, review, recording) can happen before it gets a number and publish date, " +
      "which are only required before publishing. Set assign_next_number to give it the next number now. Status " +
      "defaults to 'In Progress'. Returns the new episode (is_draft tells you whether it has a number).",
    episodeFields.extend({
      episode_title: z.string().min(1),
      assign_next_number: z
        .boolean()
        .optional()
        .describe("Give the new episode the next number after the highest existing one, instead of making a Draft."),
    }),
    (i, cfg) => client(cfg).createEpisode(i),
  ),
  tool(
    "pm_update_episode",
    "Change an episode. Only the fields you send change; send null to clear an optional field.",
    z.object({ id, changes: episodeFields }),
    (i, cfg) => client(cfg).updateEpisode(i.id, i.changes),
  ),

  // --- Series ----------------------------------------------------------------
  tool(
    "pm_list_series",
    "List podcast series, newest first, with status and episode count.",
    z.object({ q: z.string().optional(), status_id: id.optional(), page, per_page: perPage }),
    (i, cfg) => client(cfg).listSeries(i),
  ),
  tool(
    "pm_get_series",
    "One series with its description, custom_fields, episodes (in episode order), notes, production document index, " +
      "and `sponsors` (who sponsors the whole series: name, link, product details, the read and any `warnings`).",
    z.object({ id }),
    (i, cfg) => client(cfg).getSeries(i.id),
  ),
  tool(
    "pm_create_series",
    "Create a series (e.g. after podcast-series-design). Only title is required. Save the full series plan " +
      "afterwards with pm_save_document (entity_type series, doc_type series_plan).",
    seriesFields.extend({ title: z.string().min(1) }),
    (i, cfg) => client(cfg).createSeries(i),
  ),
  tool(
    "pm_update_series",
    "Change a series. Only the fields you send change.",
    z.object({ id, changes: seriesFields }),
    (i, cfg) => client(cfg).updateSeries(i.id, i.changes),
  ),
  tool(
    "pm_get_series_context_log",
    "The Series Context Log for podcast-series-production: `log` stacks the latest context_log document from " +
      "each episode in the series, most recent episode first. `missing` lists episodes that have no entry yet.",
    z.object({ id }),
    (i, cfg) => client(cfg).getSeriesContextLog(i.id),
    { category: "Series" },
  ),

  // --- Guests ----------------------------------------------------------------
  tool(
    "pm_list_guests",
    "List guests by last name, each with `standing` (approved, pending, declined) and `pending_applications`. " +
      "Filter by text (name or email), status, standing, pending_application (guests with an application " +
      "waiting for a decision: the intake queue), or form_id (guests who applied through that intake form). " +
      "Podcast Management v3.13.0+ for standing and pending_application, v3.16.0+ for form_id.",
    z.object({
      q: z.string().optional(),
      status_id: id.optional(),
      standing: z
        .array(z.enum(["approved", "pending", "declined"]))
        .min(1)
        .optional()
        .describe("Only guests with one of these standings."),
      pending_application: z.boolean().optional().describe("true: only guests with an application waiting for a decision."),
      form_id: id
        .optional()
        .describe("Only guests with an application from this intake form (form_id from pm_get_guest's applications)."),
      page,
      per_page: perPage,
    }),
    (i, cfg) =>
      client(cfg).listGuests({
        ...i,
        standing: i.standing?.join(","),
        pending_application: i.pending_application ? 1 : undefined,
      }),
  ),
  tool(
    "pm_get_guest",
    "One guest's full profile: contact info, links, favorite verse, faith journey, great_guest (their answer to " +
      "\"Why would you be a great guest on My Ministry Mission?\"), topic and product details, " +
      "research notes, statuses, tags, custom_fields, recordings, notes, production document index, email drafts, " +
      "guest_stage (workflow stage for their latest recording, with the next step and blockers), `standing` " +
      "(approved, pending or declined, worked out from their applications, plus any standing_override and its note), " +
      "and `applications`: each intake application with its id, form_id, form_name, `returning` (true when the " +
      "person was already a guest when they applied), decision (pending, approved, declined), decision_note, " +
      "decided_at/by, and the answers as submitted (section, label, value).",
    z.object({ id }),
    (i, cfg) => client(cfg).getGuest(i.id),
  ),
  tool(
    "pm_create_guest",
    "Create a guest. first_name, last_name, and email are required (email must be unique: 409 if it's taken). " +
      "Someone who applied through the intake form is already a guest (pm_list_guests with pending_application), " +
      "so don't create them again. Required custom fields must be included.",
    guestFields.extend({
      first_name: z.string().min(1),
      last_name: z.string().min(1),
      email: z.string().email(),
    }),
    (i, cfg) => client(cfg).createGuest(i),
  ),
  tool(
    "pm_update_guest",
    "Change a guest. Only the fields you send change; status_ids, tag_ids, and other_links replace the whole list " +
      "(Pending Approval and Declined are kept: they follow the guest's applications).",
    z.object({ id, changes: guestFields }),
    (i, cfg) => client(cfg).updateGuest(i.id, i.changes),
  ),
  tool(
    "pm_decide_guest_application",
    "Record Jason's decision on one of a guest's intake applications (ids from pm_get_guest's applications): " +
      "approved, declined, or pending to reopen it, with an optional note. Takes back the statuses the previous " +
      "decision added, adds this decision's (set per intake form), and recalculates the guest's standing. No " +
      "email is sent: the decision email is sent from the guest page in the app. Only after Jason says which " +
      "decision to make. Approving a `returning` application here copies none of its answers onto the guest: " +
      "to copy chosen answers, approve it on the guest page in the app. Returns the guest. Podcast Management v3.13.0+.",
    z.object({
      guest_id: id,
      application_id: id,
      decision: z.enum(["approved", "declined", "pending"]),
      note: z.string().optional().describe("Disposition note, kept in the guest's decision history."),
    }),
    (i, cfg) =>
      client(cfg).decideGuestApplication(i.guest_id, i.application_id, {
        decision: i.decision,
        ...(i.note !== undefined ? { note: i.note } : {}),
      }),
    { category: "Guest", access: "write" },
  ),

  // --- Recordings --------------------------------------------------------------
  tool(
    "pm_list_recordings",
    "List guest recording sessions, most recent first. Filter by text, status, or guest.",
    z.object({
      q: z.string().optional(),
      status_id: id.optional(),
      guest_id: id.optional(),
      page,
      per_page: perPage,
    }),
    (i, cfg) => client(cfg).listRecordings(i),
  ),
  tool(
    "pm_get_recording",
    "One recording with its dates, status, guests, linked episode, custom_fields, interview call summary (and whether Jason " +
      "edited it in the app), notes, production document index, email drafts, and guest_stage (the primary " +
      "guest's workflow stage for this recording, with the next step and blockers).",
    z.object({ id }),
    (i, cfg) => client(cfg).getRecording(i.id),
  ),
  tool(
    "pm_create_recording",
    "Create a recording session. title and at least one guest id are required. Link it to an episode " +
      "afterwards with pm_update_episode (guest_recording_id).",
    recordingFields.extend({ title: z.string().min(1), guest_ids: z.array(id).min(1) }),
    (i, cfg) => client(cfg).createRecording(i),
  ),
  tool(
    "pm_update_recording",
    "Change a recording. Only the fields you send change. Use interview_call_summary to store the " +
      "podcast-guest-interview call summary on the recording (no need to ask first unless Jason edited it in the app).",
    z.object({ id, changes: recordingFields }),
    (i, cfg) => client(cfg).updateRecording(i.id, i.changes),
  ),

  // --- Notes -------------------------------------------------------------------
  tool(
    "pm_list_notes",
    "Notes on one episode, series, guest, or recording, oldest first.",
    z.object({ entity_type: entityType, entity_id: id }),
    (i, cfg) => client(cfg).listNotes(i.entity_type, i.entity_id),
  ),
  tool(
    "pm_create_note",
    "Add a short note to a record (shown in its Notes panel). For long skill outputs use pm_save_document.",
    z.object({ entity_type: entityType, entity_id: id, body: z.string().min(1).describe(richText) }),
    (i, cfg) => client(cfg).createNote(i),
  ),

  // --- Production documents --------------------------------------------------
  tool(
    "pm_list_documents",
    "Production documents on a record (no bodies). latest=true keeps only the newest version of each doc_type.",
    z.object({
      entity_type: entityType,
      entity_id: id,
      doc_type: docType.optional(),
      latest: z.boolean().optional(),
    }),
    (i, cfg) => client(cfg).listDocuments(i),
  ),
  tool(
    "pm_get_document",
    "One production document including its full body. Every document is rich text (body_format 'html'); set " +
      "as_text to get plain text instead (paragraphs separated by blank lines), which is much cheaper for " +
      "transcripts and long documents you only need to read.",
    z.object({
      id,
      as_text: z.boolean().optional().describe("Return the body as plain text instead of HTML."),
    }),
    (i, cfg) => client(cfg).getDocument(i.id, i.as_text ?? false),
  ),
  tool(
    "pm_save_document",
    "Save a podcast skill's output (Markdown or plain text, up to ~2 MB) on an episode, series, guest, or " +
      "recording. Saving the same doc_type on the same record again adds a new version; earlier versions are kept " +
      "and visible in the app's Production Documents panel. Every document is stored as rich text for the app's " +
      "editor: send Markdown (converted on save; in scripts, `[Speaker note: ...]` lines become speaker-note blocks), " +
      "or plain text for a transcript (kept verbatim). Saving a document re-checks the record's " +
      "production stage and Stage Automation rules. Returns the saved document with its version.",
    z.object({
      entity_type: entityType,
      entity_id: id,
      doc_type: docType,
      title: z.string().max(255).optional().describe("Defaults to the doc_type's label."),
      body: z.string().min(1),
    }),
    (i, cfg) => {
      requireFields(i, ["body"], "pm_save_document");
      return client(cfg).saveDocument(i);
    },
    { category: "Document", access: "write" },
  ),

  // --- Guest email drafts ----------------------------------------------------
  tool(
    "pm_create_email_draft",
    "Save a guest email for Jason to review. It is NEVER sent from here: it appears under Emails to Review in " +
      "the app, where Jason edits and sends it himself (returns review_url). kind: intro_invite (after a Book " +
      "verdict), decline (after Do Not Book), rundown (before recording, from podcast-guest-production), " +
      "thank_you (after recording), or other. Send the body as Markdown or plain text; merge tags like " +
      "{{first_name}} are filled in when Jason opens it. Give recording_id for rundown and thank_you emails; " +
      "guest_id defaults to the recording's primary guest.",
    z.object({
      kind: z.enum(["intro_invite", "decline", "rundown", "thank_you", "other"]),
      subject: z.string().min(1).max(500),
      body: z.string().min(1),
      guest_id: id.optional(),
      recording_id: id.optional(),
    }),
    (i, cfg) => {
      if (i.guest_id === undefined && i.recording_id === undefined) {
        throw new Error("pm_create_email_draft requires guest_id or recording_id");
      }
      return client(cfg).createEmailDraft(i);
    },
    { category: "Email draft", access: "write" },
  ),
  tool(
    "pm_list_email_drafts",
    "Guest email drafts (no bodies), newest first. Filter by status (draft = waiting for Jason's review, sent, " +
      "discarded), guest, or recording. Check this before drafting so you don't write the same email twice.",
    z.object({
      status: z.enum(["draft", "sent", "discarded"]).optional(),
      guest_id: id.optional(),
      recording_id: id.optional(),
    }),
    (i, cfg) => client(cfg).listEmailDrafts(i),
    { category: "Email draft", access: "read" },
  ),
  tool(
    "pm_get_email_draft",
    "One guest email draft with its full body.",
    z.object({ id }),
    (i, cfg) => client(cfg).getEmailDraft(i.id),
    { category: "Email draft", access: "read" },
  ),
  tool(
    "pm_list_email_templates",
    "Jason's saved email templates (subject and body) and the merge tags they can use. Start from a matching " +
      "template's wording and structure when drafting a guest email.",
    z.object({}),
    (_i, cfg) => client(cfg).listEmailTemplates(),
    { category: "Email draft", access: "read" },
  ),

  // --- Newsletters (Podcast Management v4.7.0+) -------------------------------
  tool(
    "pm_get_newsletter_material",
    "Everything to write a newsletter from; call it first. Returns the categories (each with its starting_blocks), the " +
      "latest published episodes and the upcoming ones (title, meta line, artwork, link and summary, ready for an episode " +
      "block), guests with their photo and latest episode, counts per year (episodes_published, guests_heard), recent " +
      "newsletters with what they featured, and open drafts. Take episode numbers, dates, links, pictures and counts from " +
      "here; never guess them. Episode artwork is square.",
    z.object({}),
    (_i, cfg) => client(cfg).newsletterMaterial(),
    { category: "Newsletter", access: "read" },
  ),
  tool(
    "pm_list_newsletters",
    "Newsletters without their content, newest first. Filter by status (draft, scheduled, sending, sent, stopped) or " +
      "category_id.",
    z.object({
      status: z.enum(["draft", "scheduled", "sending", "sent", "stopped"]).optional(),
      category_id: id.optional(),
      page,
      per_page: perPage,
    }),
    (i, cfg) => client(cfg).listNewsletters(i),
    { category: "Newsletter", access: "read" },
  ),
  tool(
    "pm_get_newsletter",
    "One newsletter with its blocks, its version (needed to change it), review_url, and to_do: what is still missing " +
      "before it can be sent.",
    z.object({ id }),
    (i, cfg) => client(cfg).getNewsletter(i.id),
    { category: "Newsletter", access: "read" },
  ),
  tool(
    "pm_create_newsletter_draft",
    "Save a newsletter draft for Jason to review. It is NEVER sent, scheduled or published from here: he edits and sends " +
      "it in the app's builder (returns review_url). Send content as blocks; the app adds the logo, header, colors, fonts " +
      "and footer, so don't send HTML or design. Invalid blocks are refused with a list of every problem: fix them and " +
      "send again. Check to_do and warnings in the answer.",
    z.object({
      category: z.string().min(1).describe("An existing category's name, such as General Newsletter or Guest Newsletter."),
      subject: z.string().min(1).max(200).describe("Aim for under 60 characters."),
      preheader: z.string().max(255).describe("One short sentence shown after the subject in the inbox."),
      issue_label: z.string().max(100).optional().describe("Such as December 2026."),
      blog_title: z.string().max(200).optional().describe("Only when the blog post's title should differ from the banner's headline."),
      blocks: newsletterBlocks,
    }),
    (i, cfg) => client(cfg).createNewsletterDraft(i),
    { category: "Newsletter", access: "write" },
  ),
  tool(
    "pm_update_newsletter_draft",
    "Change a newsletter draft. Only drafts can be changed. Read it with pm_get_newsletter right before, and send that " +
      "version: if Jason has saved changes since, this is refused so his work isn't overwritten. Send only the fields to " +
      "change; blocks replaces the whole list, so include the blocks that stay the same exactly as they were read.",
    z.object({
      id,
      version: z.coerce.number().int().positive().describe("The version pm_get_newsletter returned."),
      category: z.string().min(1).optional(),
      subject: z.string().min(1).max(200).optional(),
      preheader: z.string().max(255).optional(),
      issue_label: z.string().max(100).optional(),
      blog_title: z.string().max(200).optional(),
      blocks: newsletterBlocks.optional(),
    }),
    ({ id: newsletterId, ...changes }, cfg) => client(cfg).updateNewsletterDraft(newsletterId, changes),
    { category: "Newsletter", access: "write" },
  ),

  // --- Coverage and themes --------------------------------------------------
  tool(
    "pm_get_coverage",
    "Scripture and theme coverage across the whole catalog: episodes per Bible book (with last used date), books never " +
      "covered, the most repeated passages, and per theme the episode count, last covered date, days since, and split by " +
      "format, plus how many episodes have no themes yet. Check it before suggesting episode ideas or a series so you can " +
      "point to gaps (e.g. 'no episodes from Lamentations', 'Grief & Loss not covered in 18 months') and avoid overused passages.",
    z.object({}),
    (_i, cfg) => client(cfg).coverage(),
    { category: "Coverage", access: "read" },
  ),
  tool(
    "pm_get_performance",
    "Content performance and the monthly review (admin only). Each published episode gets an index (1.0 = a typical " +
      "episode) from its OP3 first-30-day downloads, or its Captivate lifetime total against episodes from the same period. " +
      "Returns the month's downloads against the previous month, the 3-month average and a year earlier; the episodes " +
      "released that month; the median index by theme, format and length (too_few = fewer than 3 episodes, treat as " +
      "unknown); the strongest and weakest episodes; and plain-English findings. Use for the monthly review, and alongside " +
      "pm_get_coverage when suggesting ideas or a series.",
    z.object({
      month: z
        .string()
        .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
        .optional()
        .describe("YYYY-MM to review (default: last full month)."),
      window: z
        .enum(["12m", "all"])
        .optional()
        .describe("Compare themes, formats and episodes over the last 12 months (default) or all time."),
    }),
    (i, cfg) => client(cfg).performance({ month: i.month, window: i.window }),
    { category: "Coverage", access: "read" },
  ),
  tool(
    "pm_list_themes",
    "The theme list (labels and ids) used to tag episodes, and the most themes allowed per episode (3). Only use these labels.",
    z.object({}),
    (_i, cfg) => client(cfg).listThemes(),
    { category: "Coverage", access: "read" },
  ),
  tool(
    "pm_list_untagged_episodes",
    "Episodes that have no themes yet, newest first, each with a short description (from its publication pack or " +
      "Captivate show notes) to tag from. Use with pm_set_episode_themes to tag the back catalog in batches.",
    z.object({ limit: z.coerce.number().int().min(1).max(100).optional().describe("How many (default 40, max 100).") }),
    (i, cfg) => client(cfg).listUntaggedEpisodes(i.limit),
    { category: "Coverage", access: "read" },
  ),
  tool(
    "pm_set_episode_themes",
    "Set one to three themes on each of up to 50 episodes (replaces each episode's themes). Use labels from " +
      "pm_list_themes exactly. Returns per-episode results; unknown labels are rejected for that episode only.",
    z.object({
      items: z
        .array(
          z.object({
            episode_id: id,
            themes: z.array(z.union([z.string().min(1), id])).min(1).max(3),
          }),
        )
        .min(1)
        .max(50),
    }),
    (i, cfg) => client(cfg).setEpisodeThemes(i.items),
    { category: "Coverage", access: "write" },
  ),

  // --- Intake submissions (read-only; deprecated in Podcast Management v3.13.0) ---
  // Kept for the podcast-producer skill, which still calls these. Podcast
  // Management will remove the endpoints once nothing uses them.
  tool(
    "pm_list_intake_submissions",
    "Deprecated: prefer pm_list_guests with pending_application, then pm_get_guest's applications. Guest " +
      "intake applications, newest first, in the old submission shape. Since Podcast Management v3.13.0 every " +
      "submission is already a guest: ids here are application ids, and each item has its guest_id. status " +
      "accepted means approved, rejected means declined. To decide one, use pm_decide_guest_application.",
    z.object({ status: z.enum(["pending", "accepted", "rejected"]).optional(), page, per_page: perPage }),
    (i, cfg) => client(cfg).listIntakeSubmissions(i),
  ),
  tool(
    "pm_get_intake_submission",
    "Deprecated: prefer pm_get_guest, whose applications hold the same answers. One intake application (by " +
      "application id) with everything the applicant entered: great_guest (their answer to \"Why would you be a " +
      "great guest on My Ministry Mission?\", often written like a bio), faith journey, favorite verse, topic, " +
      "product, links, the guest_id it belongs to, and admin_notes (the decision note). Podcast Management before " +
      "v3.11.0 returns great_guest as `bio`. Good input for podcast-guest-research.",
    z.object({ id }),
    (i, cfg) => client(cfg).getIntakeSubmission(i.id),
  ),
];

const prompts: PromptDefinition[] = [
  {
    name: "pm_whats_next",
    title: "What needs my attention?",
    category: "Producer",
    description:
      "Review the podcast pipeline and pick what to work on next (uses the podcast-producer skill when it's installed).",
    async handler() {
      return {
        description: "Podcast producer: what needs attention",
        messages: [
          {
            role: "user",
            text:
              "What needs my attention on the podcast? Use the podcast-producer skill if it's available. Otherwise " +
              "call pm_get_pipeline and give me a short prioritized list: episodes whose next step is for Claude " +
              "(with the skill to run), things waiting on me, guest work, and pending status suggestions. Then ask " +
              "which one to work on. Don't change anything until I choose.",
          },
        ],
      };
    },
  },
];

export const podcastManagementConnector: AppConnector = {
  id: "podcast-management",
  displayName: "Podcast Management",
  configSchema,
  async healthCheck(cfg): Promise<HealthCheckResult> {
    try {
      const me = (await client(cfg).me()) as {
        user?: { name?: string; role?: string };
        token?: { scope?: string };
        app_version?: string;
      };
      const who = me.user?.name ? `${me.user.name} (${me.user.role ?? "?"})` : "unknown user";
      return { ok: true, detail: `v${me.app_version ?? "?"}, ${me.token?.scope ?? "?"} token as ${who}` };
    } catch (err) {
      return { ok: false, detail: err instanceof Error ? err.message : String(err) };
    }
  },
  getTools(_cfg) {
    return tools;
  },
  getPrompts(_cfg) {
    return prompts;
  },
};
