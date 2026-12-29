# Engineering team
The lead assigns disjoint files, resolves conflicts, integrates and verifies. Limit three specialists plus lead. Use architecture, implementation and independent review waves. Do not overlap writes. The reviewer defaults to read-only.

Each [profile](agent-profiles/) is an inactive template for the same filename under .codex/agents/. This sandbox denies creation there. [Codex documentation](https://learn.chatgpt.com/docs/agent-configuration/subagents) specifies standalone TOML with name, description and developer_instructions. No model override. Inherit primary model, high effort for architect, backend, firebase, security, qa, finance and reviewer, medium for frontend and devops. No extra privileges. Local parsing does not prove runtime loading. Generic delegations read the profiles as assignments. They do not establish named agent discovery.

## Generic assignment log
Each completed with inherited model (global default gpt-6.3-astra, actual runtime identity not reported). Paths are docs/agent-profiles/NAME.toml. No TOML parse errors. Each returned evidence. No named load was tested.

| Task under /root | Effort | Examination and result |
|---|---|---|
| architect | high | Mapped client state and proposed domain, presentation and trusted commands |
| frontend | medium | Identified Inter and difference between token and literal green |
| backend | high | Required atomic sales, approvals and debt posting |
| firebase | high | Identified mixed product costs and missing sale snapshots |
| security | high | Verified role and storage exposure, suggested additional ignore rules now applied |
| finance | high | Two units costing $2 each with $6 revenue and $5 expenses should lose $3. Overview costs $2 and Accounts $1.40. Both hide loss |
| qa | high | Identified missing scripts and prioritized stock, authorization and posting regressions |
| devops | medium | Reviewed dependency restore, font and audit failures |
| reviewer | high | Flagged bundle recovery, build lint bypass and missing tests at initial review |

## Recovery branch
The independent Git copy also contains .codex/agents/{name}.toml for all nine names, byte-for-byte verified against these templates. Use the branch files as the source for future changes and keep templates synchronized until in-place configuration is available. The root workspace still blocks .codex. CLI debug prompt inspection returned a permissions error. The nine completed generic assignments prove delegation only. Reloaded discovery and named invocation remain unverified.
