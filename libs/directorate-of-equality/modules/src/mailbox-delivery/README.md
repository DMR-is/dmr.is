# Mailbox delivery

Delivers a notice to a company's island.is Stafrænt pósthólf through
Jafnréttisstofa's case system, One: CreateCase, then CreateDocument, then
SendDocToIslandIs. Each delivery is one row in `mailbox_delivery`.

Three callers, all in doe-api: the notice dispatcher (`notice-dispatch/`, the
submission receipt and the approval and denial letters, from `notice_outbox`),
the deadline-reminder task, and the company-register message send
(`company-email/`, kind `COMPANY_MESSAGE_SALARY` or `COMPANY_MESSAGE_EQUALITY` by the
batch's `report_type`, keyed on the batch id; `COMPANY_MESSAGE` for a batch from before
21 Dec 2026).

The two new message kinds each have their own case template (`EFTIRLIT-SKYRSLA`,
`EFTIRLIT-J-AAETLUN`); the legacy `COMPANY_MESSAGE` keeps the equality-plan one.
The case is left open, as for the report kinds: CreateCase finds-or-creates by kennitala
and template, so a company's later messages of the same type go in the same case, and
Jafnréttisstofa files the company's replies there (their choice, 21 Dec 2026).

A company-message key is called again only when a batch is resumed: the
`CompanyEmailResumeTask` (doe-api, every five minutes) finishes a QUEUED or
SENDING batch whose process left it, by its `company_email.heartbeat_at`, under
the same keys, one batch per run and only batches from the last 24 hours. An
older stranded batch is left for a person. Never send an interrupted batch
again as a new one: new keys file a second letter for every company it reached.
Once a batch has walked its rows nothing calls its keys again. A FAILED one was never accepted by
island.is, so the admin may send the message again as a new batch. An UNCERTAIN
or exhausted one is recorded on the recipient row as `MAILBOX_UNCONFIRMED`:
check One first, then settle the delivery. Settled through
`POST /api/v1/notice-issues/deliveries/<id>/reconcile` (Tilkynningar does not
list company messages), the recipient row and the company's timeline are settled
too. If either follow-up write fails, reconciliation still succeeds. Check the
error log and repair what is missing; a recipient row that was not settled has
no timeline entry either. The route refuses an exhausted delivery with no filed
document; fix its recipient row by hand. Settled with the SQL under
[Reconciling an UNCERTAIN row](#reconciling-an-uncertain-row), only the delivery
changes. Re-arming one or settling it NOT_SENT sends nothing, since no caller
will use the key again.

A company gets a letter only when all three hold:

1. `ONESYSTEMS_ENABLED` is `true`, for the environment.
2. The `onesystems_mailbox_allowlist` config row names the company, or is `*`.
   It starts at `none`, and a missing or malformed row reads as nobody. Change
   it with `PATCH /api/v1/config/onesystems_mailbox_allowlist` (`none`, `*`, or
   comma-separated kennitölur); no deploy. Dev talks to production One, so on
   dev it names only Jafnréttisstofa's own kennitala.
3. The kind has a case template and a valid island.is Category/Type in
   `mailbox-delivery.kinds.ts`. Every kind in use has both (`SKYRSLA` salary,
   `J-AAETLUN` equality, confirmed by Jafnréttisstofa 30 Sep 2026;
   `EFTIRLIT-SKYRSLA` and `EFTIRLIT-J-AAETLUN` for company messages, created
   17 Dec 2026; Atvinna / Tilkynning, chosen 26 Nov 2026). `OVERDUE_NOTICE` and `FINES_PRECURSOR`
   have neither: nothing sends them yet. A kind without them answers
   `UNCONFIGURED`, logged at error, before it writes a row. (A delivery whose
   template is unset after it reached One, by a rollback, answers as its row
   stands instead; see [Statuses](#statuses).) The dispatcher holds the notice without counting an
   attempt, and the reminder task emails the reminder instead.

For notices and reminders, a company failing 1 or 2 is treated as though mailbox delivery were off: the
dispatcher emails approvals and denials and holds receipts, and the reminder
task emails. Callers ask `isMailboxOpenFor` (or read `mailboxAllowlist` once
per batch); `deliverToMailbox` checks both again and answers `DISABLED`. The
flag is checked here, not in the OneSystems client: the client is not gated,
so any new consumer of the client must go through this service. Company
messages never fall back to email: see "Company-register messages" in
[the DoE database README](../../../../../apps/directorate-of-equality-api/db/README.md#mailbox-delivery-islandis-pósthólf-via-onesystems).

A quarantined company (`company.quarantined`) gets nothing: `deliverToMailbox`
returns `QUARANTINED` before it writes a row, and the next call with the same
key after the quarantine is lifted carries on.

## For callers

- Build the key with `buildMailboxDeliveryIdempotencyKey`. Its format is
  `mailbox-delivery:v1:<kind>:<companyId>:<discriminator>`. The company id is
  lowercased. The discriminator is checked as given (1-64 ASCII letters,
  digits, `.`, `_` or `-`) and then upper-cased, so `salary-20270301` and
  `SALARY-20270301` give the same key. The discriminator must come from
  stored data, e.g. the report kind and its due date as `YYYYMMDD`. Never use
  a case-sensitive id (e.g. base62) as a discriminator: upper-casing folds
  `aB1` and `Ab1` into one key, so the second notice would never be sent.
- The key is the only guard against sending the same notice twice.
  `deliverToMailbox` throws, before writing anything and even while
  `ONESYSTEMS_ENABLED` is off, on a key that is not exactly what
  `buildMailboxDeliveryIdempotencyKey` returns for the call's own kind and
  company. A key that only starts with the right prefix, such as one with a
  lower-case discriminator, is refused too.
- Deliver **sequentially**: await one delivery before starting the next.
  Every state write takes its own pool connection (`transaction: null`), so it
  cannot be rolled back with the caller's work. Holding a transaction while
  calling it, such as the cron lock (`pg_try_advisory_xact_lock` inside
  `sequelize.transaction()`), is allowed and costs one extra pool connection.
  Deliveries running in parallel each take one more and can exhaust the pool
  (`max: 5`).
- The company must already be committed.
- A failure is recorded on the row (FAILED or UNCERTAIN) and rethrown.
- `last_error` is cut to 500 characters and may contain One's own
  `ErrorMessage`, which can echo the recipient's kennitala, name or the
  subject. Never put it in a log or show it in a UI unfiltered.
  `last_error_number` is One's `ErrorNumber` as `toLoggableErrorNumber` from
  `@dmr.is/clients-onesystems` returns it: the code itself, or
  `[not a code, withheld]` when it is not code-shaped or contains anything
  kennitala-shaped. The raw value is never stored.

## Statuses

| Status             | Meaning                                                                                                                                                                                                           | What happens next                                                                                                           |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `PENDING`          | Row written, nothing sent to One yet.                                                                                                                                                                             | The next call starts it.                                                                                                    |
| `CASE_CREATED`     | One has a case (`one_case_item_id`).                                                                                                                                                                              | The next call creates the document.                                                                                         |
| `DOCUMENT_CREATED` | The PDF is filed under the case (`one_document_item_id`).                                                                                                                                                         | The next call sends it.                                                                                                     |
| `SENT`             | One confirmed the send (`sent_at`), or island.is answered that it already had this very document ([below](#a-duplicate-answer)). `island_is_document_id` is set too, unless One confirmed without a `DocumentId`. | Nothing. A repeat call returns SENT with `alreadySent: true`.                                                               |
| `FAILED`           | The failed call is safe to repeat: a CreateCase failure, a failed render, a CreateDocument rejected before it reached One's action, or any SendDocToIslandIs failure.                                             | The next call with the same key resumes from the saved ids, until `attempts` reaches 5 ([Exhausted rows](#exhausted-rows)). |
| `UNCERTAIN`        | Whether CreateDocument filed the document is unknown: a timeout, a 5xx, a `Success: false`, a response with no usable id, or a process that died mid-CreateDocument (`in_flight_step` still set).                 | **Nothing. No code path leaves UNCERTAIN.** A person reconciles it (below).                                                 |

The saved ids and `sent_at` decide what runs next, not `status`. A `FAILED`
row that already has `one_document_item_id` resumes at the send.

`Success: false` from CreateDocument is UNCERTAIN, not FAILED: repeating
CreateDocument would file a second copy. Error numbers that OneSystems confirms
are raised before anything is filed go into
`ONESYSTEMS_PREFLIGHT_ERROR_NUMBERS` in the client, which makes them FAILED.
That list is empty until OneSystems confirms it.

SendDocToIslandIs is safe to repeat with the same document `ItemID`, so every
failure of it (a `Success: false`, a timeout, a 5xx, an odd body) is FAILED,
and the next call sends the saved document again without a new CreateDocument.
`Success: false` means the mailbox did not take the document, every error comes
from Pósthólfsþjónustan, and a repeat of a document already in the mailbox is
answered as [a duplicate](#a-duplicate-answer), which is SENT (OneSystems,
26 Nov 2026). A stale send marker is not UNCERTAIN either: the next claim
clears it and sends again.

The send carries island.is's own classification, `Category` `Atvinna` and
`Type` `Tilkynning` for every kind (`mailbox-delivery.kinds.ts`), from Stafrænt
Ísland's lists. It is unrelated to One's `DocCategory`/`DocType`, which stay
empty. A send without it is refused with "Nauðsynleg gildi vantar".
`SendNotification` is not sent: island.is no longer acts on it.

### A duplicate answer

island.is refuses a repeated send with `Success: false` and
`Errors: ["Færsla þegar skráð."]` (OneSystems, 20 Oct 2026). The client takes
it as sent, and the row becomes SENT, only when all of these hold:

- `Errors` holds that text and nothing else (compared trimmed and in NFC);
- `DocumentId` is present and is the document's `ItemID` that was sent
  (`one_document_item_id`), compared without case;
- the answer has no `ErrorNumber` and no `ErrorMessage`.

Anything else, including that text without a `DocumentId` or with another
document's, is a rejection, and the row is FAILED like any other failed send.
The client logs
`… answered that the document was already sent, but not for certain of this document, treating it as rejected` with both ids, which is where to start
when the row runs out of attempts.

A row settled this way looks like any other SENT row. `sent_at` is when the
repeat was confirmed, not when the document first reached the mailbox, and no
column marks it: only the warn line
`Mailbox delivery <id>: island.is already had the document, recording it as sent` does.

CreateCase is retried after any failure: One finds-or-creates the case by
`IDNumber` + `CaseType` (OneSystems, 29 Sep 2026). A case id that loses the race
to be saved is logged (`discardedCaseItemId`).

A row is claimed at most `MAILBOX_DELIVERY_MAX_ATTEMPTS` (5) times. Every
claim adds one to `attempts`, except one whose Login fails (see
[One unreachable](#one-unreachable)). After that `deliverToMailbox` makes no call and
returns the row's own status with `skipped: 'ATTEMPTS_EXHAUSTED'`, and logs an
error with the `deliveryId` and `attempts`. Without the cap a permanent
rejection would be retried on every call. See
[Exhausted rows](#exhausted-rows). A row whose last claim died
mid-CreateDocument is still claimed past the cap, so it becomes UNCERTAIN as
usual. One that died mid-send is not: resuming the send spends an attempt, and
a row out of attempts with a send marker is exhausted like any other.

## One unreachable

Before a row is written or claimed, `deliverToMailbox` checks that the client
has a OneSystems token (`IOneSystemsService.checkLogin`, cached while valid).
When Login fails, or the URL or credentials are missing, no attempt is spent:
a wrong password, a wrong URL or One being down is a fault of the environment,
and counting it would give up every notice within five minutes.

What it answers follows the same rule as a missing case template:

- No delivery with this key, or one that got no further than CreateCase:
  `UNAVAILABLE`, with a loggable reason such as `Login HTTP 401`. Nothing is
  written. The dispatcher holds the notice; the reminder task emails the
  reminder.
- A delivery that is SENT, UNCERTAIN or under a live lease answers as it
  stands.
- A delivery holding a filed document or a marker answers its own status with
  `skipped: 'UNAVAILABLE'`. The dispatcher holds the notice and the reminder
  task neither emails nor flags it, since One may already have sent it. It
  resumes from its saved ids once Login works.

A Login that fails mid-run (the token lapsed and its renewal failed) hands the
claim's attempt back and clears the marker, since Login comes before the
action.

A failed Login is trusted for `LOGIN_RETRY_AFTER_MS` (one minute): until then
`checkLogin` answers without a request. Without it every delivery would send
its own Login, which could lock out One's service account and, with One down,
wait out the Login timeout each time. So the OneSystems client, which logs
every failed Login at error, logs at most one a minute per process. This
service logs the outage at error when it starts and again when its reason
changes, and at info when Login works again. The dispatcher logs each held
notice at warn on every look, and the daily alert names it once it is
overdue. Once Login works, every held notice goes on the next run, with
nothing to re-arm.

## Alerting

Every row that needs a person is reported once a day, by doe-api's
`NoticeOutboxTask.alertStuckMailboxDeliveries` (08:00 Atlantic/Reykjavik,
under its own advisory lock): one error-level log line,
`Mailbox deliveries need a person: …`, with the count per reason and the
`deliveryId`s (ids only, nothing personal). Error-level lines are what the
service's alerting watches. `findStuckDeliveries` is the query, and it finds:

- `UNCERTAIN` rows: reconcile them ([below](#reconciling-an-uncertain-row)).
- `INTERRUPTED` rows: a CreateDocument marker still set with its lease
  lapsed. They become UNCERTAIN only on the next call with their key, which an
  outbox row that has already given up never makes, so they are listed too. A
  lapsed send marker is not listed: it reads as a filed document not yet sent,
  and the next call with its key sends again.
- `ATTEMPTS_EXHAUSTED` rows ([Exhausted rows](#exhausted-rows)).

It runs whatever `ONESYSTEMS_ENABLED` says, since rows left from before the
flag went off still need a person. The partial index
`mailbox_delivery_status_idx` (`WHERE status <> 'SENT'`) serves it.

The same run, with the flag on, names every kind in use with no case
template, and names every `notice_outbox` row overdue (an hour old and still
`PENDING`, not waiting on a quarantine or, with the flag off, a receipt): one
held on a document One has filed but not sent, one held on an unconfigured
kind, or one failing every run. It also names every `notice_outbox` row
given up as `FAILED` in the last week (by `processed_at`): nothing retries
those, so the company has not been told. The counts are taken over every
row; at most 50 rows of each are named.

A deadline reminder that stops this way also leaves an event on the
company's timeline, on the run that stopped it: `…_UNCONFIRMED` for an
UNCERTAIN or interrupted delivery, `…_UNDELIVERED` for one out of attempts.

The admin web's **Tilkynningar** page (`/tilkynningar`, ADMIN-only, backed by
`notice-issues` in doe-modules) lists these rows and does the recovery below
without SQL: **Reyna aftur** re-arms an exhausted delivery and re-drives its
FAILED notice; **Staðfesta stöðu** reconciles an UNCERTAIN or interrupted
delivery as sent or not sent after a person has checked One. Each leaves who
did it in `last_error`. The failed list has no time window, unlike the daily alert's last week: a
failed notice stays on it until someone acts. Exhausted **reminder** deliveries
are listed but have no button: re-arming one sends nothing unless the company
is still in the tier's band with the same due date ([Exhausted rows](#exhausted-rows)),
so they still go through the SQL below. They follow the SQL below, guarded the same way
(status, marker, saved document id and `sent_at` as read, and no live lease on
Postgres's clock), with two differences: an interrupted row is settled
directly rather than first marked UNCERTAIN, and a row reconciled as sent with
no `sent_at` gets the time of the reconcile, not the real send time. The SQL is
for when the page is not an option.

## Exhausted rows

An exhausted row has used all its attempts without being sent or becoming
UNCERTAIN. It is usually FAILED, and `last_error_number` says why. A forward
status (`PENDING`, `CASE_CREATED`, `DOCUMENT_CREATED`) means the last attempt
ended without recording its outcome (the process died, or it lost the lease).
No CreateDocument of that attempt is in doubt: a CreateDocument marker would
have made the row UNCERTAIN, not exhausted. It may still hold a send marker
(`in_flight_step = 'SEND_DOC_TO_ISLAND_IS'`), which the next call resumes.
Anything else the attempt got back from One is saved in the row's ids. Only an
unanswered CreateCase can have left something in One that the row does not
name (see below).

**A row holding a filed document** (`one_document_item_id` set) is reconciled,
not re-armed: its send may have reached the mailbox, with a repeat answer the
client did not recognise as one (only "Færsla þegar skráð." naming this
document counts; see [A duplicate answer](#a-duplicate-answer)), and re-arming
it would only buy more of that answer. Check OneCRM's list of documents sent
to the mailbox. On the Tilkynningar page, **Staðfesta stöðu** offers it:
"Var sent" settles it SENT, "Var ekki sent" re-arms it from the filed document.
By SQL, settle it SENT as in step 4 of
[Reconciling an UNCERTAIN row](#reconciling-an-uncertain-row), matching its
own status instead of `'UNCERTAIN'`, or re-arm it as below.

```sql
SELECT id, company_id, kind, idempotency_key, status,
       one_case_item_id, one_document_item_id,
       last_error_number, attempts, last_attempt_at
FROM mailbox_delivery
WHERE status <> 'SENT'
  AND status <> 'UNCERTAIN'
  AND (in_flight_step IS NULL OR in_flight_step = 'SEND_DOC_TO_ISLAND_IS')
  AND attempts >= 5
ORDER BY last_attempt_at;
```

`5` is `MAILBOX_DELIVERY_MAX_ATTEMPTS`. As in the UNCERTAIN list, read
`last_error` for one row at a time and do not paste it anywhere.

Fix the cause first: a case template One does not know, a recipient One cannot
find, an outage of One itself that answered past Login. (A failing Login spends
no attempts; see [One unreachable](#one-unreachable).) Then re-arm the
row, so the next call with **the same idempotency key** resumes it from its
saved ids:

```sql
UPDATE mailbox_delivery
SET attempts = 0,
    last_error = 'Re-armed by <name> on <date>: <what was fixed>'
WHERE id = '<delivery id>'
  AND status = '<status as listed>'
  AND attempts >= 5
  AND (in_flight_step IS NULL OR in_flight_step = 'SEND_DOC_TO_ISLAND_IS');
```

Use the status the list showed: `FAILED`, or the forward status it stopped at
(a `DOCUMENT_CREATED` row with a send marker is one). A send marker left on an
exhausted row is harmless: the next call clears it and sends the filed
document again.
Re-arming does not send anything by itself; the next `deliverToMailbox` call
with the same key does. Who makes that call depends on the kind:

- A deadline reminder: the reminder task, on its next daily run, while the
  company is still in the tier's band **and only while its due date has not
  moved**. The key holds the due date, so once an admin changes it
  (`updateDueDate`) or an approval advances it, the task uses the new date's
  key and never calls this row again: re-arming it sends nothing. See
  [Orphaned reminder rows](#orphaned-reminder-rows).
- A receipt, approval or denial (`…_SUBMITTED`, `…_APPROVED`, `…_DENIED`): the
  notice dispatcher, but only for a `notice_outbox` row that is still
  `PENDING`. By the time a delivery is exhausted its outbox row has usually
  given up as `FAILED`, so re-drive that row too, after re-arming this one:
  see "Re-driving a FAILED row" under `notice_outbox` in doe-api's
  `db/README.md`. The same holds after reconciling an UNCERTAIN row to
  `FAILED` below.

## Orphaned reminder rows

A reminder delivery that is neither sent nor stuck is left behind when the
task stops calling its key: the company left the tier's band, or its due date
moved. Typically One failed SendDocToIslandIs once, which leaves the row
`DOCUMENT_CREATED` or `FAILED` (possibly with a lapsed send marker) with
attempts left and no event, and the date moved before the next run. That is a document filed in One and never sent,
outside UNCERTAIN, INTERRUPTED and ATTEMPTS_EXHAUSTED, so the daily alert does
not name it. The task runs daily, so a row it still calls was tried within the
last day. Find the rest with:

```sql
SELECT id, company_id, kind, idempotency_key, status,
       one_case_item_id, one_document_item_id, attempts, last_attempt_at
FROM mailbox_delivery
WHERE kind IN ('SALARY_REPORT_DEADLINE_REMINDER',
               'EQUALITY_REPORT_DEADLINE_REMINDER')
  AND status NOT IN ('SENT', 'UNCERTAIN')
  AND (in_flight_step IS NULL OR in_flight_step = 'SEND_DOC_TO_ISLAND_IS')
  AND attempts < 5
  AND last_attempt_at < now() - interval '2 days'
ORDER BY last_attempt_at;
```

Nothing calls such a row again, so it is harmless to leave. Do not re-arm it,
which sends nothing, and do not mint a key for it. The company gets the new
date's reminders on their own key. Record what was decided in `last_error`,
and ask Jafnréttisstofa whether the unsent document (`one_document_item_id`)
should be removed from the case in One.

## Reconciling an UNCERTAIN row

Every id One returns is logged with the `deliveryId` as soon as the call
returns, before it is saved. The log lines read
`Mailbox delivery <id>: <operation> returned`. So even when the save failed,
the id is in the logs.

1. List the rows. `in_flight_step` is always NULL on an UNCERTAIN row (a
   CHECK forces it), so the uncertain step is read off the saved ids instead:

   ```sql
   SELECT id, company_id, kind, idempotency_key,
          CASE WHEN one_document_item_id IS NULL
               THEN 'CREATE_DOCUMENT' ELSE 'SEND_DOC_TO_ISLAND_IS'
          END AS uncertain_step,
          one_case_item_id, one_document_item_id, island_is_document_id,
          sent_at, last_error_number, attempts, last_attempt_at
   FROM mailbox_delivery
   WHERE status = 'UNCERTAIN'
   ORDER BY last_attempt_at;
   ```

   Since 26 Nov 2026 a send never leaves a row UNCERTAIN, so
   `uncertain_step` = `SEND_DOC_TO_ISLAND_IS` is either a row from before then
   or one interrupted at CreateDocument whose late reply saved the document id
   afterwards (then the send may never have been attempted at all).
   `last_error` says which (`Interrupted during CREATE_DOCUMENT: ...`). Either
   way, settle it as "filed, not sent" (step 4) unless it is clearly sent: a
   resend of a document already in the mailbox is answered as
   [a duplicate](#a-duplicate-answer) and becomes SENT.

   `last_error` is left out on purpose: it may hold One's message, which can
   echo the recipient's details. Read it for one row at a time, and do not
   paste it into a ticket or a chat.

   Rows whose process died mid-CreateDocument are not UNCERTAIN yet: they
   still have `in_flight_step` set, and become UNCERTAIN only when the next
   call with their key claims them. (A row that died mid-send is not one of
   them: the next call sends again.) Find them with:

   ```sql
   SELECT id, company_id, kind, idempotency_key, status, in_flight_step,
          one_case_item_id, one_document_item_id, lease_expires_at,
          attempts, last_attempt_at
   FROM mailbox_delivery
   WHERE in_flight_step = 'CREATE_DOCUMENT'
     AND (lease_expires_at IS NULL OR lease_expires_at < now())
   ORDER BY last_attempt_at;
   ```

   A row with a live lease is still in its call; leave it alone. Treat each
   row this finds as UNCERTAIN. Either call `deliverToMailbox` again with the
   same key, which marks it UNCERTAIN without calling One, or mark it by hand,
   then reconcile it like any other UNCERTAIN row:

   ```sql
   UPDATE mailbox_delivery
   SET status = 'UNCERTAIN',
       in_flight_step = NULL,
       lease_token = NULL, lease_expires_at = NULL,
       last_error = 'Interrupted during ' || in_flight_step || ': marked by <name> on <date>'
   WHERE id = '<delivery id>'
     AND in_flight_step = 'CREATE_DOCUMENT'
     AND (lease_expires_at IS NULL OR lease_expires_at < now());
   ```

2. Find the ids. Use the saved columns. For any id that is missing, search the
   logs for the `deliveryId`.

   - `sent_at` set: a late reply confirmed the send after the row became
     UNCERTAIN. It was sent. Go to step 4, as SENT.
   - `one_document_item_id` NULL: the outcome of CreateDocument is unknown.
     Look in One under the case (`one_case_item_id`) for a document with the
     row's subject.
   - `one_document_item_id` set: the outcome of the send is unknown. Unless
     One clearly shows it sent, settle it as filed, not sent: the next call
     sends it again, and island.is answers a repeat as already sent.

3. Ask Jafnréttisstofa or OneSystems to check in One, or check island.is,
   whenever One does not show it clearly. A row from before 26 Nov 2026 left
   UNCERTAIN by a duplicate answer that did not name the document was most
   likely sent before; confirm it in OneCRM's list of documents sent to the
   mailbox before settling it SENT. Such an answer now leaves the row FAILED
   ([A duplicate answer](#a-duplicate-answer)).

4. Set the status by hand, each in its own statement. Match on `status` too,
   so a row that has changed since you looked is left alone. Clear the lease in
   the same statement.

   It was sent:

   ```sql
   UPDATE mailbox_delivery
   SET status = 'SENT',
       one_document_item_id = COALESCE(one_document_item_id, '<document ItemID>'),
       sent_at = COALESCE(sent_at, '<when it was sent>'),
       island_is_document_id = COALESCE(island_is_document_id, '<id, or leave NULL>'),
       lease_token = NULL, lease_expires_at = NULL,
       last_error = 'Reconciled by <name> on <date>: sent'
   WHERE id = '<delivery id>' AND status = 'UNCERTAIN';
   ```

   A row that went UNCERTAIN at CreateDocument has no
   `one_document_item_id`, and the SENT CHECK rejects a SENT row without one.
   Fill it with the document's `ItemID` from One: a document that was sent
   exists in One, so ask Jafnréttisstofa or OneSystems for it if you cannot see
   it yourself. Never make one up. If nobody can find it, leave the row
   UNCERTAIN. The `COALESCE` keeps an id the row already has.

   The document exists in One but was not sent. Save its id, so the next call
   sends it instead of filing a second copy:

   ```sql
   UPDATE mailbox_delivery
   SET status = 'FAILED',
       one_document_item_id = COALESCE(one_document_item_id, '<document ItemID>'),
       attempts = 0,
       lease_token = NULL, lease_expires_at = NULL,
       last_error = 'Reconciled by <name> on <date>: filed, not sent'
   WHERE id = '<delivery id>' AND status = 'UNCERTAIN' AND sent_at IS NULL;
   ```

   One did nothing (no document, or not sent):

   ```sql
   UPDATE mailbox_delivery
   SET status = 'FAILED',
       attempts = 0,
       lease_token = NULL, lease_expires_at = NULL,
       last_error = 'Reconciled by <name> on <date>: One did not act'
   WHERE id = '<delivery id>' AND status = 'UNCERTAIN' AND sent_at IS NULL;
   ```

   A `FAILED` row is resumed by the next `deliverToMailbox` call with **the
   same idempotency key**. One with a document id resumes at the send, which
   is safe even if the document did reach the mailbox: the repeat is answered
   as [a duplicate](#a-duplicate-answer) and the row becomes SENT. Both FAILED statements reset `attempts`: without
   that, a row that went UNCERTAIN on its last attempt would come back as
   `ATTEMPTS_EXHAUSTED` and never be sent. The CHECK constraints reject a status that gets
   ahead of its ids. For example, SENT needs `one_case_item_id`,
   `one_document_item_id` and `sent_at`, and a row with `sent_at` can only be
   SENT or UNCERTAIN, never FAILED (which would be resumed and sent again).

### Never mint a new idempotency key to "retry"

The idempotency key is the only thing that stops a second delivery of the same
notice. A new key makes a new row with no ids, so it runs CreateCase,
CreateDocument and SendDocToIslandIs from scratch. If the UNCERTAIN call
actually succeeded, the company gets the statutory notice twice. Always
reconcile the existing row, then call again with the same key.
