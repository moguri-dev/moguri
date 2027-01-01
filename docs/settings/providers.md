# Providers

Technical reference for **Settings / Providers**. The app shows a short summary;
this page keeps the full detail.

## Availability

- Provider and model availability preferences belong to the current profile.
- Disabling a provider keeps its login and configuration but blocks new model selections and new model calls
  (admissions) through it. Calls that already ran keep their actual outcome and charges.
- Enabling a provider never signs in or starts inference. Refreshing the model list never signs in or starts
  inference either.
- While an enabled agent harness reports that it is not signed in (or its executable is missing or
  unsupported), the desktop refreshes model availability once when the window regains focus, when this
  page opens and when the composer's Model menu opens, at most once every 15 seconds. This picks up a
  `claude auth login`, `codex login`, `agy` or `gemini` sign-in made in a terminal without a manual
  refresh. It reads the same sign-in status as **Refresh available models** and never signs in.
- Until the profile's provider inventory loads, no default models are substituted.

## Agent accounts

Protocol 144. Each enabled harness lists its accounts: the default one (the agent's own sign-in, never
moved or removed) and up to seven added ones. Adding creates an empty folder and shows the sign-in
command to run yourself; Moguri starts no sign-in and reads no credential. Selecting applies to new
turns. Every account shows its own usage with source and freshness. Harnesses with one account give
the reason. See [Several accounts of one agent](../setup.md#several-accounts-of-one-agent).

## Claude Code sessions outside Moguri

Off by default (`externalSessions.enabled`, protocol 143). On, Moguri lists the Claude Code sessions on
this computer with `claude agents --json --all`. The hook is a separate, reviewed step: the dialog shows
the exact diff of your Claude Code settings file, consent is bound to that diff, and removal takes out
only what Moguri wrote. Turning the switch off removes the hook first. See
[Claude Code sessions started outside Moguri](../setup.md#claude-code-sessions-started-outside-moguri).

## Review agent

`review.model` (protocol 142) names the model the review agent runs on. None by default, so the first
review asks. Only hosted and local models are offered; agent harnesses and Kupo are refused, and a
missing model is an error, never replaced. The review agent sees only the change, its changed files,
the work item and the repository's rules. It reviews a chat's change or a
[pull request without a chat](../setup.md#reviews-of-a-pull-request-without-a-chat). See
[Review notes and the review agent](../setup.md#review-notes-and-the-review-agent).

## Enabled models and sources

- Only models that are enabled and available appear in model pickers, work through `/model`, or are used
  by routing.
- A model that several providers offer has one row under each provider (protocol 141). Each row has its
  own switch, so you can use the model from both, or turn one provider's offering off. The row names the
  preferred provider, which Kupo uses when its policy names none; change it under **Settings / Kupo
  routing / Model and provider**. Nothing switches to another provider when one becomes unavailable.
- When a provider offers models of several AI labs, such as OpenRouter, each lab has a switch that turns all
  its models from that provider on or off at once. It is hidden while you search or filter.
- The star on a row keeps that provider's model in the **Starred** group at the top of every model
  picker. It changes no permission.
- The list groups models by the provider that serves them, then by AI lab when a provider offers models from several labs. Every group starts collapsed;
  searching or filtering opens the groups that match. **Order by price** lists free models first (local
  models and providers that declare a zero price), then priced models from the cheapest output price, then
  models without a known price. **Providers** and **AI labs** filters narrow the list. Prices come from the
  provider's own catalogue for pay-per-use providers (OpenRouter, Anthropic API, OpenAI API, Gemini API,
  Vertex AI, Bedrock, Azure, xAI, Mistral, Groq, DeepSeek) or Moguri's
  published API-equivalent table; they are not your bill. The same grouped list is used by Kupo's model
  pool, Cascade classes and the legacy approved-solver list (D59).
- Provider declarations and AI lab labels are not proof of model family, independence or quality.
- With no models, nothing is guessed: sign in to a provider or configure one.
- If a change is not acknowledged by the service, inspect the saved state before retrying.

## Model providers (page help)

Model-provider authentication is separate from GitHub repository integration. Configure Local endpoints
under Local models. No provider is substituted when a connection fails.

## Accounts

Connect GitHub Copilot or your own OpenRouter, Anthropic API, OpenAI API, ChatGPT, Google Gemini API,
Vertex AI, Amazon Bedrock, Azure OpenAI, xAI API, Mistral API, Groq or DeepSeek API account. Keys and
sign-in tokens stay in your OS keychain and never reach the renderer, logs or model context. API keys
bill the provider's API; Sign in with ChatGPT uses your ChatGPT plan. Claude.ai subscription sign-in is
not offered because Anthropic does not permit it for third-party apps.

- **Amazon Bedrock** asks for a Bedrock API key and the AWS Region it was created in. Only models and
  inference profiles that Region can call are listed.
- **Azure OpenAI** asks for the API key, the resource endpoint (`https://<resource>.openai.azure.com`)
  and your deployments, one `deployment-name=model` per line. Each deployment becomes one model.
- **Vertex AI** uses a Google Cloud API key. Moguri never reads Application Default Credentials,
  service-account files or AWS profiles; only the key you paste is used.
- Gemini models offered by both the Gemini API and Vertex AI are listed under each and can be used from
  either.
- To change a Region, endpoint or deployment, use **Replace key** and save the key again with the new
  details.

## Agent harnesses

Agent harnesses are off by default. Each harness runs your own installed command-line agent with your
own sign-in; Moguri never installs it or collects its credentials. Harnesses support Local only, the
Unlimited budget, and text and pasted text input (Claude Agent also takes images). Switches save immediately; refresh available models
afterwards to recheck the harness version and sign-in.

## Claude Agent

Runs your own installed, unmodified Claude Code with your own sign-in. **Sign in
to Claude Code** runs its own `claude auth login`: your browser opens Anthropic's page, you sign in
there, and the models are read again. A banner with the same button appears when nobody is signed in,
when the models could not be refreshed because of the sign-in, or when a chat stopped for that reason.
Moguri never installs Claude Code or sees Claude credentials. Claude Code makes
its own model calls and runs its own tools after Moguri approves each call. Local only, Unlimited
budget, text and pasted text.

Both transports (Claude Agent SDK and the Claude Code stream-json protocol) launch the same executable.
Moguri never runs a Claude binary bundled with the SDK. Changing the switch, transport or executable
rechecks its version and sign-in automatically; a new sign-in is picked up when you return to Moguri.

The models are the ones your Claude Code reports, with exact versions; older ones are under **More
models**. If that list cannot be read, only the model families are offered and a warning says why.

- **Installed version**, **Newest version** and **State** say whether your Claude Code is outdated.
- **Update Claude Code** runs the update command of your own install, shown beside the button. When
  Moguri cannot run it, the card shows the reason and the command to copy. A failed update shows its
  error and leaves the installed version in use.
- **Refresh**, beside the installed version, checks the version, its models and the newest release again.
- An update waits for Moguri's own Claude Agent chats and says so. Other open Claude Code sessions do not
  stop it with the native installer. An install whose files are replaced (Homebrew, WinGet) asks first.
- **Update Claude Code automatically** is off by default. When on, Moguri runs the same update by itself
  once its own Claude Agent chats have finished.
- When a chat's model needs a newer Claude Code, the message above the prompt says so and has the same
  **Update Claude Code** button.
- If the saved executable is one fixed version (`.../claude/versions/2.1.334`), Moguri warns that updates
  will not reach it and offers the launcher, `~/.local/bin/claude`.

## Codex Agent

Runs your own installed Codex CLI through `codex app-server` with your own `codex login` (ChatGPT or API
key). Moguri never installs Codex or collects Codex credentials. Codex asks Moguri before commands and
file changes; anything it runs without asking (its own exec-policy rules, or known-safe reads in older
versions) is checked against your policy afterwards. Local only, Unlimited budget, text and pasted text.

Codex models come from your login's `model/list`. Changing the switch or executable rechecks its
version and sign-in automatically; a new sign-in is picked up when you return to Moguri.

## Antigravity Agent and Gemini CLI Agent

Run your own installed Antigravity CLI (`agy acp`, version 1.5 or newer) or Gemini CLI
(`gemini --acp`) over the Agent Client Protocol. Sign in by running `agy` or `gemini` in your own
terminal with Google's flow (Gemini CLI can also read a key from its own `~/.gemini/.env`); Moguri never
installs them, signs in for you or reads their credentials, and Google credential variables are not
passed to them. Each tool the agent asks permission for needs a Moguri approval, answered once; reads it
runs without asking are checked against your policy afterwards. Both are blocked while your default tool
decision is deny. Local only, Unlimited budget, text and pasted text.

Models come from the agent's own session setup. Changing the switch or executable rechecks its version
and sign-in automatically; a new sign-in is picked up when you return to Moguri.

## Chat names

Naming is one tool-less, separately charged model call after the first reply, using the first prompt's
text. It prefers a configured loopback model, a current price estimate, then the actual solver model
(original wording). The "Automatic" naming model choice runs in the chat's original Env. Your
Env, budget and chosen names are preserved. Legacy chats are not renamed; saving this setting does not
run a model.

**Rename the chat when the topic changes** (default on) applies only to chats Moguri already named. When a
new request, plus any steers since the last naming, shares almost no vocabulary with the current title and
the previous naming source, Moguri makes one more naming call with the current title and the new text. The
model may keep the title. At most three renames per chat; a title you set yourself is never replaced.
