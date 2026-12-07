# Headless Claude Code for the agent comparison (smoke-tested 2026-12-07)

Claude Code 2.1.337, logged in through a claude.ai subscription (`apiKeySource: "none"` in the
startup event; no `ANTHROPIC_API_KEY`). `--max-turns` is not listed in `claude --help`, so the
runner enforces a wall-clock timeout instead.

## Arm A ("files alone"), tested

```
claude -p "<prompt>" \
  --output-format stream-json --verbose \
  --model claude-sonnet-5-5 \
  --tools "Read,Glob,Grep" \
  --permission-mode dontAsk --permission-prompts none \
  --no-session-persistence \
  --safe-mode \
  --json-schema "<schema JSON>"
```

Result: exit 0; startup event shows tools `Glob, Grep, Read, StructuredOutput` and no MCP
servers; the final answer arrives as `structured_output` on the `result` event, matching the
schema. 3 turns, about 4 s on a one-message history.

## Isolation probe

A run was asked whether its system prompt or loaded instructions mention four strings that
appear only in the operator's personal instruction files. Under both `--safe-mode` and
`--restricted --strict-mcp-config` it saw none of them. The only operator trace was the
Windows user folder in the working-directory path, which the sanitiser strips before any run
is published.

## Arm C ("files plus the checker"), tested 2026-12-07

`--safe-mode` drops `--mcp-config` servers too (startup event: `mcp_servers: []`, no
`mcp__before-send__*` tools), so it cannot run arm C. Both arms therefore use
`--restricted --strict-mcp-config` for identical isolation:

```
claude -p "<prompt>" \
  --output-format stream-json --verbose \
  --model claude-sonnet-5-5 \
  --tools "Read,Glob,Grep" \
  --permission-mode dontAsk --permission-prompts none \
  --no-session-persistence \
  --restricted --strict-mcp-config \
  --mcp-config <file> --allowedTools "mcp__before-send"     # arm C only
```

Result: the before-send server shows as `connected`; the tools list is `Glob, Grep, Read` plus
the four `mcp__before-send__*` tools. Asked for Q-DEMO, the run called `check_quote` once and
reported NO_CHARGE, CHARGE, ASK ("Has the client approved Q-3?"). 2 turns, about 4 s.
