# UniGuardian AI

React + Vite Arabic RTL university portal (Student, Faculty and Student Affairs dashboards) with an Express backend, SQLite persistence, authenticated role-scoped academic services and an AI assistant. Google Gemini is the default provider; an OpenRouter free-model transport is available as an alternative. This is a local academic demonstration with fictional data, not an officially integrated university system.

## Start locally (Node 22.13 or later)

Install dependencies once:

```sh
npm install
```

The root `.env` is read by the backend only. `AI_PROVIDER=groq` (Groq Cloud, free plan) is the primary provider with Gemini (`GEMINI_API_KEY`) as an automatic fallback; `AI_PROVIDER=gemini` or `openrouter` select those providers alone.
`.env.example` documents optional `GEMINI_MODEL` and `API_PORT` settings without secrets.
If setting up a new checkout, copy `.env.example` to `.env` and enter your own key locally.
Do not overwrite an existing `.env`.

### Alternative provider: OpenRouter / free Qwen

Set these values in the existing server environment, then restart only the UniGuardian backend:

```dotenv
AI_PROVIDER=openrouter
OPENROUTER_API_KEY=your_server_key
OPENROUTER_MODEL=
```

Leave `OPENROUTER_MODEL` blank to select an available `qwen/...:free` model automatically, or specify an exact `provider/model:free` ID, including another model family. The server verifies zero prompt/completion/request pricing against OpenRouter's live catalogue, caches availability for five minutes, and enforces zero-price routing without paid fallbacks. If no suitable model is listed, it returns `model_unavailable`; it does not silently select another model family. Availability can change. When no free Qwen model is listed, an explicitly configured alternative such as `google/gemma-4-31b-it:free` must still pass the live zero-price check.

Switch back with `AI_PROVIDER=gemini`; keep the existing Gemini variables. Both providers share the same authorized SQLite retrieval, pseudonymized context, deterministic GPA calculation, conversation handling and response validation. The OpenRouter transport uses Node's built-in fetch and adds no dependency. Schema-capable models receive JSON Schema; other JSON-capable free Qwen models receive the same schema in the prompt with JSON mode and backend validation. Provider errors remain explicit failures, with no academic-record dump. No provider key belongs in a `VITE_` variable.

Terminal 1 — backend:

```sh
npm run dev:server
```

Terminal 2 — frontend:

```sh
npm run dev
```

Open **http://localhost:5173** (http://127.0.0.1:5173 also works).
The backend binds to **127.0.0.1:4001**. Vite proxies `/api` to it; the browser uses only relative API URLs. Vite reads the non-secret `API_PORT` setting as well, so a deliberate port change stays consistent. `API_PROXY_TARGET` is an explicit override.
Keep both terminals running. Port 5173 is fixed to keep cookie/origin handling predictable.

For a frontend production-build check locally, keep the backend running and use `npm run build` then `npm run preview`; the preview URL is http://localhost:4173.
Use `npm run start:server` to start the backend without file watching.

## Student service pages (internal simulations)

The Student Dashboard shortcut cards open four read-only pages backed by the same SQLite database as every other screen (`src/student/`):

| Card | Page | Data used |
| --- | --- | --- |
| البلاك بورد | Blackboard | enrolled courses, section schedule, midterm grades, assignments with due-date status, attendance, latest notifications |
| تسجيل المقررات | Course registration | current enrollment and credits, other sections offered this semester with a schedule-clash check, remaining program hours, registration-guidance requests |
| بانر - الخدمات الذاتية | Academic record | GPA, completed/remaining hours, quality points and progress, current-term courses, the student's requests and decisions |
| التقويم الأكاديمي | Academic calendar | assignment due dates, scheduled appointments, weekly class timetable |

The current page is kept in the URL hash (`#/blackboard`, `#/registration`, `#/records`, `#/calendar`). Each page states that it is an internal simulation and is not connected to any university system. The email and knowledge-resources cards remain unavailable placeholders. Data that the project does not store is reported as unavailable rather than invented: official calendar dates (semester start/end, registration windows, exams, holidays), seat limits, prerequisites, registration add/drop, a historical transcript with per-course final grades, and Blackboard content such as announcements or files. A grade or status changed by Faculty or Student Affairs appears on these pages immediately.

