# Geektastic MCP Server — Roadmap

What's planned next for the Geektastic MCP Server. This file lists open work
only:

- **What has shipped:** [CHANGELOG.md](CHANGELOG.md) per release, and
  [ROADMAP_Completed.md](ROADMAP_Completed.md) for finished roadmap phases.
- **How it's built** (architecture, design decisions, data model, security,
  deployment, the connector SDK): [Tech_Docs](Tech_Docs/README.md).
- **How to use it:** [Docs](Docs/README.md).

When an item ships, move it to ROADMAP_Completed.md with the version it
shipped in, and put its technical details in Tech_Docs rather than here.

---

## Direction

The server has the same DM-first goal as the rest of the Geektastic stack (see
`ROADMAP.md` in the geektastic-realms repo): Claude as a **prep co-DM** that
can read the world, write lore and adventures, and leave everything ready to
pull into Foundry VTT — and, through the Family Tree and Podcast Management
connectors, the same kind of hands-on help in those apps.

Tool coverage tracks each connected app's API: when an app adds an endpoint
family, matching tools land here in the same release window.

---

## Phase 8 — MCP surface beyond tools

- [ ] **Resources** — expose read-heavy content (module outlines, entry
      bodies) as MCP resources, so clients that prefer attaching resources
      over calling tools can browse them.

## Phase 9 — Engineering hardening

- [ ] **Tracked Prisma migrations** — replace `prisma db push` on startup with
      a committed migration history and `prisma migrate deploy` (steps in
      [Tech_Docs/09-Development.md](Tech_Docs/09-Development.md#known-gaps)).
- [ ] **Automated tests** — connector clients against fixture servers; auth
      and OAuth flows; one end-to-end MCP round-trip in CI.
- [ ] **Security pass** — a full review of secret handling, and a dependency
      audit in CI.

## Phase 10 — Operations & multi-connection polish

- [ ] **Per-token tool/connection scoping** — today a token grants every
      enabled tool on every enabled connection. Scope tokens to a connection
      (and optionally a subset of its tools), so a "worldbuilding-only" token
      can't touch another world or another app.
- [ ] **Dashboard usage analytics** — calls per tool per day, error rates over
      time, slowest tools (the data is already in `tool_call_logs`).
- [ ] **Log retention** — configurable pruning of `tool_call_logs` and
      `prompt_call_logs` (an admin setting plus a scheduled job).
