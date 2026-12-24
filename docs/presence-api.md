# Presence API

A presence is how the Dual shows up: the desktop app, the phone, the terminal, and later voice. Every presence uses this one contract. The schemas live in `packages/protocol/src/presence.ts`, and the host implements them in `apps/host/src/host.ts`.

The host listens on loopback only and every request carries the host token (`Authorization: Bearer <token>`). A phone never calls the host directly: the companion receives its sealed requests and calls the presence API for it.

## Presence

Each request names the presence that sent it:

```json
{ "kind": "meeting", "name": "Weekly sync", "can": ["speak", "show"] }
```

| Field | Values |
|---|---|
| `kind` | `desktop`, `phone`, `terminal`, `voice`, `meeting` |
| `name` | 1–60 characters, for example a device name |
| `can` | any of `text`, `speak`, `show`, `owner` |

Capabilities:

- **`text`:** receives reply text as it streams.
- **`speak`:** receives `say` actions.
- **`show`:** receives `show` actions.
- **`owner`:** an interface the owner uses. Only an owner presence receives approval requests and run internals (tool calls and their inputs), and only an owner presence may send owner messages, answer approvals or stop runs. **A meeting presence cannot declare it:** the host refuses such a presence with `400`.

Every local presence currently shares the one host token, so a capability is a declaration, not a credential. It keeps a presence from receiving or doing what it should not by mistake. Credentials for each presence are planned, as part of detailed permissions.

## Events in

`POST /v1/presence/events` with a JSON body:

```json
{ "presence": { "kind": "desktop", "name": "Desktop", "can": ["text", "owner"] },
  "event": { "type": "owner.message", "conversationId": "…", "text": "Book the usual table for Friday." } }
```

| Event | Fields | Needs `owner` | Answer |
|---|---|---|---|
| `owner.message` | `conversationId`, `text` | yes | `202` with the queued run |
| `owner.speech` | `conversationId`, `text` (a final transcript; interim segments stay in the presence) | yes | `202` with the queued run, in the real-time lane |
| `approval.answer` | `approvalId`, `decision` (`approve`, `reject`, or `approve_chat` for an approval with `forChat`: it also answers what else would ask in that chat, for 24 hours, or until a run there is stopped, the counterpart changes or the host restarts), `counterpart?` (see [Proposed counterparts](#proposed-counterparts)) | yes | `200` with the approval; `409` if it is no longer pending |
| `run.stop` | `runId` | yes | `202` with the run |
| `meeting.started` | `conversationId`, `meetingId`, `title?`, `participants` | no | `501` for now |
| `meeting.ended` | `conversationId`, `meetingId` | no | `501` for now |
| `meeting.question` | `conversationId`, `meetingId`, `from`, `text` | no | `501` for now |

Meeting events are for a meeting app that calls the host. Nothing sends them yet, so the host answers `501`. Meetings through OpenMeet don't need them: OpenMeet is an MCP server, and the host calls it. See [how that works](architecture.md#how-the-harness-is-connected-today).

Other answers: `400` for a body that does not match the contract (including a meeting presence that declares `owner`), `403` for an owner event from a presence without `owner`, `404` for an unknown conversation, run or approval, and `503` when the host is shutting down.

### Proposed counterparts

When the owner asks for a new Dual in chat, the approval's `tool` is `propose_counterpart` and its `input` is a `CounterpartProposal` (`counterpartProposalSchema` in `packages/protocol`): `templateId`, `name`, `role`, `style`, `responsibilities`, `traits?`, `access` (`files`, `web`, `apps` by name), `routines` and `firstTask`. All of it is a suggestion and grants nothing.

To approve, send the owner's choice as `counterpart`: `name`, `role`, and only the access the owner turned on (`workspace`, `web`, `apps` by connected account, `servers`), in the shapes `POST /v1/counterparts` takes. Without `counterpart`, the new Dual gets the proposed name and role and no access, so a presence that cannot show the choices should say so. `counterpart` on any other approval is refused with `400`. If the choice cannot be used (an unknown folder, or too many counterparts), the host answers `400` or `409` and the approval stays pending.

Once approved, the counterpart's id is the approval's id, the approval carries the `choice`, and its first chat exists. Suggested routines are in that chat, paused.

The host turns owner messages and speech into triggers for the orchestrator in `packages/core`, and passes stops and approval answers to it.

Each run records what started it as its `origin`, sent with every `run.updated`: `message` or `speech` with the presence `kind` (never its name, which is self-declared and would reach every presence), `schedule` with the routine's kind, `hand_off` for work a live turn handed off, or `connector` with the app and event (such as `gmail` and `new_email`) for work an app event started. A question in a meeting is `speech` with the kind `meeting`, and the notes afterwards are `connector` with `openmeet` and `meeting_ended`. Handed-off and connector work asks before every write, external or commitment action, whatever the owner's policy allows.

Each conversation has two lanes, each running one run at a time. Typed messages go to the `normal` lane. Speech goes to the `realtime` lane: a fast model gives a short reply, so it never waits behind a long run. Speech turns that are still waiting are stopped and their words join the newest one, so the reply answers the whole thought. A live turn sees the owner's requests and the assistant's text replies, without raw tool calls or results. Those replies can still quote fetched content such as an email. When it needs more work, it hands the task to a new run in the normal lane, which asks the owner before every action that changes something. A read policy of `ask` does not stop hand-offs; denying reads, or `hand_off` itself, does.

Reading state (conversations, transcripts, runs, approvals, settings) stays on the plain `GET` endpoints under `/v1/`. Those are queries, not events.

## Actions out

Actions come out on a conversation's event stream, either as server-sent events or over a WebSocket:

- `GET /v1/events?conversationId=…&presence=<kind>&name=<name>&can=<comma-separated capabilities>`. Resume with `Last-Event-ID`.
- `GET /v1/stream?…same parameters…&after=<seq>&runId=<optional>`, upgraded to a WebSocket.

Each frame is a `StreamEvent`: `{ seq, runId, conversationId, at, data }`. The host sends a presence only the actions its capabilities allow, both live and on replay:

| `data.type` | Means | Sent to |
|---|---|---|
| `run.updated` | Run status: queued, running, finished, with its outcome, its `lane` (`normal` or `realtime`) and its `origin` | every presence |
| `text.delta` | Reply text as it streams | `text` |
| `say` | Speak this aloud | `speak` |
| `show` | Display this, for example a suggested reply | `show` |
| `approval.updated` | An approval request, or its resolution | `owner` |
| `harness.event` | Run internals: model steps, tool calls, guards, reply checks. After a `reply.checked` event with `corrected: true`, drop the reply text streamed so far: the model is writing it again | `owner` |

Nothing produces `say` or `show` yet: live replies stream as `text.delta`, so a presence needs `text` to receive them. What the Dual says in a meeting goes to OpenMeet, not out here.

## Not yet

- Meeting events are accepted by the contract but not handled.