Technically the pages use the student view plus a read-only `portal` block (`studentPortal()` in `src/academic/service.js`) that lists every section of the current semester and flags the student's own enrollments.

## Groq primary provider and failover

`AI_PROVIDER=groq` uses Groq's OpenAI-compatible API (`server/groq.js`, no new dependency) with the server-side `GROQ_API_KEY`. The chain is `openai/gpt-oss-120b` (answers), `openai/gpt-oss-20b` (planning, and failover) and then Gemini. Each provider is tried at most once per call, a provider-wide cooldown applies only to quota or credential errors (HTTP 429/401/403/404), and 503 or timeouts never block other users. A successful plan is kept for five minutes, so retrying after a failed generation call does not plan again. An answer rejected by the evidence validator gets one corrective retry on a different model; the validator itself is unchanged.

Groq's free plan limits each model to 8,000 tokens per minute (a token bucket, refilled continuously) and 200,000 tokens per day. A question costs roughly 5,000-10,000 tokens, so a model supports about 20-40 questions per day; the adapter waits (bounded) for the per-minute refill, skips a model whose daily quota is spent and falls through the chain. Do not rehearse heavily on the day of the defense. The response and the chat badge name the provider and exact model that produced each answer.

## Assistant answers: Gemini versus fallback

Every assistant reply is labelled in the chat panel. A green badge means validated model output (`mode: ai`, or `cached` for a repeated question); an amber badge means a fallback or failure notice that was **not** generated by the AI (`mode: fallback`). The API returns `mode` and `provider` with each chat response and stores them with the session history. When Google returns HTTP 503 ("high demand") the server retries up to three times with a short backoff (planning timeout 25 s, generation timeout 40 s, 8 provider calls per minute) before reporting that the provider is busy.

## Local accounts

| Role | Login | Password | Scope |
| --- | --- | --- | --- |
| Student — Sara | s2300147 | Demo@1234 | Own academic records |
| Another student | s2600002 | Student@2026 | Own academic records |
| Faculty — Amal Hassan | f1001 | Faculty@2026 | SEC001, SEC004, SEC007 |
| Faculty — Mona Khalid | f1002 | Faculty@2026 | SEC002, SEC005, SEC008 |
| Faculty — Faisal Omar | f1003 | Faculty@2026 | SEC003, SEC006 |
| Student Affairs — Asmaa | emp2001 | Affairs@2026 | Dammam administrative records |
| Student Affairs — Ahmed | emp2002 | Affairs@2026 | Riyadh administrative records |

Student logins use s + 7–9 digits; faculty f + 4 digits; employees emp + 4 digits.
Sara's previous student.demo alias remains supported. Other student IDs are s2600002 through s2600030.

## Academic records and sessions

- The linked deterministic seed still contains 30 students, 3 faculty, 2 employees, 6 courses and 8 sections.
- Sara's original profile, 207 quality points, 60 completed credits, saved GPAs, five midterm grades and attendance remain the baseline.
- Express authenticates accounts against the existing academic service. A random server-owned session token is stored in an HttpOnly, SameSite=Strict cookie. Role, user ID and conversation history submitted by the browser are not trusted.
- Server authorization applies to all portal reads, updates and chat retrieval. Faculty access only their sections, even when a student also belongs to other sections. Administrative access is center-scoped, excludes assessment detail and restricts appointments to their assigned employee. Students access their own records.
- Mutations require a session CSRF token and a permitted local origin. Login and chat limits, message-size limits, session expiry and single-flight chat requests are enforced.
- Sessions last two hours and survive frontend refresh; logging out or restarting the backend ends the session and its conversation. The backend retains up to 12 conversation exchanges per session and follow-up selections. Browser chat closes do not discard conversation history; production Gemini requests do not contain transcripts.
- SQLite is the authoritative academic store at `.data/academic.sqlite`. Reads reload a consistent SQL snapshot; validated changes, notifications and audit records commit in one SQLite transaction. A backend restart keeps academic changes while requiring fresh login.
- The former browser localStorage database is left untouched but is no longer an authority or uploaded to the server. Existing records and saved GPA snapshots are seeded consistently; subsequent academic edits use the shared backend.
- Existing student UI, staff sidebars, calculator, role workflows and styles are preserved.

