# Engineering team
The lead assigns disjoint files, resolves conflicts, integrates and verifies. Limit three specialists plus lead. Use architecture, implementation and independent review waves. Do not overlap writes. The reviewer defaults to read-only.

The runtime profiles live in `.codex/agents/`. The [templates](agent-profiles/) retain copies of all nine files. [Codex documentation](https://learn.chatgpt.com/docs/agent-configuration/subagents) specifies standalone TOML with name, description and developer_instructions. No model override. Inherit primary model, high effort for architect, backend, firebase, security, qa, finance and reviewer, medium for frontend and devops. No extra privileges. Local parsing does not prove runtime loading. Generic delegations read the profiles as assignments. They do not establish named agent discovery.

## Historical generic assignment log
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

## M00.1R named invocation
The initial recovery session used generic assignments because it lacked a named selector. The canonical workspace exposes all nine tracked `.codex/agents/*.toml` profiles. They match the templates byte for byte. The runtime lists the corresponding descriptions and effort settings. Named runs used explicit `agent_type` with unrelated task names, inherited context and no overrides. Agents reported their distinct responsibilities before consulting project files. This supports automatic role instruction loading. The runtime offers no independent trace of every instruction or actual inference effort.

| Wave | Named roles | Read-only assignments |
|---|---|---|
| 1 | architect, frontend, backend | Canonical references, visual coverage, manifest scope |
| 2 | firebase, finance, security | Installed Java requirement, deferred financial issues, lock sources |
| 3 | qa, devops, reviewer | Browser evidence, repository and dependencies, scope and acceptance |

See [M00.1R](milestones/M00.1R.md) for independent findings.
