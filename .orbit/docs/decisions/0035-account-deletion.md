# 0035 — Account deletion ends the plan now and erases everything after 30 days

**Status:** Accepted · 2027-01-01

## Context

Deleting an account only removed the login. Paddle kept charging, and projects,
comments and AI keys stayed in the other services' databases, although Settings
said they were deleted. A separate "data deletion request" was stored and never
acted on.

## Decision

**When someone deletes their account**, the gateway does three things in order:

1. Refuses if they belong to an organization. Organizations manage their
   members' accounts, so an admin has to remove them first. If the workspace
   service can't answer, the deletion is refused.
2. Ends their plan at Paddle immediately. If Paddle can't be reached, nothing is
   deleted: afterwards nobody could sign in to stop the charges.
3. Soft-deletes the account, which signs it out everywhere.

**After 30 days** the identity service's reaper asks every service to erase what
it holds, over an internal `UserEraser` RPC (`pkg/erasure`). The account row goes
last, once all of them have confirmed. Until then the next sweep finds it again.
Each erase is safe to repeat.

- Personal projects are hard-deleted. Projects made in an org stay with the org.
- Deleting a comment deletes its replies, so one that other people answered is
  emptied and loses its author instead.
- Billing ends any live plan again before erasing, in case a checkout finished
  just as the account was deleted.

**An owner can hand their organization to another member**, so nobody has to
delete one in order to leave. The old owner becomes an admin. The plan doesn't
move: the new owner needs their own Business plan, and the org is archived
([0033](./0033-archive-unpaid-orgs.md)) until they have one.

**Deleting an organization deletes its projects** on the server. They used to
stay there, unreachable.

The data deletion request is removed.

## Alternatives considered & why not

- **Ending the plan at the end of the period.** The account can't be used in the
  meantime, and a later Paddle event could recreate a billing row after erasure.
- **A `user.deleted` event.** Nothing would know whether every service had acted
  on it, and the account row could go first.
- **Erasing straight away.** Simpler, but leaves no time to undo a mistake or a
  deletion made from a stolen session.

## Consequences

- There is no screen to restore an account within the 30 days. An operator can
  clear `deleted_at`, but the plan and profile photo are already gone.
- A new service that stores anything about a user must register an eraser and be
  added to `ErasureServices` in the identity config.
- Someone whose organization won't remove them has to email us.
- The account's random id stays on projects it made in an org and on the record
  that its own projects were deleted. Nothing links it to a person.
- Erased data stays in database backups until they expire, and in Kafka for as
  long as its topics are kept.
- Notifications other people already received keep the start of a comment.
