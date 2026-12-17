# The pre-arrival quiz

Pentice sends guests a short quiz generated from their building's house rules before arrival. The results help the front desk identify which rules guests misunderstand.

## HOW TO RUN

The project runs on Node.js 24.16.0 and npm 11.13.0. From the repository root, run these commands to build and test it.

```sh
npm ci
npm run build
npm run typecheck
npm test
```

`npm test` cleans generated output, rebuilds, and runs the compiled tests. In PowerShell, use `npm.cmd` if the execution policy blocks `npm`.

Environment variable names are listed in [`.env.example`](.env.example) (`HOUSE_RULES_URL=`, `GROQ_API_KEY=`, and `QUIZ_LLM_LOGS=`, all blank by default). No environment variables or API keys are required for `npm test` or the default offline Harbor Lofts demo.

### Local HTTP demo

The app exposes guest attempts, front-desk reports, and rule updates through a local REST API. The walkthroughs below exercise these flows with documented HTTP calls.

`npm start` runs the built server, so build first.

```sh
npm run build
npm start
```

The server listens on `http://127.0.0.1:3000` and keeps attempts in `data/attempts.sqlite` across restarts. Stop it with Ctrl+C.

- **Offline Harbor Lofts demo (default):** When `HOUSE_RULES_URL` is unset or blank, `POST /attempts` serves the vetted Harbor Lofts fixture without network calls.
- **Reproducible, keyless fallback demo (both buildings):** Set `HOUSE_RULES_URL` to one of the two verified raw Markdown URLs below and leave `GROQ_API_KEY` unset or blank. On each `POST /attempts`, the server fetches the live Markdown over HTTPS, verifies its SHA-256 `rulesVersion` against that building's pinned fallback hash, and serves the matching vetted quiz. If the remote fetch fails or the downloaded bytes no longer match the verified hash, `POST /attempts` returns HTTP `503` (`{"error":"Quiz temporarily unavailable."}`) and creates no attempt.
- **Live Groq generation:** Set both `HOUSE_RULES_URL` and a nonblank `GROQ_API_KEY`. The server calls Groq (`openai/gpt-oss-20b`) within one shared 12-second deadline (at most one generation call plus one targeted repair), validates the output, and falls back to the vetted fixture only if the building and verified `rulesVersion` both match.

Verified raw house-rules URLs:

- Harbor Lofts: `https://gist.githubusercontent.com/zalza13/5840e52965f33e3723aab04496e19fe8/raw/66767148f65fc87e34e938a905faf220e024f7fc/house-rules-harbor-lofts.md`
- Pine Court Residences: `https://gist.githubusercontent.com/zalza13/5840e52965f33e3723aab04496e19fe8/raw/ac33ed9daf615aff9b5e970e2fd499f0b3890c77/house-rules-pine-court.md`

Switch buildings by setting `HOUSE_RULES_URL` before starting the server (unknown filenames fail fast at startup):

PowerShell (keyless Pine Court fallback demo):

```powershell
$env:HOUSE_RULES_URL = "https://gist.githubusercontent.com/zalza13/5840e52965f33e3723aab04496e19fe8/raw/ac33ed9daf615aff9b5e970e2fd499f0b3890c77/house-rules-pine-court.md"
Remove-Item Env:GROQ_API_KEY -ErrorAction SilentlyContinue
npm.cmd start
```

Bash or zsh (keyless Pine Court fallback demo):

```sh
HOUSE_RULES_URL="https://gist.githubusercontent.com/zalza13/5840e52965f33e3723aab04496e19fe8/raw/ac33ed9daf615aff9b5e970e2fd499f0b3890c77/house-rules-pine-court.md" \
  GROQ_API_KEY="" npm start
```

Swap the URL to `house-rules-harbor-lofts.md` to switch back to Harbor Lofts, or set `GROQ_API_KEY` to enable live generation. Existing attempts in `data/attempts.sqlite` keep reloading and scoring against their saved quiz snapshot and `rulesVersion` even after switching `HOUSE_RULES_URL`.

### Offline Harbor Lofts walkthrough

Start the server with `HOUSE_RULES_URL` and `GROQ_API_KEY` unset for the fixed answers in this walkthrough.

An attempt is one saved copy of the quiz (with its `rulesVersion`) under its own ID. Reloading it returns the same questions and, once submitted, the saved result. Only the first valid submission is kept. A repeat gets 409, and an invalid submission gets 400 and leaves the attempt open. A missing attempt or route gets 404, and an unavailable quiz source gets 503.

