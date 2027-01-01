# 0034 — Organizations unpaid for 6 months are deleted

**Status:** Accepted · 2027-01-01

## Context

An organization whose owner stops paying is archived and read-only
([0033](./0033-archive-unpaid-orgs.md)). Archived orgs would otherwise be stored
for free forever.

## Decision

**An org is deleted from the server 6 months after it is first seen unpaid**,
with its members, invites and projects. Its owner is emailed 30 and 7 days
before, whatever their notification preferences, and archived orgs show the date.

A daily job in the workspace service (`internal/workspace/orgcleanup`) asks
billing about each owner. It records progress on the org: `unpaid_since` and when
each warning was queued. Paying again clears all three, so a later lapse gets the
full 6 months.

Deleting must never happen by accident, so:

- It is off unless `DELETE_UNPAID_ORGS=true`, and the service won't start with it
  on unless Kafka and SMTP are configured. Switching it off clears all progress.
- If billing can't answer, the org is left as it is. `GetEffectiveTier` now
  returns an error when its lookup fails, instead of the free tier.
- Each org moves one step per run. A late warning moves the date back, so the
  owner always gets 30 days and then 7.
- Nothing is deleted until both warnings have left the outbox.

**Projects are hard-deleted.** A soft delete syncs as a deletion and would remove
the copies on members' own computers
([0024](./0024-org-projects-held-locally.md)).

## Alternatives considered & why not

- **Counting from the end of the paid period.** Orgs that lapsed long ago would
  be due the day this ships, and an org whose owner never had Business has no
  such date.
- **Soft-deleting projects and letting the 90-day purge finish.** It gives a way
  back, but deletes people's local writing.
- **Running it in the gateway.** It has the clients but owns no data.

## Consequences

- There is no undo on the server once an org is deleted, only database backups.
- "Sent" means the event reached Kafka. An email the relay rejects, or one that
  bounces, is not detected.
- A device that still holds a deleted org's project can push it again, as with
  any org deleted by hand.