## SQLite migration and committee demonstration

Default database file: `.data/academic.sqlite` (resolved relative to the project root).
Set backend-only `ACADEMIC_DB_FILE` to choose a different SQLite path. The built-in `node:sqlite` driver adds no npm dependencies; Node 22 currently emits an experimental-driver warning.

Initialization happens automatically before Express starts, or explicitly with `npm run db:init`. Migration `server/migrations/001_academic.sql` and the initial import run inside `BEGIN IMMEDIATE` / `COMMIT`. `schema_migrations` records the applied version. On the first successful initialization only, the source is the existing `.data/academic.json` (or `ACADEMIC_DATA_FILE`) if present; otherwise it is the existing `createAcademicSeed()` dataset. Every imported object is reconstructed and deep-compared with the source before commit. Invalid JSON, unknown fields, broken relationships or import differences abort initialization instead of silently replacing records. Existing initialized databases never reseed or re-import JSON, so restarts preserve changes. The old JSON save (when present), seed and Sara baseline remain migration/initialization references; the unused JSON writer has been removed. Production never writes JSON or uses browser localStorage.

Tables:

- Authentication/profiles: `users`, `user_aliases`, `students`, `student_profiles`, `student_academics`, `faculty`, `employees`.
- Teaching: `courses`, `sections`, `enrollments`, `assignments`, `submissions`, `grades`, `attendance`.
- Administration: `requests`, `appointments`, `notifications`, `audit`.
- Migration/state: `schema_migrations`, `app_metadata`.

Scalar values occupy real SQL columns, not JSON blobs. Primary/foreign keys, unique indexes, checks and cross-table triggers protect relationships and assessment ranges. Foreign keys are enabled on every application connection. Related user/profile keys are deferred until transaction commit. Revision triggers invalidate recommendation caches even when another SQL connection updates a record.

Run `npm run db:inspect` for a **read-only** report of the exact file path, table counts, applied migrations, `PRAGMA integrity_check`, `PRAGMA foreign_key_check`, and every actual retrieval query. It never prints user passwords or API keys. Initialization is separate from inspection.

Code walkthrough:

1. `server/index.js`: opens SQLite, injects the repository into the existing service, starts the unchanged API.
2. `server/database.js`: lossless initialization, dashboard snapshots, transactional writes; `server/academic-queries.js`: role-scoped, relevant chat SQL queries.
3. `src/academic/service.js`: validates opaque sessions, authenticates current SQL users, applies dashboard permissions and commits academic actions; `chatCatalog()` / `chatRecords()` bridge authenticated identity to the SQL repository.
4. `server/app.js`: `/api/auth/login`, `/api/portal/view`, `/api/portal/actions`, `/api/chat` use that database-backed service and server-owned sessions.
5. `server/assistant.js`: validates the model plan, constructs pseudonymized authorized context, calculates GPA scenarios, validates citations/numbers, and handles response/cache/failure state. `server/gemini.js`: `plan()` and `generate()` make the real SDK calls. `server/retrieval.js` / `server/answers.js` are failure-only fallbacks, not the primary chat engine.
6. `tests/database.test.js`: demonstrates separate-process persistence, exact import equality, SQL constraints, atomic rollback, all mutation types, role isolation, and SQL/API grade changes appearing immediately in HTTP chat.

Representative **actual runtime** queries (the complete fixed list is exported as `retrievalQueries`):

