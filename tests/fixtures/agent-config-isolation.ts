// The SDK adds instruction files found in the user's home (~/.claude, ~/.agents, ...) to model context (D99). Tests and the
// services/apps they spawn must never read the developer's personal configuration, so an empty value turns home discovery off.
process.env.MOGURI_AGENT_CONFIG_HOME ??= "";
