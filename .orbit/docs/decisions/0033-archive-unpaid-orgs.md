# 0033 — Unpaid organizations are archived, derived from billing

**Status:** Accepted · 2027-01-01

## Context

Creating an organization needs the Business plan, but nothing happened when the
plan ended: the org stayed fully usable for free. Deleting it was never an
option, because the org owns its members' writing
([0018](./0018-org-model-option-b.md)).

## Decision

**An org is archived while its owner has no plan that includes organizations.**
The gateway works this out from billing each time it reads an org
(`internal/gateway/orgarchive`) and stores it nowhere.

Members of an archived org, and collaborators on its projects, can read and
export. An owner can still delete their own project or the org. Everything else
is refused at the gateway with `ErrOrgArchived`, including new projects, invites
and sync pushes. Sync pulls still work. On the desktop, org projects stay
editable because they live on the device
([0024](./0024-org-projects-held-locally.md)); unsent changes wait there and go
up once the org is active again.

**A failed renewal gets 14 days** (`paymentGrace` in the billing service) before
any paid plan stops. A canceled plan gets none, since it already ran to the end
of the period that was paid for.

## Alternatives considered & why not

- **An `archived` column set by billing events.** A missed or late event would
  leave a paying team locked out or an unpaid one active, and it would be a
  second authority for a fact billing owns
  ([0029](./0029-gateway-application-gateway-service-authorities.md)).
- **Lowering every role to viewer.** The refusal could not say why, and viewers
  may still comment.
- **Following Paddle's retry window instead of a fixed grace.** It depends on
  dashboard settings, and a paused subscription would never run out.

## Consequences

- Paying again restores the org on the next request.
- If billing can't be reached, orgs count as paid: an outage must not lock a
  paying team out.
- Each change to an org project costs two more internal calls.
- An org whose owner never had Business, such as one migrated from an old
  workspace, is archived too.
- Nothing is deleted yet. Unpaid orgs can't be kept forever; how long to keep
  them, and the warnings before deletion, are still to be decided.