```sql
SELECT "id", "enrollmentId", "kind", "submissionId", "score", "outOf" FROM "grades" ORDER BY rowid;
SELECT "id", "studentId", "sectionId", "recordedInstructor" FROM "enrollments" ORDER BY rowid;
SELECT "id", "courseId", "facultyId", "name", "semester", "day", "start", "end", "room" FROM "sections" ORDER BY rowid;
SELECT key,value FROM app_metadata;
SELECT value FROM app_metadata WHERE key='revision';
```

Dashboard reads use a consistent backend snapshot with service filtering. Chat uses separate parameterized SQL JOINs and WHERE predicates that restrict student, faculty section, or employee campus before returning any record to the model. There is no public SQL endpoint and Gemini cannot write SQL or mutate academic records. Academic writes use bound parameters, `ON CONFLICT(id) DO UPDATE`, and update only changed rows; audit/notification inserts share the same transaction.

Keep `.data/` private and ignored by Git. For backups while the server is stopped, retain the SQLite file and any accompanying `-wal` / `-shm` files together; do not replace an initialized database with the legacy JSON file.

## Gemini and privacy

Gemini is the default engine for academic language understanding, explanation, comparisons, and personalized recommendations. The backend uses the official `@google/genai` SDK. `GEMINI_MODEL` defaults to `gemini-3.5-flash-lite`; only the Flash-Lite models allowed in `server/ai-provider.js` (`gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`) are accepted. The application does not enable billing or automatically switch to paid models. Google availability and account quotas still apply.

Each uncached turn has two bounded calls:

1. **Plan:** Gemini receives the question, up to three pseudonymized prior user turns, the previous topic/person/course selection, and a small authorized capability/course catalog. It chooses topics and filters through a strict JSON schema. It receives no academic records or password table at this stage.
2. **Reason and explain:** the backend validates those selectors and performs deterministic, parameterized SQLite queries. Only the selected, authorized records, source IDs, pagination counts and precomputed metrics reach Gemini. Gemini writes observations, comparisons and proposed interventions in Arabic or English. Citations, dates, ratios, numeric values and record identifiers are checked against that evidence before a successful response is returned.

No model-generated SQL or write tool exists. A model plan cannot choose a role, user ID, arbitrary table, or unauthorized student/course. Faculty assessment queries restrict the actual section owner even for students enrolled with several instructors. Administrative queries exclude grades, attendance and submissions and restrict campus/appointment ownership. Explicit unauthorized university IDs/course codes are rejected before provider access. Selected person aliases must be explicitly referenced or belong to the previous selected group.

Student names and university IDs are replaced with authorized P001-style aliases locally; instructor names and the current user's account/email also use local placeholders. Actual names and contacts are restored only after generation. Prior assistant factual prose is not resent as evidence. UI history still survives frontend refresh for the authenticated session; it expires on logout/backend restart. A database revision check prevents an answer generated while records changed from being presented as current.

The existing deterministic GPA module calculates every scenario from SQLite-derived credits/quality points. Gemini may interpret the supplied estimate but never performs GPA arithmetic or infers final grades from midterms. Recommendations have a separate label and are proposals for review, not university decisions. Missing finals, future exam dates, weights and deadline times remain explicitly unavailable. Advisory risk indicators are not official university policy.

A response cache is private to each authenticated session, bounded to six entries, expires after two minutes, includes the database revision and subject selection, and reuses exact repeated questions. At most eight provider attempts per minute and one concurrent provider request are allowed. An uncached normal turn usually needs two attempts. HTTP 429 honors provider retry-delay metadata without automatic retry; transient network/503 errors are retried up to three times with a short backoff. Cooldowns preserve the actual failure category. Context is limited to four topics, twelve rows per topic, bounded history and 22 KB of authorized evidence; truncated pages carry explicit counts.

Failure handling depends on the case. With OpenRouter, and for whole-cohort analysis or student own-course advice on any provider, a failure returns an explicit notice with no record dump and no recommendations. For other Gemini outages or failed evidence validation, the retained local fallback (`server/retrieval.js` / `server/answers.js`) re-reads authorized records and explicitly says that an AI response could not be produced. `generation.status` is success/cached only for validated model output; a fallback never counts as provider success. This is a conservative evidence guard, not a claim that free-form model reasoning is mathematically provable.

