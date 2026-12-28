# Decisions
- M00.0 accepted the source audit. Preserve .bolt as history. User requirements and current code evidence supersede its claims.
- M00.1 retains npm and the existing appearance. Firebase is the approved future backend. Production provisioning is excluded.
- M00.1A uses a separate snapshot and portable bundle because the workspace denies root Git metadata. This does not put the live directory under Git.
- M00.1C uses documented standalone TOML. Profiles outside .codex/agents are inactive. No global edits.
