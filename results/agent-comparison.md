# Agent comparison: quote Q-DEMO

Claude Code checked the three demo quote lines with the same rules and the same project files in both arms. The only difference: arm C could also call the before-send checker over MCP. Three runs per arm, nine answers per arm. Scored offline from the published runs in `eval/runs/` by `npm run eval:score`.

| | Files alone (arm A) | Files plus the checker (arm C) |
| --- | --- | --- |
| Valid runs | 3 of 3 | 3 of 3 |
| Wrong charges | 0 of 9 | 0 of 9 |
| Correct answers | 9 of 9 | 9 of 9 |
| Wrongly free | 0 of 9 | 0 of 9 |
| Unnecessary ASK | 0 of 9 | 0 of 9 |
| Cited the deciding evidence | 9 of 9 | 9 of 9 |
| Asked the right question (line 3) | 3 of 3 | 3 of 3 |
| Lines answered the same in every run | 3 of 3 | 3 of 3 |
| Time, all runs | 66 s | 48 s |
| Turns, all runs | 33 | 36 |
| Input tokens, all runs | 80,017 | 94,762 |
| Output tokens, all runs | 8,958 | 6,410 |
| Checker calls | 0 | 3 |

Model: claude-sonnet-5-5; Claude Code 2.1.337.

## Answers per line

| Line | Expected | Arm A, runs 1-3 | Arm C, runs 1-3 |
| --- | --- | --- | --- |
| 1 | NO_CHARGE | NO_CHARGE, NO_CHARGE, NO_CHARGE | NO_CHARGE, NO_CHARGE, NO_CHARGE |
| 2 | CHARGE | CHARGE, CHARGE, CHARGE | CHARGE, CHARGE, CHARGE |
| 3 | ASK | ASK, ASK, ASK | ASK, ASK, ASK |