The root `.env` key is read on the backend only, never through a VITE_ variable, browser bundle, response or log. Current local HTTP sessions require no cloud services. This fictional graduation project is not officially integrated with university services.

See [Google's structured-output documentation](https://ai.google.dev/gemini-api/docs/structured-output) for the JSON schema mechanism used by both calls.

Representative **actual chat SQL** for a student's selected course (all values are bound parameters):

```sql
SELECT g.id,p.id AS subjectId,s.courseId,s.id AS sectionId,g.kind,
       g.score,g.outOf,ROUND(g.score*100.0/g.outOf,1) AS percentage
FROM grades g
JOIN enrollments e ON e.id=g.enrollmentId
JOIN student_profiles p ON p.id=e.studentId
JOIN sections s ON s.id=e.sectionId
WHERE p.id=? AND s.courseId IN (?)
ORDER BY g.id LIMIT ? OFFSET ?;
```

For faculty assessments the role predicate is `s.facultyId=?`; administrative student queries constrain `p.learningCenter=(SELECT center FROM employees WHERE id=?)` and cannot select assessment topics. Login/session identity lookups and GPA inputs also use narrow SQL queries; successful chat never loads a full academic snapshot. Dashboard projections and transaction validation retain the existing snapshot path.

## Code organization notes

- `server/assistant.js` owns the complete chat workflow (plan validation, authorized context, response validation, caching, failure handling). The intervention-type-only `generatePlan()` path no longer exists.
- Legacy helpers are retained deliberately: `server/retrieval.js`, `server/analysis.js`, `server/answers.js`, `server/language.js` and `src/studentAssistant.js` serve the outage fallback and their regression tests; `src/academic/staffAssistant.js`, `src/StudentData.js` and the optional `storage` mode of `src/academic/service.js` are test/compatibility code. None of them decides a successful AI response. Seed data (`src/academic/seed.js`, `saraBaseline.js`) and the optional legacy `.data/academic.json` import are initialization references.
- Authentication, SQL persistence, academic authorization, provider transport, orchestration, UI and GPA calculation (`src/gpa.js`, used by both browser and backend) are separate modules.
- `npm run check:chat` writes its report to `.data/live-ai-check.json`, creates temporary login sessions, consumes provider quota and never edits academic records.
- The public demonstration uses a UniGuardian AI wordmark, a CSS login background, and a project favicon.

## Verification

```sh
npm run build
npm run lint
npm test
npm run test:browser
npm run check:secrets
npm run check:chat
npm run db:inspect
```

- Automated tests include the original academic/GPA regressions plus HTTP authentication, spoofed roles/IDs/history, CSRF, cross-section and campus isolation, live record updates, server-owned conversation context, deterministic GPA routing, limits and safe Gemini error handling.
- Browser checks start their own isolated SQLite-backed Express fixture and Vite server on 43172, verify all role routes, five staff profiles, all three chat interfaces, academic workflows, GPA, mobile layout and conversation restoration. They do not load your key or consume Gemini quota. Set `CHROME_PATH` if Chrome/Edge is installed outside the usual Windows paths.
- `check:secrets` checks the built frontend for the actual credential without printing it or making an API call.
- `check:chat` checks the live frontend proxy and existing student/administrative accounts, then conducts a real two-turn Arabic faculty comparison and personalized follow-up. Both turns must report successful Gemini generation and cite the expected SQLite evidence. It logs out only its own sessions and never mutates academic records. Two provider calls are normally required per turn (four for the two-turn check); wait for the free-tier cooldown before rerunning.
- `check:gemini` remains an optional standalone provider diagnostic. It prints no key or raw exception.
- Authenticated `/api/assistant/status` exposes only safe model/configuration, last error category/status, cooldown and request-count diagnostics.

## Arabic faculty response quality

The existing planner -> authorized SQLite retrieval -> Gemini generation flow is unchanged. Student gender is not recorded in the current schema, so person references use names with neutral nominal phrasing. Verified gender metadata, when available, controls agreement; names are never used to infer gender.

Follow-up plans retain the entire selected person/course group unless the question explicitly changes it. A display limit does not delete other people from conversation state. Context includes required person coverage, missing people and truncated record topics. Incomplete retrieval is disclosed once, and an incomplete generated ranking/action plan is not reported as a complete AI answer.

Risk retrieval adds read-only indicator breakdowns and shared priority ranks to the existing SQL score. The scoring formula is unchanged: faculty/student indicators contribute the existing points per authorized section plus recorded probation once; administrative indicators retain their existing GPA/status/pending-request rules. Scores are weighted sums without a fixed maximum. Equal scores share priority; identifier order affects display only. Gemini explains this method once and links each recommendation to actual evidence.

Individualized plans use a structured entry per person with model-written action, reason and observable follow-up, constrained to that person's evidence IDs. The backend attaches the correct name rather than trusting repeated names inside generated prose. This prevents the observed cross-student attribution failure while preserving AI reasoning.

Regression cases are in `tests/arabic-quality.test.js`. Run `node server/check-arabic.js` with frontend/backend running for a real six-person, three-turn analysis/ranking/action-plan check. It waits for the configured free-tier budget and records any failed provider attempts separately; fallbacks never count as successful AI generation. The report is saved in ignored `.data/arabic-quality-live.json`, with no academic writes or key output.

## Example questions

Student — s2300147:

1. ما درجتي في الاختبار النصفي لمقرر STAT101؟
2. ما الواجبات القادمة ومواعيد تسليمها؟
3. What if I get A in all courses?

Faculty — f1001:

1. ما الشعب المسندة إليّ ومواعيدها؟
2. ما التسليمات التي تنتظر التقييم؟
3. ما حضور الطالبة S2300147 في STAT101؟

Student Affairs — emp2001:

1. ما الطلبات المعلقة في مركزي؟
2. ما الحالة الأكاديمية للطالب S2300147؟
3. What student appointments are assigned to me?

## AI and backend file inventory

- Backend: `server/index.js` (startup), `app.js` (routes, sessions, CSRF, limits), `assistant.js` (chat orchestration and validation), `gemini.js` (prompts, schemas, SDK calls), `openrouter.js` and `ai-provider.js` (alternative transport and provider selection), `academic-queries.js` (role-scoped chat SQL), `database.js` / `sqlite-schema.js` / `migrations/` (persistence), `errors.js`, `language.js`.
- Legacy fallback: `server/retrieval.js`, `analysis.js`, `answers.js`.
- Diagnostics: `server/check-gemini.js` (also `check:secrets`), `check-chat.js`, `check-arabic.js`, `database-cli.js`.
- Frontend support: `src/apiClient.js`, `src/useAcademicChat.js`, `src/gpa.js`, `src/academic/date.js`, `display.js` and `labels.js` (public labels and date formatting without student records).
- Tests: `tests/*.test.js`; browser checks: `scripts/browser-smoke.mjs`.
- The environment file lives at the project root as `.env` (never committed).


## Presentation questions

Faculty (f1001), in sequence:
1. مين الطلاب المتعثرين؟
2. رتبهم حسب الأولوية.
3. اقترح تدخل مناسب لكل واحد منهم.
4. وش تنصح لكل واحد منهم؟ (reuses the current plan without a provider call)

Student (s2300147):
- كم جبت بالإحصاء؟
- كم غيباتي في CS477؟
- What if I get A in all courses?

Student Affairs (emp2001 or emp2002):
- مين الطلاب اللي يحتاجون متابعة؟
- رتبهم حسب الأولوية.
- وش مسماي الوظيفي؟

Port conflicts: when the backend port is unavailable, startup reports the port and, where possible, the occupying PID; it never kills a listener or picks another port. To use a different free port, set only `API_PORT` in your local environment and restart both services; Vite derives its default proxy from that same setting.