With the server running, paste one of these into a second terminal. Each one starts an attempt, reloads it, submits answers, and reloads it again.

PowerShell:

```powershell
$base = "http://127.0.0.1:3000"
$attempt = Invoke-RestMethod -Method Post -Uri "$base/attempts"
$url = "$base/attempts/$($attempt.id)"

Invoke-RestMethod -Uri $url | ConvertTo-Json -Depth 5

$answers = '{"answers":[{"questionId":"q1","selectedOptionIds":["B"]},{"questionId":"q2","selectedOptionIds":["A"]},{"questionId":"q3","selectedOptionIds":["D"]},{"questionId":"q4","selectedOptionIds":["A"]},{"questionId":"q5","selectedOptionIds":["C"]}]}'
Invoke-RestMethod -Method Post -Uri "$url/submit" -ContentType "application/json" -Body $answers | ConvertTo-Json -Compress

(Invoke-RestMethod -Uri $url).result | ConvertTo-Json -Compress
```

Bash or zsh, with `curl`:

```sh
base=http://127.0.0.1:3000
id=$(curl -s -X POST "$base/attempts" | node -pe 'JSON.parse(require("fs").readFileSync(0)).id')

curl -s "$base/attempts/$id"; echo

curl -s -X POST "$base/attempts/$id/submit" -H 'content-type: application/json' \
  -d '{"answers":[{"questionId":"q1","selectedOptionIds":["B"]},{"questionId":"q2","selectedOptionIds":["A"]},{"questionId":"q3","selectedOptionIds":["D"]},{"questionId":"q4","selectedOptionIds":["A"]},{"questionId":"q5","selectedOptionIds":["C"]}]}'; echo

curl -s "$base/attempts/$id"; echo
```

Expected result: the first reload shows five questions with `"result": null`. The submit returns the following, and the last reload shows the same values under `result`. Question 2 has two correct options and these answers pick only one, so it is the single miss.

```json
{"finalScore":3.64,"missedQuestionIds":["q2"]}
```

### Generation logs

Set `QUIZ_LLM_LOGS=1` before starting the server to print one line of JSON for each `POST /attempts` that runs the configured flow, meaning `HOUSE_RULES_URL` is set. The default offline demo generates nothing and logs nothing. Logging is off for any other value. `npm start` does not read `.env` files, so set the variable in the shell.

```powershell
$env:QUIZ_LLM_LOGS = "1"
npm.cmd start
```

```sh
QUIZ_LLM_LOGS=1 npm start
```

In Bash, put `HOUSE_RULES_URL` and `GROQ_API_KEY` on the same command line as shown above. Events go to the server terminal's standard output, between other output such as the `Listening on` line:

```json
{"event":"quiz_generation","buildingId":"pine-court","groqEnabled":false,"elapsedMs":412,"outcome":"fallback"}
```

| Field | Meaning |
| --- | --- |
| `buildingId` | `harbor-lofts` or `pine-court`, taken from the configured URL. |
| `groqEnabled` | A Groq key was configured. It does not mean Groq was called. |
| `elapsedMs` | Time to fetch the rules and resolve the quiz. It excludes saving the attempt and sending the response. |
| `outcome` | `generated`: the quiz passed validation, after a repair if one was needed. `fallback`: the vetted quiz was served. `unavailable`: the guest got HTTP 503. |

With a key configured, `fallback` means live generation did not produce the quiz. The event gives no reason. It holds no prompts, rules, model responses, guest data, attempt IDs, or credentials.

