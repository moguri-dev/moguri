# agento11y and Grafana Agent Observability

Research and decision for part 1 of
[#136](https://github.com/moguri-dev/moguri/issues/136). Checked on 2026-12-05
against `grafana/agento11y` main (Apache-2.0) and Moguri SDK 0.32.5.

## Decision

Moguri aligns its existing metadata-only OTLP export with agento11y's format.
It does not depend on the `agento11y` binary at runtime, does not ship an
agento11y plugin, and does not vendor agento11y guard packs. The privacy
contract in [otlp-export.md](otlp-export.md) stays unchanged: off by default,
metadata only, no prompts, responses, tool arguments or results.

Why:

- agento11y plugins wrap a single coding agent's own hooks (Claude Code,
  Codex, Pi, OpenCode and others). Moguri is a harness with its own
  authoritative event stream and exporter, so a plugin would duplicate the
  exporter and need upstream maintenance in Grafana's repository.
- agento11y already ingests OpenTelemetry GenAI spans, locally and in Grafana
  Cloud. Emitting compatible spans reaches both with one code path.
- A runtime dependency on an optional binary found on `PATH` would add a
  process Moguri does not own and cannot qualify.

## What agento11y expects

A span becomes an agento11y generation when it carries
`agento11y.record="true"` (span or resource attribute) and:

- `gen_ai.operation.name` (`chat`, `generate_content`, `text_completion` or
  `invoke_agent`), `gen_ai.provider.name` and `gen_ai.request.model`;
- optionally `gen_ai.conversation.id` (otherwise each trace is its own
  conversation), `gen_ai.agent.name` (otherwise `service.name`), and
  `gen_ai.usage.input_tokens` / `gen_ai.usage.output_tokens`.

Cost is computed at ingest from tokens and the model price, not from
client-reported cost. Content (`gen_ai.input.messages`,
`gen_ai.output.messages`) is optional and Moguri never sends it.

Destinations:

- **Local app** (`agento11y local start`): OTLP/HTTP at
  `http://127.0.0.1:8765/otlp/v1/traces` and `/otlp/v1/metrics` (another port
  when 8765 is busy). Marked generation spans must be **protobuf**; the daemon
  rejects JSON payloads that contain the marker.
- **Grafana Cloud**: the stack's OTLP gateway (`https://otlp-gateway-<region>.grafana.net/otlp`)
  with Basic auth and a token that has `traces:write` and `metrics:write`.

## Gap in Moguri's exporter today

| agento11y needs | Moguri 0.32.5 export |
| --- | --- |
| OTLP protobuf for marked spans (local app) | OTLP/HTTP JSON only |
| Collector path prefix (`/otlp`) | Origin only; custom paths are refused |
| `agento11y.record` marker | Not set |
| `gen_ai.operation.name` | Not set |
| `gen_ai.provider.name`, `gen_ai.request.model` | Only for public GitHub Copilot catalogue models |
| `gen_ai.agent.name` | Not set (`service.name` is used) |
| `gen_ai.conversation.id` | Not set; each turn is its own trace |
| `gen_ai.usage.input_tokens` / `output_tokens` | Set when reported |

So Moguri cannot point its exporter straight at agento11y today. The
supported route is a user-owned OpenTelemetry Collector on loopback, which
Moguri already allows (literal loopback HTTP).

## Collector recipe (works with current Moguri)

Run an OpenTelemetry Collector (contrib distribution, for the `transform`
processor) with this configuration, then set Moguri's OTLP collector to
`http://127.0.0.1:4318` in **Settings / General / OTLP export** and review
traces and metrics.

```yaml
receivers:
  otlp:
    protocols:
      http:
        endpoint: 127.0.0.1:4318
processors:
  transform/agento11y:
    trace_statements:
      - context: span
        statements:
          # Only model spans with a public provider and model become generations.
          - set(attributes["gen_ai.operation.name"], "chat") where attributes["gen_ai.request.model"] != nil
          - set(attributes["gen_ai.agent.name"], "moguri") where attributes["gen_ai.request.model"] != nil
          - set(attributes["agento11y.record"], "true") where attributes["gen_ai.request.model"] != nil
  batch: {}
exporters:
  otlphttp/agento11y:
    # Local app. For Grafana Cloud use the stack's /otlp gateway and Basic auth headers.
    endpoint: http://127.0.0.1:8765/otlp
    encoding: proto
service:
  pipelines:
    traces:
      receivers: [otlp]
      processors: [transform/agento11y, batch]
      exporters: [otlphttp/agento11y]
    metrics:
      receivers: [otlp]
      processors: [batch]
      exporters: [otlphttp/agento11y]
```

Limits of this route: only model calls whose provider and model are public
catalogue identifiers become generations, every turn is a separate
conversation, and tool/MCP spans stay ordinary spans. This recipe follows
agento11y's documented ingest rules; it has not been run end to end against a
live agento11y daemon in Moguri CI.

## Follow-up in the SDK

A native preset needs exporter changes in `moguri-sdk`, which is a protocol and
review-disclosure change (new disclosure version, migration of the
`telemetry.export_configured` history):

- an opt-in "GenAI semantic conventions / agento11y" disclosure that adds
  `gen_ai.operation.name`, `gen_ai.agent.name="moguri"`, an opaque per-epoch
  `gen_ai.conversation.id` alias for the session, and the
  `agento11y.record` marker on model spans;
- OTLP protobuf encoding next to JSON;
- an allowed collector path prefix, so Grafana Cloud's `/otlp` gateway works
  without a collector;
- `gen_ai.provider.name` for every provider whose identifier is public, not
  only GitHub Copilot.

## Dashboards

Part 2 of #136 borrows agento11y's analytics model where Moguri has the data:
cost by session, project and model, tool and MCP failures, and whether work
merged (linked PR state). See the Overview and Tools & MCP pages in
[workspace-experience.md](workspace-experience.md). Languages touched and
per-workspace cost need new SDK aggregates and are not shown yet; skill usage
is not recorded separately from tool calls.

## Guards

agento11y guard packs are regex rules in `guards.toml` that a host hook sends
to the daemon before each tool call, plus secret redaction of tool arguments,
and `agento11y guards test '<cmd>'` evaluates a command offline. Moguri's
guardrails ([settings/guardrails.md](../settings/guardrails.md)) are
service-enforced tool rules (`ask`/`allow`/`deny` by tool and path prefix),
remembered command families, a website allowlist and environment policy, and
hard denies win over Autonomous/Autopilot. The models differ: agento11y
matches text patterns, Moguri binds actual tool identities and approvals.
Importing packs is not planned. A "test a command against policy" dry run for
Moguri's own rules is a reasonable follow-up and needs an SDK query; it is
tracked separately rather than in this change.