To test with an ignored local `.env` file, set `HOUSE_RULES_URL` to either raw Markdown URL above, add your `GROQ_API_KEY`, set `QUIZ_LLM_LOGS=1`, and start the built server with `node --env-file=.env dist/src/http/main.js`. On Windows, if Node rejects a certificate chain trusted by the operating system, use `node --use-system-ca --env-file=.env dist/src/http/main.js`. [Node.js CLI documentation](https://nodejs.org/api/cli.html#--use-system-ca)

Send `POST /attempts` and check the server event. Live Groq checks for both buildings returned HTTP 201 with five validated questions and `outcome: "generated"`. Pine Court resolved in 4.75 seconds with one targeted repair. Harbor Lofts resolved in 2.19 seconds. Keyless checks also verified the fallback for both buildings. [Verification notes](docs/grading-draft.md#configured-http-smoke-test)

### Front desk reports

After the walkthrough, run these commands in the same terminal. The attempt report shows `Review these rules with the guest`, a score of `3.64`, and `Parking` under `missedTopics`. The most-missed list counts saved submissions and shows how often each question was asked and missed.

```powershell
Invoke-RestMethod -Uri "$base/front-desk/attempts/$($attempt.id)" | ConvertTo-Json -Compress
Invoke-RestMethod -Uri "$base/front-desk/most-missed" | ConvertTo-Json -Depth 5
```

```sh
curl -s "$base/front-desk/attempts/$id"; echo
curl -s "$base/front-desk/most-missed"; echo
```

Use these routes with synthetic data on the local demo. The routes have no authentication, and quiz results record comprehension only. Question variants with the same wording can appear as separate rows when their options or correct answers differ.

### Rule updates

The server keeps rule updates in `data/rule-updates.sqlite`. On first start it saves Harbor Lofts revision 1 (parking hours for guests with reserved parking, quiet hours for everyone) and three upcoming synthetic stays:

| Stay | Reserved parking | Pre-arrival message | After publishing v2 below |
| --- | --- | --- | --- |
| `harbor-parking` | Yes | Revision 1 | Receives one update |
| `harbor-no-parking` | No | Revision 1 | Unchanged |
| `harbor-no-prior` | Yes | None | Inbox stays empty |

With the server running, publish v2 and read the inbox. A publication carries the building's whole rule set, so send the unchanged rules too.

PowerShell:

```powershell
$base = "http://127.0.0.1:3000"
$v2 = '{"revision":2,"rules":[{"id":"parking-hours","appliesTo":"reserved-parking","value":"06:00-00:00"},{"id":"quiet-hours","appliesTo":"all","value":"22:00-08:00"}]}'
Invoke-RestMethod -Method Post -Uri "$base/buildings/harbor-lofts/rules-revisions" -ContentType "application/json" -Body $v2 | ConvertTo-Json -Compress
Invoke-RestMethod -Uri "$base/stays/harbor-parking/inbox" | ConvertTo-Json -Depth 5
```

Bash or zsh, with `curl`:

```sh
base=http://127.0.0.1:3000
curl -s -X POST "$base/buildings/harbor-lofts/rules-revisions" -H 'content-type: application/json' \
  -d '{"revision":2,"rules":[{"id":"parking-hours","appliesTo":"reserved-parking","value":"06:00-00:00"},{"id":"quiet-hours","appliesTo":"all","value":"22:00-08:00"}]}'; echo
curl -s "$base/stays/harbor-parking/inbox"; echo
```

The publication returns HTTP 201 with `{"revision":2,"createdUpdates":1}`. The inbox then holds the revision 1 message and one `rules-update` whose `changes` shows `07:00-23:00` before and `06:00-00:00` after.

Sending the same revision and rules again returns 200 with `createdUpdates: 0`. The same revision with different rules, or an unpublished revision older than the latest, returns 409. A malformed body returns 400. Publishing is accepted for `harbor-lofts` and `pine-court`. Any other building ID returns 404 and records nothing. `GET /stays/:stayId/inbox` returns 404 for an unknown stay. To start the demo over, stop the server and delete `data/rule-updates.sqlite`.

## ASSUMPTIONS

The challenge uses synthetic guest data and the supplied synthetic house rules. Each building's house rules are the source of truth for its quiz.

### Approved stack

| Part | Selection |
| --- | --- |
| Application | Node.js and TypeScript |
| Quiz generation | GroqCloud free tier with OpenAI GPT-OSS 20B (`openai/gpt-oss-20b`) |
| Database | SQLite via Node.js `node:sqlite` |

### Challenge decisions

- **Unsupported questions.** Use the building’s house rules as the source of truth, reject unsupported questions, allow one targeted repair within the overall generation deadline, and use a vetted fallback for the same rules version when needed.
- **Passing and visibility.** Passing requires full credit on every question and explicit agreement to follow the full house rules. Front desk staff handling the stay use the per-attempt report to see the quiz outcome and any topics to review.
- **Retakes.** Guests can retake the quiz before check-in, and each retake creates a new attempt while preserving previous attempts and scores for analysis.
- **Immutability.** Once a guest answers, preserve the questions, answer options, their order, the correct answers, and the weights used to score that attempt.
- **Most-missed questions.** The front desk uses the list as a quick-reference guide, for team training, and to improve unclear house-rule documents or guest instructions.

**Approved scoring assumption.** Multiple-answer questions award proportional credit for correct picks and deduct proportional credit for incorrect picks, with a floor of zero. Each question has at least one incorrect option. Partial credit counts as a miss, and scores are rounded only for display. [Approved scoring contract](docs/grading-draft.md#approved-scoring-contract)

The [engineering proposal](docs/engineering-proposal.md) is the project design reference. The HTTP server defaults to the offline Harbor Lofts fixture when `HOUSE_RULES_URL` is unset or blank, and otherwise fetches the configured raw Markdown URL for Harbor Lofts or Pine Court, runs Groq generation when `GROQ_API_KEY` is nonblank within one shared 12-second deadline (generation plus at most one targeted repair), and uses the building's vetted fallback only when its independently verified `rulesVersion` matches the fetched bytes. The [agent workflow](docs/agent-workflow.md#project-inputs) records the brief's requirements, and the [grading draft](docs/grading-draft.md#verified-house-rules-and-fallback-versions) records the verified public rules URLs and hashes.

### Rule update assumptions

- Stays, rules, and inbox messages are synthetic. The inbox is a local table, and nothing is sent to a guest.
- Someone publishes each revision through the endpoint, for example once a week. Nothing schedules it. The route has no authentication, like the rest of the local demo.
- A guest is compared with the latest message they received, by rule ID and value. Only stays with a pre-arrival message qualify, and all of a revision's changes arrive in one message.
- A stay is skipped from its checkout date on, using the current UTC calendar date, whatever the server's time zone. Seeded dates are set on the first start in UTC days: check-in 7 days later and checkout 10 days later.
- Values have surrounding whitespace trimmed and inner runs collapsed before they are saved or compared. An empty `rules` list is valid and means every rule was removed.
- These rules are entered through the endpoint and are separate from the Markdown house rules used to generate quizzes. Publishing does not change any quiz or attempt.

## NOT BUILT

The tooling scaffold, deterministic scorer, attempt persistence in SQLite (with `rulesVersion` snapshots), front desk reports, configured rules fetching, bounded Groq generation and fallback, rule updates (manually published revisions and a local inbox of changes for upcoming stays), and the local HTTP server for Harbor Lofts and Pine Court are implemented. The server listens on loopback only and has no authentication. The following application work is pending.

- Retake eligibility, rule agreement and passing, and quiz delivery to guests.
- The optional browser quiz interface.
- Authentication and access control for the front desk routes.
- Multiple question-generation strategies and filtering out questions a guest previously answered correctly.
- Hosted LLM tracing and token-usage reporting. The local demo provides opt-in generation outcome logs.
- Deployment.

## AI LOG

| Agent | Contribution |
| --- | --- |
| Codex | Read the brief, set up the agent instructions and shared skill, and prepared the architecture review and implementation prompts with the project owner. |
| Claude Opus 5.5 high | Reviewed the proposed structure at `b5ab6b9` in read-only mode. The review informed the fixture-backed HTTP milestone and the generation boundaries. Proposed the scoring contract at `f5d5f5e`. |
| Sonnet 5.5 high | Implemented the tooling scaffold, stale-test cleanup, the approved scorer, SQLite attempts, the local HTTP demo, the standalone generated-quiz validator, front desk reports, and opt-in generation logs. Prepared the fresh-checkout and submission checklist. Implemented rule updates with their SQLite store, routes and tests, including UTC checkout dates and the unknown-building check. |
| Gemini Neon high | Drafted the five-question [Harbor Lofts](docs/fixtures/harbor-lofts-quiz.json) and [Pine Court](docs/fixtures/pine-court-quiz.json) quizzes. Implemented rules fetching, Groq generation, repair and fallback, and wired the HTTP flow to versioned SQLite snapshots. |
| GPT Terra 6.1 high | Verified that both pinned public rules files are retrievable anonymously and match the supplied originals byte for byte. |
| Codex | Independently reviewed the slices, verified the keyless flows and saved attempt behavior, ran live Groq checks for both buildings, and prepared the submission archive. |
| Claude | Reviewed the rule updates in a separate session before they were staged. The review led to the unknown-building check and these README updates. |

## TIME SPENT

Approximately **2 hours 59 minutes** of measured session wall-clock time through the initial live verification checkpoint on December 16, 2026, from 10:53:12 to 13:51:46 local time in Mexico City. The [four-hour checkpoint](docs/grading-draft.md#checkpoint-after-tooling-review) records the planned time allocations.
