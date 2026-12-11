# Nova Gallery — ARCHITECTURE.md

> 2026-12-11: Android route module import no longer depends on the first-paint or inset-wait callbacks. The lightweight root commits, starts its existing inset read, and initiates the separate asynchronous local module request in the same bootstrap task. A one-shot loader promise is subscribed at layout commit; resolved provider mounts synchronously, rejected load uses the existing error boundary, late completion is ignored after unmount. Real native geometry and media/ads admission remain unchanged; frame-deadline helper still serves AppShell. Supersedes the earlier mandatory pre-import timing gates. Runtime cause and resolution not yet established.

> 2026-12-11: the AppShell geometry scheduler uses the same cancellable exactly-once frame/deadline primitive as the local route loader, preserving its 850ms fallback and direct second-frame report. Throwing/unavailable frame APIs and late callbacks cannot suppress or duplicate the report. Hidden/unmounted frame cancels its own pending opportunity. Native startup recovery uses actual missing callback only for replacement, arms fallback before recreate/reload and retains bounded native recovery on failed requests. No new reload attempt or readiness shortcut.

> 2026-12-11: the existing native startup watchdog uses a constant JS liveness probe only for the local initial gallery URL with no prior accepted layout/verified paint. Missing response may replace the Activity and bridge once, after revalidating current foreground/window/WebView/URL. Saved instance state preserves the exhausted recovery allowance, so the replacement has a bounded native fallback, not repeated automatic reload/software recovery. Responsive JS retains the existing reload. Explicit Retry may renew the allowance. CI additionally captures a cold first opening (current PID acknowledged layout, focus and real screenshot) before instrumentation, failing independently; startup stage and replacement markers are diagnostic only. No root-cause resolution claim or readiness shortcut.

> 2026-12-11: Android-only Vite output disables speculative modulepreload; actual static and lazy native ES imports, local global stylesheet, polyfills and Chrome69 target remain. Packaged HTML validator rejects modulepreload links and requires local existing startup CSS. First-paint deadline continues into local import even when cancelAnimationFrame throws; late frame callbacks remain guarded. This is a controlled legacy loading simplification, not verified resolution of the startup/renderer stall. No website or native readiness policy changes.

> 2026-12-11: parser-time Android bootstrap recovery is a fixed sibling outside #root. The native client explicitly claims the mount before its initial React render, removes only the parser-owned sibling, and suppresses independent parser writes during React ownership. A thrown initial bootstrap releases ownership back to the independent parser handler. React error boundary, startup monitor and native watchdog continue to own later recovery; no stale parser node is injected into React's tree or treated as gallery success. Normal runtime and data contracts unchanged.

> 2026-12-11: the Android-only lightweight startup commits the existing placeholder and arms its first-frame callback chain in a layout effect. The 450ms fallback is registered before rAF; after two frame opportunities or that deadline, the callback directly starts the existing bounded 300ms inset opportunity and offline router import, without a separate ready-state render and second passive effect. Cancellation covers both stages; diagnostics mark first-paint release and import start. The root boot monitor is also armed at layout commit. This removes a concrete scheduling dependency reported as a stuck starting screen; native layout acknowledgement, media/ads gates, actual paint evidence, watchdog limits and all routes stay unchanged. Root cause of legacy renderer stalls not established.

> 2026-12-11: preview APK Actions summary links are derived only from post-publication release metadata, not the original draft upload receipts (which may use temporary untagged paths and become 404). After both existing upload validations and publication, the workflow reads the exact public release ID and checks source SHA, tag, visibility, both assets and canonical tagged URLs, allowing bounded propagation reads. The APK and checksum links are emitted only after validation; main/master and signed candidate workflows are unchanged. Existing published APKs are not rebuilt or replaced merely to repair old summaries.

> 2026-12-11: system-insets visualViewport scroll handling now suppresses read-only native snapshots when actual layout viewport dimensions and current measured inset readiness are unchanged. Pending or retired snapshots and genuine dimensions still use existing refresh admission; ordinary resize, explicit refresh, lifecycle, native window and inset events remain unchanged. No acknowledgement shortcut, GPU change or claim of resolving the legacy blank-screen stall.

> 2026-12-11: a valid native layout can cancel the original boot watchdog before the first actual PixelCopy sample. If the decor is temporarily too small, root insets unavailable or the inset-clipped sample bounds unusable, the existing paint scheduler now gets one Activity-wide prerequisite recheck within its original foreground and 40-second admission budget. It is independent of the existing transient copy retry and never renews on focus/reload, treats missing bounds as blank, or changes reload, GPU or screenshot acceptance policy. No claimed resolution of the legacy renderer/callback stall.

> 2026-12-11 (owner decision): current milestone is application development, not final publication. Signed release APK/AAB creation, signing credentials, final publication and its certification are deferred until separately requested. Existing signed workflow, provenance and mandatory publication gates remain intact and are not bypassed. SDK37 implementation is complete on 6925c5a (APK409, SDK37-342 compile/runtime and matrix367 API37 PASS); older Android launch failures are tracked only in startup stability, separately from Android17 and future release certification. New development continues on the same branch; ordinary debug builds and functional regression checks remain active. Legacy CSS providers lacking color-mix already receive opaque glass backgrounds; the same fallback now disables invisible backdrop filters, removing redundant compositing surfaces without changing that fallback's visual appearance or modern glass. This is a controlled legacy startup hypothesis, not a verified black-screen fix.

> 2026-12-11: native PixelCopy first-frame sampling retains its conservative crop but additionally excludes the actual measured physical status/navigation/caption/cutout insets scaled into the downsampled bitmap. Missing or unusably small safe bounds do not authorize blank recovery; changed insets retire an asynchronous sample in addition to the existing window generation guard. The prior one-time reload, actual gallery screenshot gates and release contract remain unchanged. No root-cause resolution claim.

> 2026-12-11: matrix364 API27 exact x86 boots and installs both APKs but am instrument consumes the remaining 50-minute job. The existing instrumentation step streams output, has a 20-minute fail-closed command ceiling, captures logs before force-stopping only the disposable test/app processes on failure, and retains independent screenshot smoke. Exit diagnostic ADB commands each have a bounded timeout. AppShell pending-inset retry reuses the initial-layout admission helper, avoiding another immediate read when the native bridge first appears. No skipped test, release-gate relaxation, or root-cause resolution claim.

> 2026-12-11: first-paint observation clock belongs to the existing startup document attempt, renewed only by its already permitted automatic reload before verified paint, not lifecycle/geometry churn. The old native paint generation is retired, reload flags and transient retry allowance remain Activity-wide. Confirmed terminal blank recovery hides the failed WebView from composition; timeout-only recovery keeps the late valid layout dismissal path. No new reload, renderer mode or root-cause resolution claim.

> 2026-12-11: AppShell frame commit uses ensureSystemInsetsForLayout rather than unconditionally requesting another native snapshot. Current measured viewport/window stamp is reused, first initialization does not queue a redundant immediate read, actual resize/pending/stale rejection retains bounded refresh. AOSP rows also validate exact emulator API/ABI; runtime fingerprint and API27 selection retained in diagnostics. API27 fixtures included in existing unittest discovery. No black-screen resolution claim.

> 2026-12-11: API27 full-matrix row selects an available exact API27 x86/x86_64 image from sdkmanager's stable catalog after the fixed Google x86_64 package failed to exist in two runs. Prefer Google APIs, preserve selected image/catalog, verify actual runtime API and ABI, run the same instrumentation/screenshots. Missing supported images fail closed; no API substitution, other rows unchanged. Duplicate native focus notifications and duplicate JS blur notifications no longer retire current layout evidence; actual lifecycle transitions remain authoritative. No black-screen resolution claim.

> 2026-12-11: release payload CLI additionally compares actual base DEX files in APK and AAB by contiguous multidex names, declared header length, internal SHA-1/Adler32 integrity and streamed SHA-256 byte parity. Native DEX count and manifest SHA-256 enter the existing independent payload/provenance receipt; both checkpoint and signed release already invoke the CLI. Real AGP parity pending. Matrix361 reproduced renderer stalls on API30/31 as well as 29/33; the existing emulator-only renderer health observer covers those four APIs, without any renderer/recovery behavior change. No black-screen resolution claim.

> 2026-12-11: explicit code push marker [nova-release-checkpoint] selects the same full API24–37 + AOSP matrix as manual dispatch with a unique run concurrency group; ordinary pushes remain abbreviated and cannot evict the full checkpoint. Signed release admission requires an explicit exact-source full checkpoint (manual or marked push), every required successful job in its exact attempt, plus existing SDK37/signature/payload gates. A queued native layout receipt delivered after focus regain reports STALE instead of INACTIVE, allowing the existing JS inset refresh path; truly inactive windows still reject. No claimed black-screen resolution.

> 2026-12-11: confirmed blank PixelCopy after existing recovery budget latches native Retry for the Activity; late layout acceptance cannot hide this surface or certify new readiness. Manual recreate in progress also rejects late receipts. Timeout-only recovery retains its existing valid-layout dismissal. Native recovery blocks touch pass-through and hides the underlying WebView from accessibility until an allowed dismissal. Deferred optional startup work requires a visible document and unchanged acknowledged window stamp; changed stamps requeue and cancellation is preserved. No new renderer experiment or black-screen resolution claim.

> 2026-12-11: release-shaped SDK37 and signed RC now inspect the actual AAB base manifest using the bundletool already resolved by the pinned AGP classpath. Both APK/AAB independently meet the packaged release contract and must agree on declared permissions; no new external download. First-paint PixelCopy scheduling preserves the earliest pending check across same-window geometry churn, and actual lifecycle cancellation clears its scheduled marker. Existing bounded recovery and real-pixel gates remain; no black-screen resolution claim.

> 2026-12-11: native layout rejection distinguishes stale measured window, inactive Activity and invalid geometry. Only a stale rejection for the still-current ready stamp retires JS insets and requests a bounded fresh snapshot; delayed older rejections do not affect newer windows. Pending native snapshots carry generation/revision; a new unmeasured generation revokes earlier readiness, retaining cached CSS. Signed RC provenance must match independently generated signer, full-matrix, SDK37, archive and continuity receipts exactly before publication. Existing screenshot, signing and exact-source gates remain; no claimed black-screen resolution.

> 2026-12-10: actual Android layout window identity now travels through measured SystemInsets read/push, JS CSS readiness and AppShell layout evidence back to MainActivity. Process-wide increasing window generation is independent of inset revision and JS window retirement. Equal-size native window changes revoke old layout evidence and require a fresh read; old measured windows cannot certify current native geometry. One unanswered negative layout report may occupy at most one physical callback slot, preserving capacity for the first valid report without raising the total limit of two. No claimed black-screen resolution; existing renderer, signature and full matrix gates remain.

> 2026-12-10: matrix355 API24 displayed pixels but failed layout admission. Remove the persistent JS blur gate as a regression candidate: visibility allows bounded fresh inset reads despite missing JS focus; blur and actual regained focus retire old evidence, while native Activity focus remains mandatory for layout acceptance. Explicit blur also retires layout transport when insets were already pending. Signed archive admission requires executable ordered startup scripts, nonempty inline recovery and an actual div mount root; rejects async/nomodule, deferred polyfills and duplicate resource attributes. Existing screenshot/signature gates remain; no claimed black-screen resolution.

> 2026-12-10: explicit WebView blur retires inset generation immediately, suppresses native reads/pushes/layout reporting until focus or visibility restoration, and retains measured CSS until fresh native evidence. Signed candidate provenance binds version/attempt to the exact tag, workflow run ID, release variant, SDK contract and a unique valid signer fingerprint before draft publication. Existing signing, byte and full-matrix gates remain. No new compositor experiment or claim of black-screen resolution.

> 2026-12-10: actual acknowledged layout loss renews the bounded JS measurement budget once, including changed valid geometry; repeated pending observations cannot renew it. Native layout acceptance requires current generation, resumed Activity and foreground focus. Focus transitions clear native geometry and cancel pending paint verification; only a fresh accepted layout can re-arm the existing bounded probe. No new GPU/reload experiment and no black-screen resolution claim.

> 2026-12-09: layout receipt retries no longer reacquire already measured insets; a real ready-to-pending transition renews bounded measurement budgets once. JS/native geometry validation rejects impossible outer and inner navigation bounds and inverted tab extents consistently. No new compositor or reload experiment.

> 2026-12-08: native boot monitor filters child mutations by the seven startup surface markers, keeping its independent root acknowledgement observer. Insets window retirement shares one cancellation/reset path for actual resize, orientation, hide, regained focus and persisted page restoration. Cached measured padding remains, but old native reads cannot certify the restored document.

> 2026-12-08: layout rate-limit state is separate from an actual asynchronous native receipt; synchronous submission cannot certify readiness. Route replacement renews bounded measurements and first acknowledgement recheck. Insets reads from before a blur/focus transition are retired even when viewport dimensions remain unchanged; cached CSS padding is preserved pending the fresh measurement.

> 2026-12-08: existing bounded startup reloads retire prior native layout and paint generations before reloading, including accepted layout metrics. PixelCopy admission and receipt require resumed foreground focus. Native inset event deduplication is scoped to actual Activity window generation as well as the measured signature; identical insets on a new window remain deliverable.

> 2026-12-08: parser recovery recognizes existing React boot recovery surfaces and the required local polyfill resource failure. The legacy static guard matches the narrow script-resource exception policy. Signed archive admission requires the exact single-root, inline recovery, local polyfill, module order, not merely asset equality.

> 2026-12-08: parser recovery handles failed module resources immediately, defers pre-root errors until DOMContentLoaded, and removes only its own loading placeholder. Signed APK/AAB payload admission requires the actual official Capacitor plugin class registry (App, Filesystem, Preferences, StatusBar); custom native registration is unchanged.

> 2026-12-07: release payload validation checks the actual offline entry document against the packaged nonempty module/script/style/preload assets; equality of APK/AAB alone is insufficient. Native startup tracks both loading and recovery deadlines across route transitions, without obscuring a mounted route.

> 2026-12-07: route removal retires current frame evidence even when another route is inserted in the same mutation batch. Signed release drafts require a matching server-side asset digest for every file before publication; missing digest fails closed. Debug upload compatibility is unchanged.

> 2026-12-07: AppShell observes route-marker changes on the persistent content container, not a replaceable child; ordinary image mutations are filtered. Real viewport dimension changes cancel the old pending inset retry and renew its bounded budget, while same-size events do not.

> 2026-12-07: expired read and listener registration capacity can wake a fresh visible-window operation when the physical limit was saturated. Stale payloads and handles are never promoted; normal settlements do not trigger a feedback loop. Insets refresh still requires current-generation evidence.

> 2026-12-07: retired layout transport replies may wake a new measurement only when no current logical flight exists; they never certify readiness. AppShell cancels pending frame and retry work on hide and renews bounded measurement budgets on resume; fallback cancels superseded rAF callbacks.

> 2026-12-07: a negative in-flight layout receipt is logically retired when the first valid frame appears; the two physical-message limit remains. Explicit viewport refresh cancels its redundant queued resize read and immediately refreshes the current generation; hiding the document cancels queued resize work. No readiness or paint requirement is weakened.

> 2026-12-07: explicit viewport refresh uses the same window-generation retirement path as resize before requesting native insets. The startup recovery overlay follows route availability after its deadline, retaining nonblocking recovery for mounted routes. Native geometry acknowledgement and actual paint requirements remain unchanged.

> **Компактный график готовности (уточнение владельца 2026-12-07):** каждое направление показывать одной плотной строкой, без карточек отдельных направлений, пустых строк и больших вертикальных отступов. Порядок: номер и название, короткая горизонтальная полоса заполнения, точный текущий процент, сразу после него прирост за цикл в процентах/процентных пунктах (зелёным при положительном приросте). Все 11 направлений сохранить, завершённые сверху, общий индекс и число завершённых внизу. Это уточнение формата имеет приоритет над прежним требованием размещать название над полосой. В Markdown-журнале также использовать компактные строки графика без пустых строк между направлениями.

> **Обязательное правило отчётности владельца (2026-12-07):** в самом конце каждого ответа по проекту, включая рабочие отчёты, анализ, проверки и ответы без изменений, обязательно указывать название приложения **Nova Gallery** и кликабельную Markdown-ссылку на его репозиторий GitHub: [Nova Gallery — GitHub](https://github.com/BauRP/pixel-perfect-pixels). Эта строка должна быть последней строкой ответа. Правило действует постоянно, независимо от результата работы и статуса CI.

> **Формат отчётности Nova Gallery (обязательное правило владельца от 2026-12-02).** Один вертикальный график всех 11 направлений с последовательными видимыми номерами 1–11 после сортировки, названием над горизонтальной полосой 0–100%, точным процентом и приростом справа. Полностью завершённые и подтверждённые строки зелёные и всегда сверху; остальные серо-синие по убыванию готовности, равные — по прежнему внутреннему порядку. Готовые строки не удалять, после сортировки перенумеровывать весь видимый список подряд 1–N без пропусков и повторов, неподтверждённые по программным критериям 100% не окрашивать зелёным. Прирост зелёным с «+», без прироста — 0. Внизу количество завершённых и общий индекс. Актуальные значения и график: [PROGRESS.md](./PROGRESS.md#актуальный-визуальный-график-всех-11-направлений); постоянное правило: [AGENTS2.md, §5.1](./AGENTS2.md). Не дублировать числовые снимки здесь. Это формат документации и ответа, не изменение кода, архитектуры приложения или приоритетов разработки.

> **Граница программной готовности (уточнение владельца 2026-12-02):** зелёный статус относится к реализованным функциям и успешно пройденным доступным адресным тестам направления. Недоступный локальный эмулятор/телефон и общие сбои запуска, препятствующие проверке функции, не являются незавершённым кодом этой функции. Общая Android-совместимость и релизная пригодность учитываются отдельно; обязательные автоматические workflow и требования безопасности не отменяются, непроверенный native E2E не считается PASS. При новом доказанном дефекте направление открывается снова. См. AGENTS2.md §5.2.

Complete engineering DNA of the application, extracted from the current source tree.
Application ID: `app.lovable.privacygallery` · Display name: **Nova Gallery** · versionCode `1` / versionName `1.0.0`.

Nova Gallery is a **local-first, offline, privacy gallery** for Android. There is **no backend, no database, no API server and no cloud account**. Media never leaves the device. It ships as a TanStack Start (React 19) web bundle wrapped in a Capacitor 8 Android shell, plus a **custom native Java plugin (`SecureVault`)** and a **custom `MainActivity`**. Revenue comes from **Google AdMob** (native Android shell only; the web build never loads an ad SDK): a native ad as the first gallery tile. There is no banner. There are **no full-screen ads** (no App Open ad on launch or resume) and **no cooldown timers**. See §5.6 and §6.

---

## Немедленный учёт программного прогресса (уточнение владельца 2026-12-03)

**Обязательное правило владельца от 2026-12-03 — немедленный учёт выполненной работы.** По окончании каждого рабочего цикла сразу оценивать и показывать фактический объём выполненной программной работы по всем 11 направлениям в процентах или долях процентного пункта: текущая готовность, прирост за цикл со знаком «+» (зелёным), 0 только при отсутствии реального продвижения. Учитывать реализованные и сохранённые изменения кода по затронутым критериям приёмки, даже если GitHub Actions, сборка или автоматические проверки ещё выполняются либо стоят в очереди. Не ждать PASS для отображения прироста и не обнулять его из-за pending CI. Такой прирост является обоснованной инженерной оценкой программной реализации, не доказательством прохождения тестов; статус проверки указывать отдельно (pending/running/PASS/FAIL). Не начислять за планы, ожидание, повторные проверки или правки документации сами по себе; не вводить обязательный размер прироста. Рассчитывать один раз в конце пакета относительно предыдущего снимка по прежней шкале, сохранять в PROGRESS.md связь с задачами и кодовым SHA, не начислять повторно при последующем PASS. При выявленном дефекте корректировать только затронутую оценку с объяснением. Общий индекс — среднее тех же 11 направлений, без изменения знаменателя. Условия зелёного статуса 100%, обязательные проверки безопасности и ворота выпуска не меняются: непроверенный результат не выдавать за PASS и не объявлять релиз готовым. Данное правило имеет приоритет над любыми прежними требованиями ждать подтверждения CI для начисления промежуточного прогресса.

Технический процесс: после сохранения кодового пакета сопоставить diff с критериями приёмки затронутых направлений; начислить обоснованные доли выполненной реализации и один раз обновить график и общий индекс в PROGRESS.md; отдельно отметить точный SHA и фактический CI. Результаты CI уточняют проверенность, а не повторно начисляют реализацию. Если CI обнаружит дефект, пересмотреть только затронутый вклад, не скрывая результат. Историю предыдущих снимков сохранить. Правило AGENTS2.md §8.4.2 является постоянным источником; фактические числа хранить только в PROGRESS.md. Сама эта документационная правка не требует новой APK-сборки.

## Оптимизация процесса сборки и выпуска (утверждено 2026-12-03)

> **Статус:** согласованный технический контракт для будущих изменений процесса разработки. Не является заявлением о выполненной оптимизации CI. Текущие workflow и код приложения сохраняются до проверенной миграции. Постоянные правила в AGENTS2.md §8.4, актуальные SHA/результаты и очередь в начале PROGRESS.md. Не дублировать график или историю сборок здесь.

### Интеграционные пакеты и критический путь выпуска (уточнение владельца 2026-12-03)

Этап 1 сохраняет 80/20; гибкая доля на серию циклов: Android17 30%, запуск 25%, удаление/восстановление 15%, реклама/UMP 10%, исправления 10%, необходимые проверки 10%. CI-оптимизация служит этим задачам, а не заменяет разработку. P0 и безопасность имеют приоритет; перераспределять ресурс закрытого или блокированного направления. Планировать 2–3 независимых законченных сценарных блока и отдельный контролируемый P0 при необходимости, без искусственной квоты; объединять безопасные изменения в один интеграционный SHA и одну итоговую сборку для каждого нужного варианта. Если объединение смешивает причины ошибки, фиксировать диагностический SHA отдельно. Не останавливаться после первого мелкого исправления; быстрые адресные тесты предшествуют общей проверке. История и актуальные статусы остаются в PROGRESS.md, читать только короткую сводку и нужные зависимости; не копировать журнал целиком в контекст.

| Открытый пакет | Техническое завершение и приёмка |
|---|---|
| Android17 | Production SDK37/AGP9.2/Gradle9.4.1 migration implemented in working branch after №278 release-shaped/runtime PASS; current CI still required. Preserve min24, offline assets, release/debug separation. Finish permissions/media/system constraints/navigation and signed APK/AAB on verified SHA. Three original criteria, no new scope; production integration is not full runtime certification. |
| Запуск | Адресный сравнительный эксперимент API29/30/33 на идентичном APK и фиксированных сценариях, контроль здоровых API и AOSP/Google, отдельные route/bridge/layout/renderer markers и настоящий screenshot/foreground verdict. Не повторять неэффективные GPU/reload изменения, не ослаблять проверку. |
| Удаление и восстановление | End-to-end existing MediaStore and legacy contracts: system consent/cancel/partial failure, verified receipt, restore to original album, write failure/recovery, no deletion of the only intact copy. Не менять формат данных, crypto и permissions ради скорости. |
| Реклама/UMP | Cold start, real UMP state, privacy choices, network loss/recovery, foreground, SDK failure, correct native placement and release/test IDs. No commercial fill guarantee; не добавлять форматы или менять дизайн. |

### Initial listener admission and exact signed download URLs (2026-12-06)

Install the native insets listener only after the window retirement functions exist, including synchronous first delivery. Before signed draft publication, bind every asset download URL to the exact repository, tag and filename. Existing checksum, signing and CI gates remain. New regression coverage pending CI.

### Continuous geometry and pre-resize event admission (2026-12-06)

Logical native layout acknowledgement is retired when observed valid geometry changes, including A-B-A transitions; outstanding physical callback slots remain charged. Native inset pushes are rejected when actual viewport dimensions differ from the recorded window even before resize notification; existing coalesced explicit snapshot restores readiness. No timeout, renderer, permission or release-gate changes. Regression cases pending CI.

### Separate native layout ownership and paint invalidation (2026-12-06)

Actual Activity/window lifecycle and PixelCopy sample validity use independent generations. Negative layout evidence retires a paint sample without rejecting a newer queued valid layout in the same native window; lifecycle/configuration/focus still retire both. Native SystemInsets queued reads and bar appearance require both the original foreground epoch and Activity window generation. JS rejects an inset response if actual viewport dimensions change before its resize notification and reuses existing bounded refresh. Concurrent parent recovery/direct deletion/privacy changes preserved. No renderer, permission, design, crypto, signing or timeout changes, no black-screen resolution claim. New CI pending.

### Protected startup recovery and original deletion evidence (2026-12-06)

Parser-time Android recovery preserves already mounted router recovery and displays no raw private exception text; the native route error boundary does not forward raw exceptions to Lovable, web unchanged. Native startup fallback/reload requires resumed Activity and focus; deferred recovery resumes under existing bounded policy. Direct zero-row deletion absence proof binds original full grant/epoch and foreground before/after provider query, whereas legitimate system consent retains existing fingerprint-based continuation. Packaged privacy disclosure now describes actual scoped media/selected-media permissions and conditional confirmed original deletion, not unrestricted storage access. No added permission, crypto, storage, design, renderer or signing changes. New regressions pending CI; latest completed APK377 and SDK37-310 pass, matrix335 fails.

### Native geometry admission, foreground system operations and portable signed checksums (2026-12-06)

Native validation now independently checks the actual finite navigation dimensions and same existing geometry contract before accepting OK. Native old layout evidence is cleared on lifecycle/window retirement; a malformed OK cannot authorize recovery cancellation. SystemInsets read/appearance requests bind their original foreground lifecycle epoch and hidden push delivery is suppressed. The raw layout Promise reply is separately logged from logical acknowledgement, without changing transport or readiness criteria. Signed draft validation verifies exact downloadable APK/AAB checksum document and source provenance before publication. No key, version scheme, permission, GPU or screenshot changes. APK377 and SDK37-310 PASS; matrix335 remains FAIL; new CI pending.

### Retired renderer experiment and exact signed draft publication (2026-12-06)

Matrix334 showed no improvement from visual-state redraw (requested/redraw 13/1,14/1,13/0; blank 6/6/7). Remove the failed experiment; retain prior lifecycle protections and historical counters. Native layout receipts require a resumed Activity plus current generation. A real valid-to-invalid DOM route/geometry observation retires earlier positive logical acknowledgement even when the same geometry returns; physical callback limits and actual screenshot criteria remain. Signed candidates remain drafts until all four exact-source release files have validated upload receipts; verify unchanged previous signing history and exact-source matrix/checkpoint evidence before publishing. No signing key or version scheme change, no external signing history certification. APK376 and SDK37-309 PASS; matrix334 FAIL; new CI pending.

### Bounded startup frame handoff and complete preview publication (2026-12-06)

Matrix333 reproduces the legacy blank screen despite accepted native geometry. One controlled visual-state callback per affected disposable API29/30/33 emulator Activity requests a next-frame WebView draw only while its original generation is valid. This is not an acknowledgement or paint certificate; existing screenshot/foreground criteria remain. Native paint admission retires on pause/configuration/multi-window changes, with one transient no-data/timeout PixelCopy retry within the old budget. Pending insets immediately notify AppShell to retire the previous logical layout acknowledgement without releasing physical callback slots. Working-branch preview releases are drafts until both actual upload receipts validate and publication is confirmed; main/master and signed release policies unchanged. APK374 upload 403 is not claimed resolved by this change. Parent APK375 622/622 and SDK37-308 PASS; matrix333 FAIL, new CI pending.

### Current-window snapshot ordering and signed update identity continuity (2026-12-06)

Window retirement is independent of native inset receipt sequencing: a later numbered read can replace an earlier push, but a retired window read or an unsequenced receipt after numbered evidence cannot. Real resize/rotation preserves cached CSS while requiring a fresh explicit native read for readiness. Native read-only permission checks and no-dialog responses bind the original grant and lifecycle on the main thread. Initial unknown in-flight permission snapshots retire across backgrounding, while the genuine outstanding dialog retains its transaction. An explicit result returned hidden cannot publish albums; a foreground scan revalidates. Signed release workflow verifies the actual latest prior published APK signing certificate and refuses identity mismatch or unavailable prior evidence, recording its tag in provenance. No certificate replacement, external Play history assertion, SDK, permission, crypto, storage or design change. New tests pending CI. Latest causal startup matrix330 remains failed; no new startup claim.

### Sequenced Android receipts and signed candidate version admission (2026-12-06)

Native measured insets use a process-wide increasing sequence assigned after native deduplication; older/duplicate sequenced JS receipts cannot replace current geometry or supersede a valid read. On foreground renewal only an explicit new snapshot restores inset readiness, not an old queued push. Android permission result validation requires the original requested set exactly once and known grant/denial values. Native paint verification additionally requires current valid layout evidence, not a historical mount; a newly valid layout can re-arm the existing bounded verification. No screenshot criteria, GPU policy, timeout or permissions changed. Signed candidates serialize publication and reject versions no greater than the highest remote signed-candidate tag, preserving the existing version scheme, with preflight and publication checks and version_code in provenance. This is repository history protection, not external Play/signing history certification. Parent APK373 PASS 620/620; matrix330 still failed; new CI pending.

### Retired alternate transport and foreground receipt ownership (2026-12-06)

Matrix329 showed unchanged six blank captures on each affected Google29/30/33 image, with alternate posted/received 13/0, 12/1, 13/0. The alternate WebMessage experiment is removed; historical counters remain for comparing logs. Normal Capacitor acknowledgement, actual DOM geometry and screenshot criteria are unchanged. A queued native layout receipt is rejected after its window generation changes; a startup observer burst cannot renew an exhausted watchdog budget until foreground renewal. On background, inset readiness becomes pending; cached CSS may be reused, but only a fresh visible native snapshot can restore readiness. Hidden snapshots/pushes/retry admission are ignored. Media access requests share one JS permission transaction; native busy calls reject and the persisted prior-decision flag is written only after a completed Android callback. Hidden explicit requests are not launched. No format, design, SDK, security permission, ad or signing changes. Parent APK372 and SDK37-305 pass; new CI pending.

### Latched scan retirement and exact packaged offline origin (2026-12-05)

A native MediaStore cursor interrupted under a retired grant remains invalid for publication even if the original grant bits return before the final receipt. The shared policy requires an uninterrupted cursor, equal permission label and current original access. APK/AAB offline payload verification now additionally enforces the already configured localhost hostname, no external navigation override, no cleartext and no mixed content. This protects the exact local origin used by the controlled alternate acknowledgement; no change to actual configuration, user permissions, format, or signing identity. Native and Python regressions added; CI pending.

### Correlated native layout receipt and retired media scan cancellation (2026-12-05)

After matrix328 reproduced accepted native layout but missing JS acknowledgements on API29/30/33, the existing native OK processing sends an additional read-only WebMessage to the exact offline HTTPS origin on these three API levels. One alternate random 128-bit token per document, matching native-source message before logical lease expiry, no JS source injection or new bridge call. Standard Capacitor reply and fresh DOM recheck stay in place. An expired listener never certifies readiness or releases an unanswered ordinary callback; at most one alternate receipt can settle such a callback per document. The separate posted/received diagnostic markers never certify paint. This is a controlled transport experiment, not a verified black-screen fix. No timing, GPU or screenshot-gate changes. Native public-media scan checks its original grant at bounded row intervals and stops on retirement; JS also stops hidden normalization and reconciliation before publication. Existing final permission receipt and encryption/storage contracts unchanged. Parent APK370 616/616, SDK37-303 PASS, matrix328 FAIL; new CI pending.

### Deferred native rescan owner retirement (2026-12-05)

The native router cancels its deferred 600ms rescan admission on unmount without interrupting a provider read already underway. The permission test suite retires the previous store's deferred timer before resetting modules and sharing native mocks with the next test; an outstanding mock permission callback is settled in a finally block. APK368 failed one regression (613/614 passed; three request calls instead of one); this is a targeted correction pending CI, not a claimed successful rerun. No permission policy or user data format changes.

### Startup sample ownership, late system-bar attachment and launcher manifest (2026-12-05)

The initial native PixelCopy sample is single-flight and bound to a foreground window generation and actual sampled dimensions. Focus, lifecycle, configuration and negative layout evidence retire it; stale samples cannot trigger a reload, and a current startup can use the existing bounded schedule. The 45-second admission window also applies when the copy returns. Android shell appearance registers its existing lifecycle and layout-ready recovery even if the native bridge is late. Optional legacy status bar commands recheck visible frame/theme before each asynchronous command; the mandatory native appearance scheduler stays independent. The existing release manifest contract now verifies exported MAIN/LAUNCHER on the same filter and the expected private FileProvider with its paths metadata. Added JVM/TS and Python fixtures. Matrix324 confirms missing JS layout acknowledgements (Google29/30/33: 1/1/0; six blank captures each); no new causal blank-screen fix claimed. Actual new CI pending. No SDK, permission, crypto, design, timing threshold, ad or signing identity changes.

### Interrupted permission transactions, foreground media admission and exact release jobs (2026-12-05)

Android empty or mismatched permission callback arrays are an interruption, not an authoritative grant or denial. The original native call is rejected, and a failed first prompt restores its earlier asked preference; completed decisions retain normal OS-state evaluation. JS retires a confirmed narrower permission before a new prompt and blocks hidden scan start, hidden result publication and native byte/selection admission even before lifecycle listeners run. Existing foreground scan recovery remains. Startup route retry observes the actual first route/privacy/recovery and disconnects at terminal readiness or its one retry; no new retry, timer duration, paint assumption or startup experiment change. Signed release gate binds each job's run ID, attempt and source SHA to the chosen successful exact-source workflow, in addition to full required job names and conclusions. Four TS cases, one native policy case and expanded Python fixtures; CI pending. No new dependency, SDK, permissions, encryption, storage format, visual design or signing identity changes.

### Foreground window layout generation (2026-12-05)

A native persistent frame retires its ready marker on invalid or unacknowledged current geometry and on document backgrounding. The layout publisher invalidates the old logical acknowledgement/flight on backgrounding without releasing unanswered physical slots. Late callbacks cannot acknowledge the next visible generation. Hidden reports cannot publish readiness; the existing visible lifecycle event resumes the bounded report path. Matching actual native acknowledgement is required before a new ready transition. Web mode and timing constants remain unchanged. Two focused TS regressions added; runtime CI pending. Parent APK366 and SDK37 checkpoint299 passed; no causal blank-screen fix claimed. No permission, SDK, encryption, design or signing changes.

### Current-frame layout acknowledgement and startup admission (2026-12-05)

Matrix321 API29 confirms the earlier pre-route inset ordering improvement: 13/13 raw and accepted JS inset replies compared to 1/13 in matrix320, native layout OK and mount 13 versus 1. Six screenshot failures remain; native acceptance is not JS completion or visible paint. One direct fresh DOM recheck on the first actual OK acknowledgement removes the extra frame scheduling dependency without accepting stale geometry; the existing publisher requires a matching signature, otherwise a new measurement must be acknowledged. Separate JS acknowledgement and readiness markers are diagnostic only. Mounted native shell owns its readiness marker, retires it on unmount/recreation, and late bootstrap diagnostic phases cannot overwrite an acknowledged layout. Queued optional startup checks the current marker again before admission. Added focused regression coverage; new package CI pending. Parent APK365 and SDK37 checkpoint298 passed 101 native tests and the production-shaped APK/AAB offline asset gate. No recovery timing, SDK, permissions, crypto, design or signing change.

### Late Android bridge navigation and media admission (2026-12-05)

Android build identity is independent of temporary Capacitor detection. Hardware Back installs one native lifecycle recovery path even before the platform is ready, registers only on native availability, and retains bounded existing listener retry without conflating browser Escape registration. Standalone Android scan rejects browser directory/input fallback, preserves a retryable unavailable index, refuses stale authorized albums/native byte reads while the bridge is absent, and keeps background grant retirement active. SecureVault's browser no-op responses cannot impersonate a real Android grant before bridge attachment. Real browser behavior is preserved. A focused integration regression exercises the late bridge, failed Back registration recovery, no browser picker or synthetic grant, and fresh native index. Structural edits verified; actual runtime CI pending. Prior pre-route inset experiment is unchanged and not yet credited as a launch fix. No SDK, requested permissions, encryption, design or signing identity change.

### Production offline runtime payload parity (2026-12-05)

The existing release-shaped checkpoint and signed candidate compare the actual packaged public web assets and Capacitor config/plugin manifests from APK assets/ and AAB base/assets/ using bounded streaming SHA-256. A release pair must contain a nonempty local entry point and JS, matching runtime asset sets and bytes, the original app identity, offline HTTPS origin and single native insets owner. Duplicate/unsafe archive entries reject. Unrelated packaging metadata is outside the parity set. The signed provenance includes the asset count and deterministic manifest digest, supplementing, not replacing, signed APK/AAB verification, exact-source matrix and SDK37 acceptance. Four local fixture tests passed and local hashes match the uploaded scripts; actual production-shaped pair CI pending. The parent APK363 passed; its SDK37 and startup matrix were not yet complete, so pre-route startup experiment remains unchanged. No new dependency, extra build, runtime or signing identity change.

### Pre-route native insets and original permission request admission (2026-12-05)

Matrix320 API29 shows the real native inset request and measured reply in 13 launches, but only one raw JS reply and one accepted measurement; this distinguishes missing Promise delivery from rejected stale geometry. The lightweight Android startup shell starts the existing inset reader before heavy route module import. After the existing first-frame opportunity the router waits at most 300ms for actual measured insets; timeout releases loading only, not readiness, ads, or permission gates. No new bridge, retry loop or GPU change. Existing geometry, acknowledgement and physical screenshot acceptance remain. Permission requests retain the original grant fingerprint and lifecycle epoch before queuing to the UI thread; a background/retired owner or superseded launch is rejected, and an existing permission dialog keeps its original call. Plugin instance is volatile. Three TS gate tests and one native policy regression. Parent APK362/SDK37 checkpoint295 passed (100 native tests); new package CI pending. No SDK, permissions, encryption, design or signing identity changes.

### Native edited-write admission and live-only insets (2026-12-04)

Gallery edit bytes carry explicit source-bound admission. Native publication worker captures the original media grant and foreground epoch at bridge entry, rejects expired admission before starting public output, and retains existing durable publication and rollback semantics after write admission. Safe restore is independent and unchanged. SystemInsets emits only live snapshots to registered listeners, not a retained history of obsolete geometry; the existing fresh read on registration reconciles the current OS state. Separate first JS response and accepted measured markers distinguish delivery from generation rejection. API29 matrix319 measured 13 native inset replies but only one accepted JS measurement; old-WebView failure remains unproven. API34 passed 100 instrumentation tests but failed foreground screenshots; shell retries a genuinely fresh process once and verifies focus on both sides of a fresh streamed screenshot without relaxing acceptance. New package CI pending. Parent APK361 and SDK37 checkpoint294 passed (100 native tests). No SDK, requested permissions, design, encryption or signing changes.

### Window generation, native layout acknowledgement and edited export admission (2026-12-04)

Actual window size changes retire old insets reads, including multi-window transitions without an orientation event. Same-size events preserve the current read generation. Layout evidence is acknowledged by the plugin only after the Activity processes it on the UI thread; invalid claimed OK and unavailable Activity reject, negative evidence is not readiness. Bounded first-stage bridge markers separate JS read dispatch, native receipt, measured/pending reply and trusted JS reply for the still-unresolved old-WebView startup issue. Existing screenshot/foreground and recovery acceptance remain unchanged. Gallery edited-image export retains the original row/generation across canvas rendering and checks admission immediately before native write; already submitted writes retain existing publication receipts and rollback policy. Parent APK360/SDK37 checkpoint293 passed with 100 native tests and packaged release manifest verification; new package CI pending. No new permissions, SDK, signing identity, encryption or design changes.

### Gallery wallpaper ownership and packaged release media contract (2026-12-04)

Wallpaper action captures a gallery row and access generation before any path/edited-byte operation. The JS fallback refuses expired access before rendering and after base64 encoding. Native public-gallery wallpaper requests retain the original grant and lifecycle epoch through worker decode and the final WallpaperManager call; no new permissions, decoding policy or target choices. The signed APK manifest verifier checks original scoped media declarations and legacy SDK caps, resizable application/Activity and private FileProvider URI-grant settings in the packaged manifest; signing identity and exact-source matrix/SDK37 acceptance unchanged. Two focused TS regressions and expanded Python fixture checks. Parent APK359 and SDK37 checkpoint292 passed 100 native tests. Matrix317 initial layout report finished 13/13 on API29 yet retained six blanks and twelve DOM timeouts: no proven startup improvement, no repeated timer experiment. New package CI pending.

### Native media read admission and initial layout commit measurement (2026-12-04)

MediaStore index and native image/video thumbnail workers retain the grant fingerprint and lifecycle epoch captured at bridge admission; admission, worker entry and publication require a live plugin and unchanged authorized foreground access. Stale work cannot borrow a newer grant, and a stale scan returns a changed-grant receipt rather than a successful empty library. Thumbnail semaphore, cancellation and byte limits are unchanged. Matrix316 showed aggregate React/provider/root commits and route content before a disproportionate absence of native layout readiness on API29, with twelve DOM callback timeouts. The native-only AppShell takes one actual geometry measurement in its layout commit before relying on deferred frames/timers. Existing watchdog, acknowledgement, geometry and compositor requirements are unchanged; report start/finish/failure markers distinguish the hypothesis from a true PASS. No GPU or reload changes. Parent APK358/SDK37 checkpoint291 passed (99 native tests); UMP closed. New package CI pending; no SDK, new permissions, encryption, data format, ad IDs, signing or design changes.

### Public share grant ownership and reconnect consent recovery (2026-12-04)

Single and album public media sharing now retains the original grant fingerprint and media lifecycle epoch through provider verification and final Activity chooser admission. Changed access, backgrounding or a competing permission dialog retires the request before launch; staged copies are cleaned on failure. Explicitly decrypted Safe base64 sharing keeps its existing ownership policy. UMP pending consent reconciles once on a real native network restoration edge; duplicates and final refusal do not trigger a read or ad backoff. The startup summary now counts existing initial-flush, provider-commit and root-route-commit markers independently and counts DOM callback timeouts, without changing startup runtime or acceptance. Three focused regression cases; current CI pending. Parent APK357 and SDK37 checkpoint290 passed with 98 native tests, blank=0/wrong_foreground=0. Older WebView P0 remains; no SDK, permission request, encryption, data format, ad ID, signing or UI changes.

### Changed grant row retirement and incomplete privacy-form recovery (2026-12-04)

A confirmed changed native grant invalidates all previous indexed row objects and cached/pending byte reads even if the resulting coarse permission is full. The permission check likewise retires the old selected set on a partial-to-full transition before the provider query. A fresh successful index is required before authorization; actual grant changes can temporarily clear gallery metadata, not delete any media. Invalid grant receipts also keep the refresh gate closed. A legacy/incomplete UMP form closing receipt now reconciles current consent when a newer pending opening event superseded it; newer final consent still wins. Three focused TS regression cases, new CI pending. Parent APK356/SDK37 checkpoint289 succeeded with 98 native tests, blank=0/wrong_foreground=0; old-WebView P0 remains. No permissions, SDK, data format, encryption, ad IDs, signing or UI changes.

### Explicit media reselect and pending privacy-form reconciliation (2026-12-03)

Explicit Android media permission reselection now retires the byte-read admission gate until a fresh successful MediaStore index or confirmed denial; unchanged full permission label alone cannot reopen the gate after a provider failure. Previously visible album metadata remains under existing policy, but cached bytes and authorized actions remain unavailable. UMP settings form completion/rejection can trigger a bounded current consent read when a newer pending form event superseded the callback but no terminal event arrived. A newer final decision is never overwritten; no second form or ad failure backoff. Three focused TypeScript regression cases; current CI pending. Parent APK355 and SDK37 checkpoint288 passed (98 native tests, no blank/wrong foreground); deletion restored to green, recurring older-WebView P0 unresolved. No changes to permissions, encryption, data format, SDK, ad IDs, signing or UI.

### Android10 absence receipt and consent-aware ad failure routing (2026-12-03)

Android10 approved-row delete now verifies provider-zero absence under the original grant fingerprint, as Android11+ already does for returned confirmation. Changed grant cannot certify an absent original row; confirmed positive delete counts and earlier receipts retain their existing behavior. Native AdLoader failures (including no-fill), SDK initialization failures and deferred ad admission consult the current serialized consent snapshot before emitting a retryable failure. Unknown/blocked consent retires the pending request generation and creative, clears queued SDK work and publishes consentUpdated rather than adFailed. No permission, cryptographic, storage, SDK, advertising ID, design or signing changes. Two focused native regression methods; new CI pending. Parent APK354 and SDK37 checkpoint287 passed, matrix312 failed on old WebView configurations; P0 cause remains unresolved.

### Post-confirmation grant identity and serialized privacy snapshots (2026-12-03)

Android11+ deletion verification now binds the absence query to the original selection grant fingerprint, not a different full read grant obtained while the system confirmation was open. Stable per-query access and no competing permission dialog remain mandatory. Direct deletion retains the existing full-access absence check. Changed access yields unconfirmed rather than false success, even when the OS may have removed a file. Native UMP authoritative consent status retires stale cached or loading creatives when blocked; settings privacy requirement reads share the main-thread ordering with form callbacks, and queued placement verifies the Activity is still current. No permissions, cryptographic formats, SDK, signing or design changes. APK353 and SDK37 checkpoint286 passed on preceding SHA (95 instrumentation tests, actual video and Safe roundtrip); viewer restored to green. New CI pending; old-WebView P0 remains.

### Video visibility edges, final album receipt and native consent revocation (2026-12-03)

SDK37 checkpoint285 compiled successfully but failed actual video playback advancement; real layout screenshots passed. ViewerVideo now preserves the pre-background resume intent across duplicate hidden events, resumes only on a real visible edge, excludes ended videos, catches synchronous and asynchronous playback rejection. Real Android video test observes actual time advancement while unpaused/non-seeking and decoded frame data available, beginning from zero; the observation survives the short fixture ending between test polls and compositor screenshot remains mandatory. This corrects a sampling weakness without establishing the underlying decoder cause. MediaStore restore rechecks exact row, published state and album after full byte readback before returning the receipt. Native ad load/placement admission immediately retires stale cached/loading creative on authoritative consent denial. No new permissions, SDK, crypto, ad IDs or UI changes. Viewer direction reopened pending real playback PASS; P0 startup still unresolved.

### Approved Android10 row admission and terminal UMP exception recovery (2026-12-03)

Android10 deletion now revalidates the original grant fingerprint and absence of a competing media permission dialog when the system returns approval, and again immediately before the approved worker delete. A stale grant stops execution and subsequent prompts, preserving confirmed earlier results. Native UMP synchronous startup/recovery exceptions retire the failed generation and debug fallback, clear deferred ownership, finish the attempted startup and avoid permanently blocking settings. Only a first request that was not submitted may restart; ambiguous submitted requests and the bounded recovery may not replay. Fresh startup resets completion. Focused native/JVM regression coverage; new CI pending. No SDK, permission, cryptographic, signing or UI change. APK351 and SDK37 checkpoint284 passed on preceding SHA; P0 matrix failures remain.

### Legacy final-destination readback and Android10 continuation admission (2026-12-03)

The legacy public writer retains SHA-256 across staged and final-path readbacks. After rename publication, a failed final verification rejects the receipt but retains the potentially published file, preserving the encrypted original; prepublication failure cleans the reservation and staging file. Zero-byte read stalls now terminate with IOException instead of looping indefinitely. Android10 sequential deletion stores the original grant fingerprint and verifies it before admitting another system prompt; expected pause/resume of the confirmation does not itself invalidate the sequence, but missing/changed grant or competing permission dialog stops it while preserving confirmed earlier receipts. Native UMP consent snapshot reads are serialized on the main thread with form ownership updates. Focused instrumentation and JVM regressions; no new permissions, SDK, encryption, signing or design change. Extra final readback costs bounded streaming I/O. APK350 and SDK37 checkpoint283 passed on preceding SHA, fresh CI pending.

### Full-grant revalidation and native consent reconciliation (2026-12-03)

Extend background retirement beyond selected media to previously full access, which Android Settings may narrow. Retire permission generation and cached native File bytes; full album metadata can remain displayed but cannot authorize materialization, share or destructive operations until a current successful index (or confirmed denial). Failure retains the closed gate; partial selection still invalidates its old rows/thumbnails. NativeRouterProvider schedules a revalidation scan on foreground from any native route when required, without changing normal route-owned initial scanning. Existing data is not deleted. Native UMP reconciliation tears down an old cached creative or loading request on blocked authoritative status; load admission distinguishes unresolved/open startup or settings consent from completed refusal using the common form gate. Focused TS/native regressions. No requested permission, encrypted format, signing or UI change. New CI pending; P0 remains.

### Restricted-media background lifecycle and single Gradle invocation (2026-12-03)

The Android-only NativeRouterProvider retires restricted selected-media snapshots on hidden visibility across native routes. When the current grant is partial and no explicit reselect is active, the JS permission generation advances, indexed rows/thumbnail references and cached File objects are invalidated, and stale pending index/read receipts cannot republish. Visible gallery routes retain existing rescan admission; a brief empty restricted view until fresh authorized results is intentional, no file deletion and no new permission. Native UMP still deduplicates network notifications but checks bounded explicit-failure recovery even on identical online capabilities events. Build workflow now runs both mandatory debug/release unit-test tasks and selected APK assembly in one Gradle invocation; no reduction in mandatory coverage. Signed release readiness is checked before toolchain setup/keys and again before publication, avoiding pointless expensive signing when evidence is missing. Same-run APK pair contract unchanged; cross-workflow deduplication remains open. Current CI pending.

### Exact-source signed release admission and native lifecycle completion (2026-12-03)

Signed APK/AAB verification remains independent of the publication gate. Before publishing, release_readiness.py queries GitHub Actions for the exact source SHA and branch: the latest manual full API24–37 matrix and latest SDK37 release/runtime checkpoint must be successful. Mandatory unique job names include the exact-pair producer, all 14 API jobs, three AOSP controls and both checkpoint jobs. Missing, incomplete, skipped, ambiguous or failed evidence blocks publication; run IDs and attempts join signed provenance. Only actions:read is added; no keys are created, and no release is triggered. Policy regression fixtures run in normal and signed CI. Legacy public writer rejects a canonical-directory redirection to another album before creating a file. Settings UMP form admission checks foreground on the Activity thread; destruction rejects the retired pending bridge call and stale callbacks cannot complete it. No SDK, media format, encryption, requested permissions, ad IDs or design changes. P0 remains; fresh CI pending.

### Published-media readback and common consent-form ownership (2026-12-03)

MediaStore writer retains the expected SHA-256 digest across pending and published readbacks. After exact visible row/original album confirmation it reads the actual published bytes with the existing bounded-buffer digest/length verifier. Any uncertain or altered published content rejects the receipt, preserves the encrypted Safe original and does not discard the potentially public copy. Additional readback costs streaming I/O, especially for large videos; no full duplicate buffer. Native startup consent claims a volatile form owner at successful update callback, including deferred foreground submission, retires cached/in-flight ads and publishes blocked status; clears ownership on finish/destroy. Native ad admission, consent snapshot and debug fallback consult the same startup/settings gate. Actual UMP remains authoritative after completion. Release verifier defaults to production target37; explicit historical target36 stays available for regression fixtures. Current SDK37 checkpoint №279 passed on preceding SHA; new CI and signed RC remain separate. Two focused native regression methods and release manifest default regression.

### Committed production SDK37 migration and foreground consent form (2026-12-03)

API37 №278 independently verified release unit tests, unsigned release APK/AAB, actual release manifest and target37 runtime (89 native tests, blank=0/wrong_foreground=0). The approved production migration now commits that exact AGP9.2/Gradle9.4.1 toolchain with min24 and compile/target37, official Gradle CDN and the three compatibility settings. All four build workflows install SDK37.0/build-tools37.0.0. The exact-pair matrix uses target37 and includes API37 on pushes; the separate checkpoint no longer mutates sources to switch SDK. Signed workflow checks explicit target37 and records its provenance. All mandatory gates retained, current full matrix and signed candidate not yet confirmed. Previous isolated/SDK36 descriptions below are historical unless explicitly updated. UMP startup update success claims one deferred form, submits it only while foreground and owning the current generation, blocks delayed debug fallback during deferral, discards on destroy. Legacy deletion revalidates canonical path after the provider lookup. No data format, crypto, requested permissions, signing keys, ad IDs or UI changes.

### AGP9 release test admission and native callback ownership (2026-12-03)

AGP9 defaults to host unit tests for the tested build type only; the temporary API37 configuration explicitly restores release unit-test availability (android.onlyEnableUnitTestForTheTestedBuildType=false, documented Android Gradle plugin 9.0 default change). The release test remains mandatory, not removed. Native startup UMP update callbacks claim the form phase before submission, ignoring duplicate success or contradictory late failure; an explicit successful privacy form invalidates stale startup retry eligibility. Native deletion revalidates the original access epoch, grant mask and foreground after provider PendingIntent creation and rejects an unavailable Activity before launch, retaining earlier confirmed receipts. Legacy restore test fixtures explicitly match the requested album or default Pictures. No production SDK, data or permissions changed. CI pending.

### Target37 release variant and bounded consent recovery (2026-12-03)

The isolated API37 build adds release unit tests and unsigned APK/AAB assembly to the same Gradle invocation as the debug pair. The unsigned release APK is checked for actual min24/target37 manifest and the existing non-debuggable/privacy/ad metadata contract. Release manifest verifier defaults to target36 for production; target37 is explicit and other targets rejected. Only checksums and manifest are retained as migration evidence, not distribution assets. Production SDK and signed RC unchanged. UMP recovery admits one new startup request after an explicit update failure, online/foreground, no privacy-form owner, and known false UMP permission. A generation scopes callbacks and delayed debug fallback; lost callbacks/unknown consent do not trigger retry. Android 7–9 restore bridge additionally validates the original relative album against the absolute public receipt; a mismatch preserves the Safe original. Two focused native/TS regressions and manifest fixture; current CI pending.

### Original album receipt, resume consent and APK/AAB signing identity (2026-12-03)

MediaStore restore/edit publication requires an exact unique visible row in the requested relative directory, accepting only the platform's optional trailing slash. A missing or different album rejects the receipt without removing an already possibly published copy or the encrypted source. UMP republish on Activity resume is conditional on prior startup admission; unauthorized cached/in-flight ads are retired, and no new startup form is launched by resume itself. Signed RC verification uses the independently verified APK signer digest and reads all AAB payload entries through Java JarFile verification. Rejects duplicate ZIP entries, unsigned or multiply signed entries, mismatching signer and missing signed base manifest. Only standard signature metadata and directories excluded. The certificate digest joins SHA/variant/run metadata in release provenance. Existing keys and release configuration unchanged; local synthetic helper fixture tests 4/4, actual signed candidate not run. One Android cursor regression, full CI separate.

### Destructive selection ownership and signed release provenance (2026-12-03)

A resolved deletion selection is scoped to its original grant fingerprint, access epoch and foreground state. Before direct deletion, after legacy absence lookup, and before launching system confirmation, a stale selection is rejected while confirmed earlier receipts are preserved. Partial grants remain supported for provider-checked selected rows; no new permissions. UMP delayed debug fallback requires a known false permission result, not a failed read; production fallback remains prohibited. The static ad variant guard validates the new fail-closed wrapper. The signed RC pipeline runs this guard and publishes source SHA, run ID/attempt, variant and SDK provenance alongside APK/AAB checksums. Production SDK36, signing keys, ad IDs, encryption, UI and storage format unchanged. Two native regression methods; new CI and signed RC verification remain separate.

### Stable deletion access and optional UMP read failures (2026-12-03)

Destructive MediaStore absence verification now consumes the cursor before confirming the same exact full grant fingerprint and access epoch; an active permission dialog, access change or query failure cannot certify absence. Legacy path resolution applies the same rule to empty and unique rows. Verification may legitimately occur before Activity resume, so the absence policy checks the access generation rather than requiring foreground. Native UMP reads catch runtime failures: unknown permission blocks even debug fallback, the last known privacy requirement remains available when the getter is unknown or fails, and consent status is unresolved rather than a fabricated refusal. Optional startup errors publish the actual status and retire unauthorized ad state. Existing UMP authority, ad IDs, requested permissions, SDK36, encryption and storage schema unchanged. Two native regression methods; mandatory CI pending.

### Media access lifecycle, uncertain publication and UMP form ownership (2026-12-03)

Native scan and thumbnail work is scoped to the foreground lifecycle as well as exact permission bits and permission-dialog epoch. Pause/resume/destroy retire earlier work even when externally changed selected-media access keeps the same mask; unobserved same-mask changes during continuous foreground are not proven detectable. No new permissions. MediaStore cleanup is allowed only before the publication update is attempted; a lost or zero update response is not evidence that the row stayed private. Exact unique visible-row confirmation determines the successful receipt; otherwise preserve the possible public copy and encrypted source. UMP startup completion is separate from debug timeout; Settings privacy forms acquire ownership on the main thread only after real startup completion, preventing overlapping forms. A pending startup yields a retryable rejection, not a synthetic consent grant. Existing ad IDs, release/test separation, SDK and storage/crypto schema unchanged. Three policy regressions; integration CI pending.

### Сокращение накладных операций (утверждено владельцем 2026-12-03)

- Контекст: соблюдать дословные правила владельца №3, №5, №6 (AGENTS2.md §8.4.1). Сверять актуальность правил по версии файла; при изменении или отсутствии известных инструкций прочитать необходимые правила. Использовать доступное ограниченное чтение по диапазонам строк, а не загружать весь неизменившийся документ для получения сводки. AGENTS.md Lovable учитывать и не изменять. Полное техническое получение файла, когда оно необходимо исключительно для безопасного сохранения документации и истории, не является повторным изучением истории. Утверждённые приоритеты 80/20 и многопакетный режим сохраняются, без перепланирования всего проекта.

**Пункт №3. Чтение AGENTS2.md**

Если правила не менялись, использовать уже известные инструкции. Не перечитывать весь документ заново.

**Пункт №5. Чтение PROGRESS.md**

Читать только актуальную сводку, оставшиеся задачи и точку остановки. Не перечитывать всю историю разработки.

**Пункт №6. Чтение ARCHITECTURE.md**

Читать только описание той части приложения, над которой предстоит работать.

- Диагностика: не повторять анализ прежней ошибки без новых фактов; при блокере сохранить доказательства и перейти к независимому сценарию. Добавлять необходимые адресные тесты; дополнительные некритические проверки можно перенести на этап 2, не откладывая критерии приёмки, безопасность, сохранность файлов, PIN/crypto, permissions, UMP и P0. Не повторять успешные неизменённые проверки без основания.
- CI: полностью исключить пассивное ожидание. Продолжать доступную независимую разработку в текущем цикле; перед завершением один раз сверять статус и опубликованную APK, pending учитывать в следующем цикле. Если новый результат необходим для выбора задачи либо исправления конкретного сбоя, допускается адресная сверка без цикла ожидания. Устранение повторной компиляции только для проверенной одинаковой пары SHA/variant; все обязательные проверки, отдельные SDK/подписанные варианты и gates остаются. Ниже технический контракт миграции; до доказанной эквивалентности действующие workflow не отключать.
- Документация: PROGRESS.md — компактная сводка при изменении кода, утверждённых правил/плана, значимых результатов CI или точки продолжения; обычный вопрос без новых фактов не требует коммита. ARCHITECTURE.md — только при реальном техническом изменении, AGENTS2.md — только при изменении постоянных правил/технологий. Историю не стирать. Сохранять нужные документы вместе с кодом; никаких дополнительных сборок для документов. Отчёт сохраняет привычный график и ссылки, текст минимальный, фактические блокеры и статусы не скрывать.

### Целевой конвейер: одна проверенная пара APK на один кодовый SHA и вариант

- Сейчас все три обычных Android workflow используют committed production SDK37; build и smoke по-прежнему независимо готовят APK, отдельный API37 release/runtime checkpoint сохраняет собственную пару. После подтверждения эквивалентности можно объединить дублирование по прежнему контракту, не удаляя обязательное покрытие.
- Предлагаемая архитектура: checkout фиксированного SHA → необходимая проверка зависимостей/совместимости → обязательные Vitest и Java unit tests → сборка application APK + matching instrumentation APK один раз для соответствующего варианта → публикация артефактов и manifest происхождения → автоматические native smoke jobs и preview delivery. Выполнять полный обязательный набор проверок, даже если часть не требует повторной компиляции. Конкретная реализация (общий workflow с зависимыми jobs либо безопасная межworkflow-передача) выбирается после проверки текущей конфигурации и доступных разрешений GitHub.
- Артефакты связывать с точным commit SHA, build variant, min/compile/target SDK, зависимостями/конфигурацией сборки, signing identity и run ID; записывать SHA-256 обоих APK. Consumer проверяет manifest, SHA и контрольные суммы, согласованность test APK и app APK, нужный вариант и SDK. Не брать «последнюю успешную» APK от другого SHA; не доверять только имени файла/кэшу. При несовпадении, отсутствии, истечении срока хранения или повреждении артефакта — явный FAIL либо новая корректная сборка с теми же обязательными проверками. Не подменять release APK/AAB debug-файлами и не считать тест debug доказательством release-specific поведения. Кэшировать зависимости безопасными ключами, не кэшировать неподтверждённый verdict.
- API37: отдельный release/runtime checkpoint на committed target37 + matching test APK и официальном API37.0 сохраняется. Проверять реальный SDK устройства, targetSdk APK, хэши, instrumentation и читаемые screenshots/foreground. Пересмотреть дублирование только при доказанной эквивалентности, не удаляя покрытие. Не менять SDK, AGP, Gradle, Capacitor или зависимости как побочный эффект ускорения CI.
- Планирование GitHub Actions: текущая очередь общей матрицы может вытеснять pending run при частых push даже при cancel-in-progress:false. Не полагаться на него как на защиту очереди. Дать релизному контрольному SHA отдельную защищённую очередь/группу или независимый закреплённый run, которую новые разработки не отменяют и не вытесняют. Сохранить обязательные матрицы, контрольные AOSP/Google варианты, критерии PASS, диагностику инфраструктурных ошибок. Если требуется новый ручной запуск — запускать по конкретному изменению/ошибке, не циклически. Действующие проверки не отключать до доказанного безопасного перехода.
- Адресный P0 прогон — дополнительный способ диагностики: минимальный воспроизводимый тест API29/30/33 с контрольным WebView и system compositor baseline, одинаковые APK/сценарии, одна гипотеза, сравнение logcat, DOM callbacks, paint/foreground и результатов. Не превращать диагностический вариант в релиз, не менять проверки для получения PASS, не утверждать причину без подтверждения. Обязательную матрицу полного пакета сохранять.
- Приёмка изменения CI: доказать эквивалентность проверок старому процессу на одном исходном коде и соответствующих вариантах, сохранение provenance и exact hashes, отсутствие пропусков обязательных jobs, корректную реакцию на missing/stale artifacts, отмену и реальную ошибку. Сверить успешную сборку и реальные результаты native smoke, прежде чем заменять дублирующий этап. При регрессии вернуть прежний рабочий процесс обычным коммитом, не переписывать историю. Не раскрывать secrets; сохранять минимально необходимые разрешения. Проверка конфигурации не заменяет настоящий Android runtime.
- Релиз: заранее проверить требования существующего signed-release-candidate workflow, готовность подписания и артефактов, release-specific UMP/ad IDs и permissions; сборка APK/AAB, проверка подписи и manifest, hashes и обязательные результаты фиксированного code SHA. Ключи/пароли не создавать и не заменять без разрешения, отсутствие необходимых credentials — внешний блокер. Debug preview не является релизом. Выпуск только по действующим воротам §8.2 AGENTS2.md; ручные проверки владельца не снижают программную готовность.

### Защита архитектуры и данных при ускорении

Локальная галерея, AES-GCM и PIN Сейфа, текущая схема хранилища, подтверждение удаления, верификация восстановления, Android permissions, native ad placement и UMP остаются без изменений, если конкретная согласованная задача не требует их затронуть. Не отключать функции, не изменять дизайн, не вводить зависимости или миграции ради ускорения. Законченный пакет должен охватывать затронутые сценарии отказа/отмены/восстановления, иметь адресные регрессионные тесты и итоговые обязательные checks. Зелёное направление не является целью повторного аудита без доказанного дефекта. При планировании учитываются реальные зависимости, риск и критический путь выпуска, а не число микроправок.

### Измерение эффективности

Фиксировать в PROGRESS.md количество закрытых критериев, время до подтверждённого пакета, долю успешных первых CI, число повторных сборок и вытесненных контрольных прогонов; сравнивать сопоставимые пакеты и отделять время очереди/CI от активной работы. Новая цель — 2–3× подтверждённого объёма работы за сопоставимый цикл, не гарантированное ускорение времени или уже достигнутый результат. Считать закрытые критерии, законченные сценарные блоки, first-pass CI, число повторных SDK36 компиляций и вытесненных матриц. Не задавать минимальный прирост процентов за запрос. Сохранить историю, краткую актуальную сводку и прежнюю шкалу готовности; политика и техническая схема не начисляют проценты сами по себе.

### Безопасное разрешение цели удаления (2026-12-03)

Нативное удаление отличает недоступный/неоднозначный MediaStore lookup от подтверждённого отсутствия строки. Для legacy пути проверяются исходное и canonical представления при полном доступе; только подтверждённо пустой результат допускает прямой fallback API24–28, с повторной проверкой canonical identity, public file policy и отсутствия строки перед удалением. Typed image/video URI проверяется по underlying Files row и фактическому MEDIA_TYPE; чужой тип или несколько строк не считаются подтверждённым удалением. Сохраняется исходная идентичность receipt, без изменения permission scope, Safe crypto или схемы. Новый пакет должен пройти native regression и обычную сборку; проверка не является гарантией атомарности файловой системы или полной Android-совместимости.

### UMP privacy form and placement generation (2026-12-03)

Пока native privacy form owner удерживается, effectiveAdPermission запрещает любые новые запросы и отображение, включая debug fallback; перед показом формы инвалидируются cached/in-flight creative, UMP event переводит JS в pending. Завершение формы публикует реальное UMP решение, отказ/ошибка освобождает только соответствующий owner, не создаёт искусственного grant. JS placement acknowledgement дополнительно привязан к visibility generation, поэтому старое NO_AD/CONSENT_REQUIRED не может менять состояние новой видимой сессии. Native UMP gate остаётся авторитетным для загрузки, callback и placement; рекламные ID, формат Native Advanced и release/test separation не меняются. Подтверждение нового пакета — обязательный CI.

### CI checkpoint и происхождение APK (2026-12-03)

Реализован первый безопасный этап оптимизации. Ручные SDK36 full matrix и API37 compile/runtime используют независимую concurrency group по run_id; обычные push не вытесняют их. Три workflow игнорируют только документационные изменения PROGRESS/AGENTS2/ARCHITECTURE. Producer debug APK pair проверяет packaged min/target SDK и реальные совпадающие signing certificate SHA-256 через aapt2/apksigner, пишет provenance.json (repository, commit, run, variant, SDK, exact hashes). Consumer проверяет этот контракт и обе APK до установки; API37 сохраняет отдельный временный build. Пять regression tests проверяют wrong SHA/run/SDK/repository, повреждение/подмену, malformed manifest и проверку сертификата/SDK. Это same-run контракт, не межworkflow передача и не доказательство runtime. Старый набор обязательных проверок сохраняется, объединение SDK36 builds — только после подтверждения нового контракта. Код приложения и подписанный release pipeline не меняются.

### API37 badging and public filename compatibility (2026-12-03)

Build-tools 37 emits minSdkVersion rather than sdkVersion (actual artifact from API37 №266). The APK pair producer accepts either exact label, with exactly one min=24 and target=expected, rejecting missing, duplicate or inconsistent metadata. Signing checks and exact pair hashes remain mandatory. Public media filename admission preserves ordinary names; long names are shortened at Unicode code point boundaries to at most 200 UTF-16 units and 240 UTF-8 bytes, preserving a short alphanumeric extension and reserving collision prefix space for legacy writes. Legacy writer's unique reservation, verified length/digest and atomic publication remain unchanged. This fixes a filesystem name-length failure for long non-ASCII filenames, not a data format migration. Regression coverage includes real badging field names and legacy Unicode collision roundtrip; new CI required.

### Machine-readable verified APK signing identity (2026-12-03)

API37 №267 passed min/target validation and APK compile, but the successful apksigner process did not match the assumed certificate text. Replace certificate text parsing with the official Android SDK ApkVerifier library (the existing lib/apksigner.jar, Java 21 source launch). Require successful complete APK verification, exactly one verified signer certificate, SHA-256 of its DER encoding, and exact matching digest across the app and instrumentation APK. The Python consumer requires a single 64-hex digest and fails on any nonzero verifier exit. No SDK downgrade, key creation, permission or app code change. Existing provenance and mandatory runtime checks remain intact. New SDK36/37 CI must verify integration before cross-workflow APK reuse.

### Exact original album and public publication acknowledgement (2026-12-03)

Existing Safe origPath can contain a relative MediaStore path or a legacy absolute path. Only a recognized leading mount prefix is stripped; nested album names including storage, sdcard and emulated remain intact. Unavailable historical paths use the media-kind fallback, and unsafe relative/known mount destinations fail before native write. The native writer accepts only a typed public insert URI matching the requested kind. A positive IS_PENDING update is followed by verification of the exact unique row ID with non-null IS_PENDING=0. A failed confirmation after acknowledged publication retains the public copy and the Safe original (no automatic deletion or replay). Existing length/digest readback before publication and all encryption/permission gates remain intact. No metadata schema migration. New regression tests pending CI.

### Mobile Ads initialization generation and foreground admission (2026-12-03)

NativeAdSdkGate now owns initialization tokens separately from AdLoader request epochs. A timeout or Activity destruction retires the attempt before retry; stale success/failure callbacks cannot mutate a newer gate or consume its pending request. Worker startup failure releases the current initialization. Native load admission checks current foreground Activity before acknowledging a request; deferred startRequest revalidates original Activity ownership and foreground before actual SDK load. A late fill from a replaced Activity is destroyed; existing in-flight cache semantics on background remain unchanged. UMP authority, release/test units, backoff and placement remain intact. Two native policy regression tests; integration pending CI.

### Bounded layout acknowledgement recovery (2026-12-03)

The layout evidence publisher previously held its single-flight guard forever when a native callback disappeared. The API29 matrix reports missing safe layout and blank frames; this proves neither that the callback was lost in every scenario nor that this is the sole cause. Retire the logical flight after 5s, keep at most two physical unanswered messages per frame, and accept only the current flight's actual acknowledgement of exact evidence. The existing bounded geometry watchdog may send a fresh measurement when a slot is available; no automatic replay of an old payload, new reload, GPU switch, or fabricated readiness. Dispose the publisher with the measured frame. Existing native geometry validation and mandatory screenshot/runtime gates stay unchanged. Three targeted regression tests; comparison against the same API29/30/33 scenarios required before closing P0.

### Exact media grant snapshot, destructive row identity and UMP initialization (2026-12-03)

MediaAccessPolicy preserves the coarse permission labels but captures independent Android grant bits and the current in-app permission dialog epoch. A scan or thumbnail started before a different grant or reselection is discarded even when both states are named partial; a pending dialog cannot publish a stale result. External selected-set changes with identical grant bits and no observed in-app dialog are not certified by this mechanism. The existing provider permissions and JS cache invalidation remain mandatory. Destructive typed MediaStore resolution requires a unique exact row ID and its non-null actual media type, not just a type returned by an unexpected row. UMP SDK initialization now checks effective current consent at the common entry; delayed debug fallback cannot acquire permission during a privacy form. No permissions, crypto/schema, ad units, SDK versions or layouts changed. Four native tests; mandatory CI pending.

## 1. CORE TECH STACK & ENVIRONMENT

### 1.1 Runtime / framework dependencies (exact ranges from `package.json`)

| Package | Version | Role |
|---|---|---|
| `react` / `react-dom` | `^19.2.0` | UI runtime |
| `@tanstack/react-router` | `^1.170.16` | File-based routing (`src/routes`) |
| `@tanstack/react-start` | `^1.168.26` | Full-stack framework / SSR + SPA prerender |
| `@tanstack/router-plugin` | `^1.168.18` | Generates `src/routeTree.gen.ts` |
| `@tanstack/react-query` | `^5.101.1` | Provider mounted in `__root.tsx`; **currently no queries are defined** — no remote data exists |
| `vite` | `^8.0.16` | Build tool |
| `@lovable.dev/vite-tanstack-config` | `2.9.0` | Pre-bundled Vite config (tanstackStart, viteReact, tailwindcss, tsconfigPaths, nitro, componentTagger, `@` alias, dedupe). **Never re-add these plugins manually.** |
| `nitro` | `3.0.260603-beta` | Server output (web build only; disabled for Capacitor) |
| `tailwindcss` + `@tailwindcss/vite` | `^4.2.1` | Tailwind **v4**, CSS-first config (no `tailwind.config.js`, no PostCSS file) |
| `tw-animate-css` | `^1.3.4` | Animation utility layer |
| `lucide-react` | `^0.575.0` | All icons |
| `sonner` | `^2.0.7` | Toasts (`toast.success` / `toast.error`) |
| `zod` | `^3.24.2` | Available; used for route-search validation patterns |
| `react-window` | `^2.2.7` | Installed; the gallery uses a **hand-written** virtualizer instead |
| `date-fns`, `recharts`, `embla-carousel-react`, `cmdk`, `vaul`, `input-otp`, `react-hook-form`, `@hookform/resolvers`, `react-day-picker`, `react-resizable-panels` | see package.json | shadcn/ui scaffolding deps, mostly unused by app screens |
| `@radix-ui/*` (26 packages) | see package.json | shadcn/ui primitives under `src/components/ui` |
| `class-variance-authority` `^0.7.1`, `clsx` `^2.1.1`, `tailwind-merge` `^3.5.0` | | `cn()` helper |

### 1.2 Capacitor / native dependencies

| Package | Version | Purpose |
|---|---|---|
| `@capacitor/core` / `cli` / `android` | `^8.4.1` | Native shell |
| `@capacitor/filesystem` | `^8.1.2` | **Device media scan** + encrypted-blob read/write |
| `@capacitor/preferences` | `^8.0.1` | Installed & synced into the Android project |
| `@capacitor/app` | `^8.1.1` | Hardware back button, `exitApp()` |
| `@capacitor/status-bar` | `^8.0.3` | Status-bar overlay/style control (lazily imported) |

Registered Android plugins (`android/app/src/main/assets/capacitor.plugins.json`): `AppPlugin`, `FilesystemPlugin`, `PreferencesPlugin`, `StatusBarPlugin`, plus the hand-written `SecureVault` and `NativeAds` plugins registered in `MainActivity`. No AdMob community plugin.

### 1.3 Dev tooling

`typescript ^5.8.3`, `eslint ^9.32.0` + `typescript-eslint ^8.56.1` + `eslint-plugin-react-hooks` + `eslint-plugin-react-refresh` + `eslint-config-prettier` + `eslint-plugin-prettier`, `prettier ^3.7.3`, `globals ^15.15.0`, `@types/node ^22.16.5`, `@types/react(^19.2.0)`, `@types/react-dom`, `@types/react-window`, `@vitejs/plugin-react ^5.2.0`. Package manager: **bun** (`bunfig.toml`, `bun.lock`).

### 1.4 npm scripts

```
dev              vite dev
build            vite build                      (web / SSR)
build:dev        vite build --mode development
preview          vite preview
lint             eslint .
format           prettier --write .
build:capacitor  CAPACITOR_BUILD=1 vite build && cap sync android
android:open     CAPACITOR_BUILD=1 vite build && cap sync android && cap open android
```

`CAPACITOR_BUILD=1` is the single switch that flips the whole build into "native SPA" mode.

### 1.5 `vite.config.ts` — two build personalities

`const isCapacitorBuild = process.env.CAPACITOR_BUILD === "1";`

**Web build (default):**
- `base: "/"`
- `tanstackStart: { server: { entry: "server" } }` → SSR via `src/server.ts`, Nitro enabled.

**Capacitor build:**
- `base: "./"` — required because `androidScheme: "file"` has no origin.
- `define["import.meta.env.VITE_CAPACITOR_BUILD"] = "1"` — visible to **both** the Node prerender and the client bundle.
- `build.target: ["es2019","chrome74"]`, `build.cssTarget: ["chrome74"]`.
- `esbuild.target: "es2019"` with `supported: { "class-field": false, "class-static-field": false }` — **fixes the `Uncaught SyntaxError: Unexpected token '='` crash on Android 7–9 (Chromium < 74)**.
- `tanstackStart.spa`: `{ enabled: true, maskPath: "/", prerender: { enabled: true, outputPath: "index.html", crawlLinks: false, retryCount: 0 } }`.
- `nitro: false`.
- Custom plugin `capacitorRelativeAssetsPlugin()` (see §5.1).

### 1.6 Capacitor config (`capacitor.config.ts`)

```ts
appId: "app.lovable.privacygallery"
appName: "Nova Gallery"
webDir: "dist/client"
android: { allowMixedContent: false }
server:  { androidScheme: "file" }
```

### 1.7 Tailwind v4 configuration (`src/styles.css`)

- `@import "tailwindcss" source(none);` + `@source "../src";` — explicit scan root; **no automatic content detection**.
- `@import "tw-animate-css";`
- `@custom-variant dark (&:is(.dark *));` — dark mode is **class-driven**, toggled on `<html>` by `useApplyTheme()`.
- `@theme inline { … }` maps design tokens: radii `--radius-sm|md|lg|xl|2xl|3xl|4xl` derived from `--radius: 1rem`; colors `background, foreground, card, popover, primary, secondary, muted, accent, destructive, border, input, ring, surface, surface-elevated, accent-glow`; fonts `--font-display: "Space Grotesk"`, `--font-sans: "Inter"`.
- All colors are **OKLCH**. Default `:root` is a **pure-black OLED dark theme** (`--background: oklch(0 0 0)`, accent = green `oklch(0.72 0.18 155)`). `.light` overrides the whole palette.
- Base layer: `html, body { min-height: 100vh; min-height: 100dvh; overscroll-behavior-y: none; }` and `#root { min-height: 100dvh }` — the `dvh` duplication is the anti-letterbox fix for tall screens.
- Custom `@utility` classes: `glass` (60% surface + `blur(24px) saturate(160%)`), `glass-strong` (82% + `blur(32px) saturate(180%)`), `tap` (44×44 minimum hit area).
- Keyframes `fade-up`, `scale-in`, `pulse-ring` with `.animate-fade-up`, `.animate-scale-in`, `.animate-pulse-ring`; `.no-scrollbar`.

### 1.8 Viewport / head metadata (`src/routes/__root.tsx`)

```
charSet: utf-8
viewport: width=device-width, initial-scale=1, viewport-fit=cover   ← viewport-fit=cover enables env(safe-area-inset-*)
theme-color: #000000
title: "Vault — Private Gallery"
description / og:title / og:description / og:type=website / twitter:card=summary
links: styles.css, preconnect fonts.googleapis.com + fonts.gstatic.com (crossOrigin anonymous),
       Google Fonts: Space Grotesk 500/600/700 + Inter 400/500/600 (display=swap)
```

Fonts are loaded via `<link>` in the route head — **never** via `@import` in `styles.css` (Tailwind v4 Lightning CSS resolves imports from the filesystem).

### 1.9 Android Gradle / SDK

`android/variables.gradle`: `minSdkVersion 24`, `compileSdkVersion 37`, `targetSdkVersion 37` (production migration after API37 №278), appcompat `1.7.0`, core `1.13.1`, coordinatorlayout `1.2.0`, core-splashscreen `1.0.1`, webkit `1.11.0`, cordova-android `10.1.1`.

`android/app/build.gradle`: namespace `app.lovable.privacygallery`, `multiDexEnabled true`, Java **17** source/target compatibility, `minifyEnabled false` for release, deps: `androidx.multidex:multidex:2.0.1`, capacitor projects, `META-INF/*` packaging excludes.
`android/app/capacitor.build.gradle` (generated) pins Java 21 compileOptions for the Capacitor layer and links `capacitor-filesystem`, `capacitor-preferences`.

### 1.10 CI (`.github/workflows/build.yml`)

Triggers: push to `main`/`master`, `workflow_dispatch`. Steps: checkout → setup-bun (latest) → setup-java **zulu 21** with gradle cache → setup-android → `sdkmanager --install platform-tools "platforms;android-35" "build-tools;35.0.0"` → `bun install` → `bun run build:capacitor` → **XML validation gate** (a Python step that `ET.parse`s every manifest and `res/**/*.xml`, and asserts the manifest contains `MultiDexApplication`) → `chmod +x android/gradlew` → `./gradlew :app:assembleDebug` from `working-directory: ./android` → upload artifact from `android/app/build/outputs/apk/debug/*.apk`.

> `android/gradlew` is **patched**: the stock script overwrote command-line arguments and silently ran the `help` task. Do not regenerate it from a stock Gradle distribution without re-applying the fix.

---

## 2. APPLICATION LOGIC & DATA FLOW

### 2.1 State management — no Redux/Zustand/Context; five hand-rolled `useSyncExternalStore` stores

Every store follows the identical pattern: module-level `state`, a `listeners: (() => void)[]` array, `emit()`, a `localStorage`-backed `persist()/hydrate()`, a **cached snapshot object** (required — returning a fresh object from `getSnapshot` makes React loop forever), and a distinct **server snapshot** constant for SSR.

| Store | File | localStorage key | Slice contents |
|---|---|---|---|
| **Vault store** | `src/lib/vault-store.ts` | `vault.store.v3` | `folders: VaultFolder[]`, `crypto: VaultCryptoSecrets \| null`, `biometricsEnabled: boolean` (default `true`), `theme: "system"\|"light"\|"dark"` (default `"dark"`), `unlocked: boolean` (**never persisted** — stripped in `persist()` and forced to `false` in `hydrate()`) |
| **Device scan** | `src/lib/device-scan.ts` | *(RAM only)* | `albums: ScannedAlbum[]`, `scanning: boolean`, `scanned: boolean` |
| **View prefs** | `src/lib/view-prefs.ts` | `vault.viewprefs.v1` | Per scope `"folders"` (default `columns:2, field:"created", dir:"desc"`) and `"media"` (default `columns:3, created, desc`) |
| **Legacy sort** | `src/lib/sort-prefs.ts` | `vault.sort.v1` | `Record<scope, "default"\|"name"\|"date"\|"size">` — superseded by view-prefs, still present |
| **Photo flags** | `src/lib/photo-flags.ts` | `vault.photo.protected.v1`, `vault.photo.names.v1` | Per-item delete-protection set and rename overrides |
| **Safe PIN gate** | `src/lib/pin-store.ts` | `vault.safe.pin.v1` (+ `sessionStorage` `vault.safe.unlocked.session`) | `{ salt, hash }` SHA-256 UI gate + per-session unlocked flag |
| **Language** | `src/lib/i18n.ts` | `vault.lang` | Active `Lang` code |

`liveFileKey: CryptoKey | null` in `vault-store.ts` is deliberately a **module-scope RAM-only variable**, never serialized, wiped by `vault.lock()`.

### 2.2 Routing

File-based, generated into `src/routeTree.gen.ts` (**never edit by hand**).

| File | Route id | Purpose |
|---|---|---|
| `src/routes/__root.tsx` | root | `<html>` shell, head metadata, bootstrap error script, `QueryClientProvider`, Capacitor hydration gate, `initBackHandler()`, 404 + error components |
| `src/routes/index.tsx` | `/` | Gallery home: album grid, triggers `deviceScan.scan()`, re-scans on `visibilitychange` / `focus` |
| `src/routes/gallery.$folder.tsx` | `/gallery/$folder` | Album detail: virtualized media grid, multi-select, share, delete, and the full-screen **MediaViewer + editor** (1063 lines — the largest module) |
| `src/routes/safe.index.tsx` | `/safe` | Encrypted Safe home: PIN/password gate (`AuthPrompt`), folder tiles, create/rename/delete |
| `src/routes/safe.$folder.tsx` | `/safe/$folder` | Safe folder: gallery picker import, encrypted grid, decrypt-to-view, restore, delete |
| `src/routes/settings.tsx` | `/settings` | Language, theme, biometrics toggle, storage usage, password row, privacy policy |

- **Search params:** `/gallery/$folder` validates `search.filter` into `"all" | "photo" | "video"` and filters items by `kind` in a `useMemo`.
- **Protection:** there is no route-level auth wrapper. The Safe is protected *inside* the component tree by `SafePinGate` / `AuthPrompt`, which refuse to render children until `vault.isUnlocked()`.
- **Layout wrapper:** `AppShell` (not a route) is used by each screen and renders a `max-w-md` content column with `pb-20` → `BottomNav`.
- **History:** `src/router.tsx` picks **hash history** when `Capacitor.isNativePlatform()` (mandatory under `file://`), **browser history** otherwise, and `undefined` during SSR. `scrollRestoration: true`, `defaultPreloadStaleTime: 0`.

### 2.3 Data fetching & external services

- **No REST/GraphQL/Supabase/Firebase calls exist anywhere in `src/`.** The only network traffic is Google Fonts (`<link>` in head).
- All "data" is produced locally by `deviceScan` (filesystem walk) and `vault-store` (encrypted local blobs).
- `src/server.ts` is the **web-only** SSR entry: it lazily imports `@tanstack/react-start/server-entry`, and contains `normalizeCatastrophicSsrResponse()` which detects h3's swallowed `{"unhandled":true,"message":"HTTPError"}` 500 JSON and replaces it with a rendered HTML error page from `src/lib/error-page.ts` (with the real error recovered via `consumeLastCapturedError()` from `src/lib/error-capture.ts`).
- `src/start.ts` registers a `requestMiddleware` `errorMiddleware` that re-throws framework redirect/status objects but converts any other throw into a 500 HTML error page.

---

## 3. DATABASE, STORAGE & SECRETS

### 3.1 Database

**None.** No SQL, no Supabase/Lovable Cloud, no IndexedDB, no ORM, no migrations, no RLS. All persistence is `localStorage` + the Android private filesystem.

### 3.2 Environment variables

| Name | Where | Purpose |
|---|---|---|
| `CAPACITOR_BUILD` | build-time shell env | `"1"` switches Vite into Capacitor SPA mode (base `./`, es2019, prerender, no Nitro) |
| `import.meta.env.VITE_CAPACITOR_BUILD` | client + prerender | `"1"` in native builds; read by `__root.tsx` to gate hydration |

**There are no secret keys, no `.env` file, no API tokens and no advertising identifiers in this project.**

### 3.3 Local storage map (complete)

| Key | Store | Shape |
|---|---|---|
| `vault.store.v3` | localStorage | `{ folders, crypto, biometricsEnabled, theme }` — `unlocked` deliberately excluded |
| `vault.viewprefs.v1` | localStorage | `{ folders: {columns,field,dir}, media: {columns,field,dir} }` |
| `vault.sort.v1` | localStorage | `Record<scope, SortKey>` |
| `vault.photo.protected.v1` | localStorage | `Record<itemId, true>` |
| `vault.photo.names.v1` | localStorage | `Record<itemId, string>` |
| `vault.safe.pin.v1` | localStorage | `{ salt: hex, hash: hex }` SHA-256(`salt + ":" + pin`) |
| `vault.safe.unlocked.session` | **sessionStorage** | `"1"` while the Safe UI gate is open this session |
| `vault.lang` | localStorage | active language code |

### 3.4 Device storage

**Encrypted vault directory:** `<app internal data>/nova_vault/` created by `SecureVaultPlugin.ensurePrivateDir()`, containing a `.nomedia` marker (written twice — natively and again from JS via `Filesystem.writeFile`) so the MediaStore indexer and every file manager ignore it. Per-folder subdirectories `nova_vault/<folderId>/`, one file per item named `<uuid>.enc` holding **base64 AES-256-GCM ciphertext**. Written with `Directory.Data`.

**Metadata** for each encrypted file lives in `vault.store.v3`:
```ts
EncryptedFile = { id, name, size /*plaintext bytes*/, type, addedAt,
                  iv /*b64*/, cipher? /*b64, WEB ONLY*/,
                  blobPath? /*native only*/, origPath? /*absolute source path for Restore*/ }
VaultFolder   = { id, name, createdAt, files: EncryptedFile[] }
```
On **web** the ciphertext is inlined in `cipher`. On **native** `cipher` is omitted and the bytes are moved to `blobPath` so localStorage never bloats.

**Public media** is read (never copied) from `Directory.ExternalStorage` roots: `DCIM`, `Pictures`, `Movies`, `Download`, `Documents`.

**Thumbnail cache:** in-memory bounded LRU `Map<id, blobURL>` in `src/lib/thumbnails.ts`, `MAX_ENTRIES = 400`, evicted URLs are `URL.revokeObjectURL`'d.

**Share staging:** `SecureVaultPlugin.stageCacheFile()` writes into the app cache dir and exposes it through `FileProvider` authority `${applicationId}.fileprovider` with `res/xml/file_paths.xml` = `<external-path name="my_images" path="."/>` + `<cache-path name="my_cache_images" path="."/>`.

### 3.5 Cryptography (`src/lib/crypto.ts`) — exact parameters

- **KDF:** PBKDF2-SHA-256, `PBKDF2_ITERATIONS = 210_000` (OWASP 2023), `SALT_BYTES = 16`.
- **Cipher:** AES-GCM, `KEY_BITS = 256`, `IV_BYTES = 12`, a **fresh random IV per operation**.
- **Key hierarchy:** password → KEK (PBKDF2) → wraps a random, per-vault **file key** (`crypto.subtle.wrapKey("raw", …)`). Files are encrypted with the file key, never with the password key.
- **Verifier:** AES-GCM ciphertext of the constant plaintext `"nova.vault.v1"`; decrypting it is the wrong-password check, and it runs **before** the unwrap so a bad password fails fast.
- **`unlockVault()`** unwraps with `extractable = false`. **`rewrapWithNewPassword()`** unwraps with `extractable = true` only long enough to re-wrap under a new salt/KEK — **changing the password never re-encrypts a single media file**.
- Persisted `VaultCryptoSecrets = { salt, iterations, wrappedKey, wrapIv, verifier, verifierIv }` — all base64, **zero plaintext**.
- TypeScript workaround: helpers `ua()`, `bs()`, `copyAB()` force `Uint8Array<ArrayBuffer>` because TS 5.7+ narrowed `BufferSource` and rejects `Uint8Array<ArrayBufferLike>` in SubtleCrypto calls.

---

## 4. MICRO-FEATURES, UTILITIES & CUSTOM HOOKS

### 4.1 Custom hooks (complete list)

| Hook | File | Behaviour |
|---|---|---|
| `useVault(selector)` | `vault-store.ts` | Selector subscription to the vault slice; hydrates on first client read |
| `useDeviceScan(selector)` | `device-scan.ts` | Per-hook-instance `(state, value)` memo cache so `useSyncExternalStore` sees a stable snapshot between emits |
| `useViewPrefs(scope)` | `view-prefs.ts` | `[prefs, patch]` tuple, persisted |
| `useSort(scope)` | `sort-prefs.ts` | Legacy sort tuple |
| `usePhotoFlags()` | `photo-flags.ts` | Protection + rename overrides |
| `useSafePin()` | `pin-store.ts` | `{ hasPin, unlocked }` with cached snapshot |
| `useLang()` / `useT()` | `i18n.ts` | Active language + translator function |
| `useApplyTheme()` | `theme.ts` | Toggles `.light`/`.dark` on `<html>`; subscribes to `prefers-color-scheme` only when theme is `"system"` |
| `useBackHandler(active, fn)` | `back-handler.ts` | LIFO hardware-back registration |
| `useAutoDetectLanguage()` | `AppShell.tsx` | On first launch only (`!hasLang()`), matches `navigator.language` prefix against `LANGS`, falls back to `en` |
| `useSystemStatusBar()` | `AppShell.tsx` | Native only; **lazily** `import("@capacitor/status-bar")`, then `setOverlaysWebView({overlay:false})`, `setStyle(Style.Dark)`, `show()`; all failures swallowed |
| `useIsMobile()` | `hooks/use-mobile.tsx` | shadcn breakpoint helper |

### 4.2 Utility functions (complete)

**`src/lib/utils.ts`** — `cn(...)` = `twMerge(clsx(...))`.

**`src/lib/device-scan.ts`**
- `IMG = /\.(jpe?g|png|gif|webp|heic|heif|avif|bmp)$/i`, `VID = /\.(mp4|mov|m4v|webm|mkv|3gp|avi)$/i`.
- `guessMimeFromName(name)` — explicit extension→MIME table (jpg, jpeg, png, gif, webp, heic, heif, avif, bmp, mp4, mov, m4v, webm, mkv, 3gp, avi), default `application/octet-stream`.
- `materializeFile(item)` — lazily reads a native URI through `Filesystem.readFile`, base64-decodes into a `Uint8Array`, builds a real `File`, and **caches it back onto the item** so repeated share/import operations do not re-read.
- `albumKey(path)` — album name = the **immediate parent directory name** (matching Google Photos / MIUI / Samsung grouping). Falls back to `"Root"`.
- `toItem(file, path)` — id = `` `${path}:${size}:${lastModified}` ``.
- `group(items)` — albums sorted by item count desc; items inside sorted by `mtime` desc; album id = lowercased name with whitespace → `-`.
- `walkDir` (File System Access API, yields to the event loop with `setTimeout(0)` between directories), `walkNative` (Capacitor `readdir` recursion, **skips any directory starting with `.`**, resolves a URI via `Filesystem.getUri` when the entry lacks one, exposes it through `Capacitor.convertFileSrc`).
- `scanNative()` / `scanWithPicker()` / `scanWithInput()` — the three-tier strategy; `deviceScan.scan()` tries them in that order.
- `removeByPaths(paths)` — normalizes away `file://`, matches on native URI, relative path, or suffix `/path`; revokes only `blob:` URLs; drops now-empty albums. Used after a secure move into the Safe.
- `removeItems(albumId, ids)` — same but scoped to one album.
- `revokeAll()` — bulk `URL.revokeObjectURL` before replacing the album set.

**`src/lib/thumbnails.ts`** — `MAX_EDGE = 256`, WebP quality `0.72`, `OffscreenCanvas` when available with an `HTMLCanvasElement` fallback, `createImageBitmap` + `bitmap.close?.()`. `renderVideoPosterFromUrl()` seeks to `min(0.1s, duration*0.05)` to avoid a black first frame. Native **images** forward the original URL (the WebView decoder is faster and caches); native **videos** must be poster-extracted because `<img src="video.mp4">` renders broken. An `inFlight` map deduplicates concurrent requests; every failure falls back to the original URL (HEIC decode failures are expected).

**`src/lib/view-prefs.ts`** — `sortRows(rows, field, dir)` copies before sorting (never mutates), maps `created→createdAt??mtime`, `modified→mtime??createdAt`, `size→size??0`, `name→lowercased`, uses `localeCompare` for strings and falls back to `name.localeCompare` as a stable tiebreaker.

**`src/lib/i18n.ts`** — 10 languages: `en, ru, kk, pt, es, fr, ar, zh, ja, ko` with `label`/`native` display names. `T` is a `Record<key, Partial<Record<Lang,string>> & { en: string }>` so **English is a compile-time-required fallback** for every key. Keys cover navigation, folder CRUD, PIN flows (`enter_pin`, `set_pin`, `confirm_pin`, `pin_mismatch`, `pin_wrong`, `pin_must_be_4`), viewer actions (`flip_h`, `flip_v`, `reset`, `apply`, `saved`, `wallpaper_set`, `format`), destructive confirmations (`confirm_delete_photo`, `confirm_delete_video`), and Safe restore (`restore`, `restored`, `restore_failed`).

**`src/lib/native-vault.ts`** — typed bridge to `SecureVault` with a **complete no-op implementation** substituted on web (`Capacitor.isNativePlatform()` false), so no call site ever needs a platform check. Exposes `isNative()`, `ensurePrivateVaultDir()`, `ensureDeletePermission()`, `deleteOriginals()`, `setWallpaper()`, `setWallpaperSafely()`, `saveEditedImage()`, `shareNative()`, `restoreToPublic()`.

**`src/lib/mock-gallery.ts`** — pure CSS-gradient placeholder data (no external images) used for design/preview.

**`src/lib/error-capture.ts` / `error-page.ts` / `lovable-error-reporting.ts`** — SSR error capture, static HTML error page renderer, and boundary reporting from the root `errorComponent`.

### 4.3 Permission flow (exact sequencing)

Permissions are **never** requested from JavaScript. The order is enforced natively:

1. Cold start → `MainActivity.onCreate` registers `SecureVaultPlugin` and applies the transparent status bar.
2. `requestMediaPermissions()` fires after `PERMISSION_DELAY_MS = 500` ms, guarded by `mediaPermissionsRequested`, request code `MEDIA_PERM_REQUEST_CODE = 4917` — always **before** any JS storage query.
3. Requested set is API-level aware: `READ_MEDIA_IMAGES` + `READ_MEDIA_VIDEO` + `READ_MEDIA_VISUAL_USER_SELECTED` on 13+, `READ_EXTERNAL_STORAGE` (maxSdk 32) / `WRITE_EXTERNAL_STORAGE` (maxSdk 29) below.
4. `MANAGE_EXTERNAL_STORAGE` is requested **lazily and only once**, on the first secure-move into the Safe, via `ensureDeletePermission()` → `SecureVault.hasAllFilesAccess()` → `requestAllFilesAccess()`. A denial is **not fatal**: `deleteOriginals()` then falls back to a single `MediaStore.createDeleteRequest` system dialog covering the whole batch (`DELETE_REQUEST_CODE = 7311`).

### 4.4 Gesture & interaction handling

- **Hardware back (`src/lib/back-handler.ts`):** a single global `App.addListener("backButton")` wired once by `initBackHandler()` (idempotent via a `wired` flag). Handlers live in a LIFO `stack`; `runStack()` iterates **top-down** and treats any return value other than `false` as "handled". A throwing handler is caught, logged (`[back] handler threw`) and treated as handled to avoid accidental app exit. If nothing handles the press: `history.back()` when possible, otherwise `App.exitApp()`. On web, **Escape** is bound to the same stack for preview parity.
  Layer order in practice: viewer overlay/details/confirm → full-screen viewer → folder screen → gallery/safe home → exit.
- **Selection:** long-press/tap enters `selectMode` with a `Set<string>` of ids; `enterSelect()` / `cancelSelect()` reset the set.
- **Drawing (`DrawLayer`):** pointer events on a `<canvas>`, coordinates normalized to 0–1 against `getBoundingClientRect()` so strokes survive resize; a `ResizeObserver` re-measures; `paintStrokes()` re-scales stroke width by `Math.min(w,h)/400` when baking.
- **Virtualized grid (`VirtualizedGrid` in `gallery.$folder.tsx`):** hand-written windowing — `ResizeObserver` measures tile size from `clientWidth - 8` (accounting for `p-1`), a scroll listener computes a visible `[start, end]` range with `OVERSCAN = 6` rows.
- **Media viewer chrome:** tap toggles `chromeVisible`; edit state is `rotation` (0/90/180/270), `flipH`, `flipV`, `tool: "none"|"draw"|"filters"`, `preset: FilterPreset`, `brightness`/`contrast` (100 = neutral), `strokes`, `brush` size, `color` (default `#ff3b30`).
- **Editing pipeline (`renderEdited`)**: loads the image, swaps canvas dimensions for 90/270 rotations, applies the CSS `filter` string, draws strokes, and exports `toDataURL("image/jpeg", quality)` with **quality `0.45` for the `compress` preset and `0.92` otherwise**. `PRESET_CSS` maps each preset (`none`, vintage, B&W, compress …) to a CSS filter string, reused for both live preview and baking so WYSIWYG holds.
- **Error surfacing:** `sonner` toasts for user-facing outcomes; the root `errorComponent` for render crashes; the inline bootstrap script (§5.2) for pre-hydration crashes.

### 4.5 Safe import / restore flows (step by step)

**Import (secure move), `safe.$folder.tsx`:**
1. `GalleryPicker` lists scanned device media with a selection `Set`.
2. `ensurePrivateVaultDir()` and, on first use, `ensureDeletePermission()`.
3. For each selection: `materializeFile(item)` → `vault.addFiles(folder.id, [file], [{ origPath: item.path }])` → AES-256-GCM encrypt → write `nova_vault/<folderId>/<uuid>.enc`.
4. Collect the source paths → `deleteOriginals(paths)` (native, permanent, removes both the file and the MediaStore row).
5. `deviceScan.removeByPaths(deleted)` so the gallery UI reflects the move without a full re-scan.

**Restore:** `vault.decryptFile(f)` → blob → `blobToBase64()` → `restoreToPublic({ base64, name, mime, relativePath: publicRelativeDir(f) })` (derived from `origPath`, e.g. `DCIM/Camera`) → `vault.deleteFile(folder.id, f.id)` → toast `restored` / `restore_failed`.

**View:** `vault.decryptFile()` produces an in-memory `Blob` + object URL; **no plaintext file is ever written to disk on native**. Sharing decrypted media therefore goes through `shareNative({ base64 })`, not a path.

---

## 5. NON-STANDARD SOLUTIONS & WORKAROUNDS (CRITICAL)

Every item below is a deliberate fix for a reproduced device bug. **Do not "clean up" any of them without re-testing on Android 9 and Android 14 hardware.**

### 5.1 `capacitorRelativeAssetsPlugin()` — post-build HTML/JS surgery
Runs in `closeBundle`, walks `dist/client` (`.html .js .mjs .cjs .css .map`) and:
- Rewrites `/./assets/` **before** `/assets/` (TanStack emits the former when `base` is `./`) into `./assets/`, across quote/paren/`=` contexts, `url(...)` contexts and bare occurrences. Under `androidScheme: "file"` a leading `/` resolves to the **device filesystem root** and 404s.
- Strips `<base href="/">`.
- **Empties `<div id="root">…</div>`** so the WebView boots a truly empty container. TanStack's prerender emits Suspense hydration markers (`<!--$-->…<!--/$-->`) plus a scroll-restoration script; hydrating those against a client tree that renders `null` on the first pass still produced **"Minified React error #418"** on older Chromium WebViews.
- Removes the TanStack streaming-barrier `<script class="$tsr">`.
- Logs `[capacitor-relative-assets] rewrote N file(s) in dist/client`.
> The `outDir` is `dist/client` on purpose — pointing it at `dist` corrupts the prerender server files.

### 5.2 Triple-layered legacy-WebView polyfilling
1. **Inline `BOOTSTRAP_ERROR_HANDLER`** — the first `<script>` in `<head>` (`__root.tsx`), written in ES5. It installs `String.prototype.replaceAll`, `String.prototype.at`, `Array.prototype.at`, `Object.hasOwn` *before any bundle is parsed*, then registers `error` / `unhandledrejection` listeners that paint a self-contained dark "Nova Gallery couldn't start / Restart" screen (guarded by `data-nova-error="1"` so it paints once).
2. **`src/polyfills.ts`** — the same four polyfills, spec-accurate (global-RegExp check, empty-search-string branch, function-replacement branch), each guarded by `if (typeof … !== "function")`. **Imported as the very first line of `src/router.tsx`**, ahead of React and every third-party module. Moving this import breaks Android 9.
3. **esbuild `class-field: false`** — syntax-level down-levelling, since esbuild's `target` does *not* inject runtime method polyfills.

### 5.3 The Capacitor hydration gate (`__root.tsx`)
`const isCapacitor = import.meta.env.VITE_CAPACITOR_BUILD === "1"; const [hydrated, setHydrated] = useState(!isCapacitor);` — in native builds both the prerender and the first client render return `null` for the app subtree, so the hydration diff is empty; a `useEffect` then flips it to `<Outlet />`. Required because language (localStorage), `Capacitor.isNativePlatform()`, persisted stores, and the browser→hash history switch all legitimately differ between prerender and runtime. **The web build is unaffected** and keeps full SSR/SEO.

### 5.4 Status bar / safe area
- Theme (`res/values/styles.xml`): transparent `statusBarColor`, `windowDrawsSystemBarBackgrounds true`, `windowTranslucentStatus/Navigation false`, `windowLayoutInDisplayCutoutMode shortEdges` (API 27+), splash theme `Theme.SplashScreen` with `postSplashScreenTheme` → `AppTheme`.
- Native: `applyTransparentStatusBar()` + `WindowCompat.setDecorFitsSystemWindows(window, true)`.
- JS `useSystemStatusBar()` (AppShell): `setOverlaysWebView({ overlay: false })`; `setStyle` = `Style.Light` (dark icons) in the light theme, `Style.Dark` (light icons) in the dark theme; `setBackgroundColor` = the current `--color-background` converted to `#rrggbb` (`cssColorToHex`). Re-applied whenever the theme or the `<html>` class changes.
- Safe-area tokens in `src/styles.css`: `--app-safe-top` / `--app-safe-bottom` = `max(env(safe-area-inset-*), var(--safe-area-inset-*))`. The second value is the CSS variable Capacitor 8 injects on Android, where older WebViews report `env()` as 0 under the forced edge-to-edge of Android 15+ (targetSdk 36).
- `AppShell` pads its frame by `--app-safe-top` on every platform (0 on Android ≤14 because the WebView already sits below the bar; the real bar height on Android 15+ and iOS). Only the frame pads — `ScreenHeader` uses a plain `pt-2`, so there is never a double inset.
- Full-screen layers outside the frame use the same token: photo viewer top bar (`gallery.$folder`), Safe viewer top bar (`safe.$folder`), `SafePinGate`, Privacy Policy dialog. Bottom bars use `--app-safe-bottom` (bottom nav, viewer bottom bar, info sheet).

### 5.5 Anti-letterboxing on tall screens
`AndroidManifest`: `android:resizeableActivity="true"` on both `<application>` and `<activity>`, plus `android.max_aspect = 2.4` and `android.min_aspect = 1.0` meta-data. CSS: duplicated `min-height: 100vh; min-height: 100dvh` on `html`, `body`, `#root`.

### 5.6 Google AdMob integration (native only)
All ad code is gated by `Capacitor.isNativePlatform()`; the web preview renders only the placeholder tile.

| Format | Unit ID | Owner |
|---|---|---|
| App ID | `ca-app-pub-9902253594429663~4405601673` | `AndroidManifest.xml` meta-data `com.google.android.gms.ads.APPLICATION_ID`; `ADMOB_APP_ID` in `src/lib/native-ads.ts` |
| Native Advanced | `ca-app-pub-9902253594429663/1072650268` | `NATIVE_AD_UNIT_ID` in `src/lib/native-ads.ts` → `NativeAdsPlugin.java` |
| Top banner | **removed** | — |
| App Open | **removed** | — |

The only ad is the native ad in the first gallery tile (§6.1). The top banner, `src/lib/ads.ts`, `TopBannerSpacer`, the banner height store and the `@capacitor-community/admob` package (plus its Gradle module and `capacitor.plugins.json` entry, and the `plugins.AdMob` block of `capacitor.config.ts`) are gone. The Google Mobile Ads SDK (`play-services-ads`, version in `variables.gradle`) is used directly by `NativeAdsPlugin.java`; `NativeAdsPlugin.load()` calls `MobileAds.initialize()` once on a background thread — the only SDK initialization in the app; `MainActivity` has no ad code. The prebuilt web bundle in `android/app/src/main/assets/public` was regenerated so the APK no longer carries old banner / App Open code.

### 5.7 Native plugins registered in `MainActivity`
`registerPlugin(SecureVaultPlugin.class)`, `registerPlugin(NativeAdsPlugin.class)` — all before `super.onCreate()`.

### 5.7a `SecureVaultPlugin.java` — the bespoke native bridge
Registered manually in `MainActivity`; not a published Capacitor plugin. `VAULT_DIR = "nova_vault"`, a `static instance`, and `pendingDeleteCall` / `pendingDeletePaths` to resume across `onActivityResult`.
`@PluginMethod`s: `ensurePrivateDir`, `hasAllFilesAccess`, `requestAllFilesAccess`, `deleteOriginals`, `setWallpaper`, `shareFile`, `restoreFile`, `saveImage`.
Internals: `normalize()` strips URI prefixes; `pathFromContentUri()` and `findMediaUri()` translate between absolute paths and MediaStore rows; `decodeSampled()` downsamples to `MAX_WALLPAPER_EDGE = 2560` **on a worker thread** (this is the fix for the wallpaper freeze); `stripDataUrl()` tolerates `data:` prefixes on base64 input; `sanitize()` + `stageCacheFile()` + `providerUri()` implement FileProvider sharing.
`setWallpaperSafely()` on the JS side tries the on-device path first and only then falls back to lazily produced base64 — it **never throws**.

### 5.8 Other codebase-specific rules
- **`useSyncExternalStore` snapshot caching is mandatory.** Every store returns a memoized object; returning a fresh object literal from `getSnapshot` causes an infinite render loop. `device-scan` caches per hook instance, `view-prefs`/`pin-store` cache at module scope.
- **`pin-store.ts` monkey-patches its own exports** (`setPin`, `lock`, `reset`, `verify` are reassigned after definition) so cache invalidation happens *before* listeners are notified. Do not "simplify" this away.
- **`vault.unlocked` must never be persisted.** It is stripped in `persist()` and forced to `false` in `hydrate()`; `liveFileKey` is RAM-only.
- **Modal freezes:** confirmation sheets are rendered through a **React Portal at `z-[9999]` with `pointer-events: auto`** (`ConfirmSheet`), replacing Radix dialogs which deadlocked inside the full-screen viewer. The Safe viewer likewise uses a custom full-screen layer, not Radix `Dialog`.
- **Deleting the last item of an album** must navigate to the parent route *before* the delete, otherwise the screen renders an "Album unavailable" state (`deleteFromViewer` computes `last` up front).
- **Never edit `src/routeTree.gen.ts`.** Never re-add `tanstackStart`, `viteReact`, `tailwindcss`, `tsConfigPaths` or `nitro` plugins to `vite.config.ts`.
- **`android/app/src/main/assets/public/**` is generated** by `cap sync`; edit `src/` and rebuild instead.
- The UI is deliberately **compact**: `max-w-md` content column, `min-h-8` headers, reduced paddings, shrunken PIN pad and bottom nav. Keep new UI inside that visual budget.
- Design tokens only — no hardcoded `text-white` / `bg-black` / `bg-[#…]` utilities; the whole palette is OKLCH variables with a `.light` override.


---

## 6. CHANGES IN THIS VERSION

### 6.1 Native Advanced ad — always the first gallery item
**Files:** `src/lib/native-ads.ts` (new), `src/components/NativeAdTile.tsx` (new), `android/app/src/main/java/app/lovable/privacygallery/NativeAdsPlugin.java` (new), `src/routes/index.tsx`, `MainActivity.java`.

- **Ordering rule:** `FolderGrid` renders `<NativeAdTile />` as its first child, then every album/folder (system or user, photos and videos) in the user's sort order. The grid is rendered in every state — while scanning, with results, and when a filter has no matches — so the ad is always item #1. The "Nothing found" text and the scanning spinner appear *below* the grid.
- **Tile geometry:** `gridColumn: 1 / -1` (spans the whole row for every column count 2–5), height `NATIVE_AD_TILE_HEIGHT = 140` px, `rounded-3xl`, surface background + border tokens. Before an ad is loaded (and in the web preview) it shows a pulsing media placeholder, the localized "Ad" badge (`ad_label`) and "Sponsored" caption (`ad_sponsored`); `aria-label` is `ad_sponsored`.
- **Rendering model:** AdMob native ads must be drawn in a real `NativeAdView`, so the Java plugin builds one programmatically and lays it over the WebView exactly where the tile is. Layout: `MediaView` (120dp, center-crop) on the left; on the right an "Ad" badge + app icon (18dp), headline (13sp bold, 2 lines), body (11sp, 2 lines), call-to-action button (30dp, right-aligned). AdChoices is placed top-right by the SDK. Registered asset views: media, headline, body, icon, call-to-action.
- **Clipping:** the ad view sits inside a clipping `FrameLayout` that covers only the area between the bottom of the sticky header (`[data-sticky-header]` on the Gallery header block) and the top of the bottom navigation (`[data-bottom-nav]` — a language-independent attribute; the translated `aria-label` is not used as a selector), intersected with the scroll container. The ad therefore never paints over the header, filter tabs or bottom nav.
- **Position sync:** `NativeAdTile` measures itself with `getBoundingClientRect()` and calls `NativeAds.setBounds({ x, y, width, height, clipTop, clipBottom, visible, label, colors })` (CSS px; the plugin multiplies by display density). Updates are coalesced into one `requestAnimationFrame` and triggered by the scroll container's `scroll`, window `resize`, a `ResizeObserver` on the tile, theme class changes on `<html>`, and DOM mutations in `<body>`.
- **Menus and dialogs win:** whenever a Radix popper, dialog, alert dialog, menu or listbox exists in the DOM, `visible: false` is sent and the overlay is hidden, so the "View options" dropdown and every sheet stay usable.
- **Theming:** `readThemeColors()` converts the CSS tokens `--color-surface`, `--color-border`, `--color-foreground`, `--color-muted-foreground`, `--color-accent`, `--color-accent-foreground` to `#rrggbb` via a 1×1 canvas and passes them to the plugin (card background, 24dp corners, 1dp border, accent badge and button). Switching light/dark updates the ad immediately.
- **Localization:** the native badge text is sent from JS (`t("ad_label")`), so it follows the 17-language setting. New keys in every locale file: `ad_label`, `ad_sponsored`.
- **Why the ad stayed an empty block (fixed):** (1) the bridge method was named `load`, the same name as Capacitor's `Plugin.load()` lifecycle hook overridden in the same class — renamed to `loadAd`; (2) after the 15 s timeout the plugin cleared its in-progress flag while the first AdMob request was still running, so every retry started a parallel request and late results raced each other — the flag now stays set until AdMob answers, late failures are reported as `adFailed`, late fills as `adLoaded`; (3) the overlay frame had no elevation, so on parents that order children by elevation the WebView could draw over it — the frame now sits above the WebView (`setElevation` + `setTranslationZ` + `bringToFront`); (4) the bottom-nav lookup used the English `aria-label`, so in every other language the clip area ignored the bottom nav — replaced by `[data-bottom-nav]`. Native logcat tag `NativeAds` logs every fill/failure.
- **Loading & retries (exponential backoff):** `loadNativeAd()` runs on tile mount; one request at a time. Before each request `NativeAds.isOnline()` checks the active network (`ConnectivityManager`: validated internet over Wi-Fi, mobile data or ethernet; fallback `navigator.onLine`). On failure (offline, `TIMEOUT`, AdMob error such as `3:No fill`) one retry is scheduled by `backoffDelay()` in `src/lib/backoff.ts`: 5 s, 10 s, 20 s, 40 s … doubling, capped at 5 min, ±20 % jitter; each delay is logged (`[ads] native ad retry #n in … ms (reason)`). The attempt counter resets to 0 after a fill. `networkAvailable` (native `NetworkCallback`, validated internet regained), the browser `online` event and `appStateChange → isActive` cancel the pending timer and retry immediately with a fresh schedule; no timers run while the app is in the background. `LOAD_IN_PROGRESS` queues nothing — the running request reports through `adLoaded` / `adFailed`. Unit tests: `src/lib/backoff.test.ts`. The loaded ad is cached in the plugin and reused across navigations; leaving the Gallery calls `hide()`; `destroy()` and `handleOnDestroy()` free the `NativeAdView` and the `NativeAd`. Native request options: AdChoices top-right, media aspect ratio ANY.
- **Plugin API (`NativeAds`):** `loadAd({ adId }) → { loaded, error? }`, `setBounds(bounds)`, `hide()`, `destroy()`, `isOnline() → { online }`; events `networkAvailable`, `adLoaded`, `adFailed { error }`.
- **Store:** `subscribeNativeAd` / `getNativeAdLoaded` / `getServerNativeAdLoaded` (`useSyncExternalStore`, SSR snapshot `false`).

### 6.2 No full-screen ad at launch
See §5.6: there is no App Open ad and no cooldown timer.

### 6.3 Settings → Language picker
**File:** `src/routes/settings.tsx`.
- The language `SelectContent` now uses `position="popper"`, `side="bottom"`, `align="end"`, `sideOffset={6}`, `collisionPadding={12}`, `avoidCollisions={false}` (always opens downward, right-aligned to the 140px trigger).
- Height is capped at `min(13.5rem, available height)` — about six languages — so the list stays compact and does not cover the whole Appearance/Theme and Security groups.
- The list scrolls inside that box with smooth scrolling, touch momentum and `overscroll-contain` (scrolling the list never scrolls the page). Radix scroll-up/down chevrons appear at the edges when more items exist. All 17 native language names remain available; the current one is checked.
- The Theme picker (System / Light / Dark) is unchanged.

### 6.4 Current interactive elements (reference)
- **Gallery (`/`):** header "Gallery" + ⋮ View options (Sorting: name/created/modified/size, ascending/descending; Columns 2–5 — inline sections that expand downward); filter tabs All / Photos / Videos; grid = native ad tile, then folder cards (4-thumbnail preview, name, item count) linking to `/gallery/$folder?filter=…`.
- **Settings (`/settings`):** General → Language (17 languages); Appearance → Theme (System/Light/Dark); Security → Safe biometrics switch, Add/Change password (4-digit PIN), Safe storage usage bar; Privacy Policy screen (full width, from directly below the status bar down to the top edge of the bottom navigation — its bottom offset is measured from `nav[aria-label='Primary']` on open; header with title and round close button, scrollable body; closes via the X, the back gesture or Escape); version footer.
- **Bottom navigation:** Gallery, Safe, Settings.

### 6.5 Layout insets (this version)
- App frame (`AppShell`): `fixed inset-0` column, top padding `--app-safe-top`, background `--color-background` → the single scroll container → `BottomNav`. The top banner and its spacer are removed, so content starts directly under the status bar on every screen (Gallery, Safe, Settings and sub-views) and never hides beneath the status icons (see §5.4).


### Safe restore bridge: verified publication length (2026-11-30)
`restoreToPublic` requires `expectedBytes` from the decrypted Blob, checked against the Safe index before restore. The native `restoreFile` writer compares the streamed decoded length before MediaStore publication (or legacy staged-file rename); on mismatch it rolls back the new output. For verified requests the bridge returns `path` and `bytesWritten`; JS requires a valid public destination and matching byte count before dropping the encrypted original. Older direct native callers without `expectedBytes` retain the original non-destructive writer contract; the production Safe restore path always supplies it. This changes only the existing bridge receipt, not encryption, metadata schema, permissions or UI.

### Scoped deletion consent (2026-11-30)
The scanner retains its stable MediaStore Files URI. For Android 10+ deletion, the native bridge resolves the row's actual MEDIA_TYPE to a photo/video collection URI, returning the original scanner identity in the result. Android 10 processes recoverable grants sequentially, one system prompt per item; cancellation stops pending prompts, retains previous confirmed deletions and reports the rest unconfirmed. Android 11+ keeps the existing batch prompt. No unrestricted permission is requested. Safe encryption and persistence prerequisites are unchanged. An unconfirmed deletion triggers gallery refresh and never discards a secured copy.

### Native ad status reconciliation (2026-11-30)
NativeAds.getAdStatus returns LOADED, LOADING, IDLE or CONSENT_BLOCKED from the main thread. The JS scheduler reconciles missed terminal events on foreground/slot resume and at most four 15-second checks after the existing eight-second soft deadline. A native loader older than 45 seconds may release stale admission only if AdLoader.isLoading() is false. A still-loading SDK request is not replaced; late callbacks from an invalidated epoch cannot replace a new creative. Consent remains mandatory and retries use existing backoff. No extra ad provider, format or ID is introduced.

### Public single-media sharing and release artifact guard (2026-11-30)
Public content-URI sharing resolves a scanner Files row by its actual MEDIA_TYPE and checks a readable descriptor before opening the system chooser. Album sharing uses the same descriptor check. Safe base64 staging is unchanged. The signed candidate workflow additionally tests the compiled release variant and validates the packaged APK manifest (identity/version, min/target SDK, privacy settings, advertising metadata and storage permission) before publishing its signed prerelease assets. This is not a runtime or Play approval certificate.

### Bounded native file cache and media permission receipts (2026-11-30)
Native materialized File retention uses a shared LRU budget of 32 MiB and 32 items, retaining the 8 MiB per-item cap. Removed or replaced native rows invalidate their retained and pending materialization; an existing File held by a caller is not destroyed. getMediaItems checks permission before and after its MediaStore query and returns optional permissionState/permissionChanged receipts. Changed grants discard the query payload, and the JS store clears rows under a narrower grant. A same-state partial selection change still relies on fresh scans and OS URI access checks. No storage schema, encryption or UI changes.

### Large public deletion selections (2026-11-30)
The JS delete bridge serializes one user selection into batches of at most 500 paths; native admission rejects an oversized direct call before deleting anything. The whole selection keeps a single-flight lock. A batch with unconfirmed items, cancellation, malformed receipt or exception stops subsequent batches. Earlier confirmed deletions remain in the aggregate result; all other paths are reported failed. The existing Android 10 one-per-item and Android 11+ system consent contracts are preserved. Selected-media reselection clears the previous authorized snapshot at entry and rebuilds it from a fresh scan.

### Startup recovery and scoped file validation (2026-11-30)
The existing manual native recovery action recreates the Activity and Capacitor bridge instead of reloading the same stalled WebView. Automatic recovery remains bounded; no automatic recreation or data deletion is introduced. Optional system-bar appearance updates wait for acknowledged gallery geometry and use the existing single-flight scheduler. Native deletion resolves scanner Files URIs to their actual photo/video type on all supported APIs; legacy unindexed deletion additionally requires a recognized media filename. Native ad-load consent refusal uses the shared UMP transition, not backoff. Runtime validation remains necessary.

### Native creative expiry and canonical public media URI admission (2026-11-30)
A cached native creative expires after one hour of elapsedRealtime, following Google's Android native-ad guidance. The native expiry timer and checks at status/load/placement retire expired creatives through the existing teardown; JS admits a replacement only through its visible-slot, network and UMP gates. All ad view references and expiry callbacks are released during teardown. Native public share/delete validation shares the strict canonical external MediaStore URI pattern used by JS. Album chooser MIME is derived from the actual validated image/video URI collections rather than a supplied MIME hint. No Safe schema, ad unit, UI or permission changes.

### Native media startup and Activity ownership (2026-11-30)
Automatic native gallery/album scans and foreground refreshes wait for acknowledged native geometry; web folder selection and explicit user actions remain independent. SecureVault chooses its registered native proxy lazily when the platform is available, avoiding a permanent browser stub after early module evaluation. Permission prompts are admitted on the UI thread, pending calls belong to the plugin instance, and Activity result callbacks verify the current owner. Destruction clears pending permission/deletion calls without inferring success, and the next gallery scan reconciles public media. Settings storage queries coalesce through the shared single-flight helper. No persistent storage or encryption schema changes.

### Verified restored bytes and native ad foreground (2026-11-30)
Safe restore requires a positive expected length. The Android writer hashes the decoded stream while writing, then streams the pending MediaStore row or fsynced legacy temporary file back and compares exact byte count and SHA-256 before publication. A failure discards the incomplete output through existing cleanup and does not authorize removing the encrypted original. Restore destination validation rejects private Android/data and Android/obb directories case-insensitively and verifies the resolved legacy directory remains under the canonical external root. The extra read uses bounded 64 KiB chunks. NativeAds hides the overlay on Activity pause and rejects late placement while inactive; resume only retires expired creatives and waits for fresh slot geometry. No data schema, permissions, IDs or production SDK changes.

### Foreground network reconciliation and deletion admission (2026-11-30)
The native ad scheduler refreshes its connectivity snapshot on foreground and slot reentry, serializing reads and rejecting snapshots superseded by a native network event. New ad loads wait for that snapshot, while existing SDK requests remain single-flight. The placement observer includes clipping-container, header/navigation resize and viewport scroll changes. Startup paint probing is rearmed after focus only during the existing bounded startup window. Native deletion validates the complete input batch before touching files, deduplicates exact paths, restricts legacy fallback to regular files and stops Android 10 confirmation sequences after an unconfirmed deletion. No data schema, ad ID, SDK or UI design changes.

### Superseding native events, restore collection and focus-aware recovery (2026-12-01)
A newer native network event supersedes an outstanding foreground connectivity read for ad-load admission without admitting parallel reads. UMP, native load admission and existing retry backoff remain authoritative. Restore receipts also require the typed public MediaStore collection to match the requested image/video MIME. Legacy absolute-path sharing is limited to canonical public media under the existing public-root policy, with case-insensitive private-directory exclusions; explicit decrypted Safe base64 sharing is unchanged. Startup recovery/fallback waits for the Activity to regain window focus instead of repeatedly polling in the background. No new automatic reload, schema, SDK or UI changes.

### Fail-closed bridge receipts and restore regression coverage (2026-12-01)
The restore regression fixture now requests video MIME for a video MediaStore receipt, and explicit tests reject image/video collection mismatches in both directions. The existing restore publication and byte verification remain strict. Public deletion keeps only requested confirmations and stops further batches when a receipt includes an unrelated path. An invalid MediaStore permission receipt invalidates the visible index and retained native File objects before reporting the scan unavailable; a subsequent authoritative scan can rebuild the index. Every native UMP consent transition checks all three boolean fields; a malformed receipt blocks ad admission and preserves the previous privacy-entry requirement until a valid response arrives. No new permissions, storage formats, ad IDs or UI changes.

### Fresh Safe reads, cancelled thumbnail work and reachable recovery surfaces (2026-12-01)
The Safe move uses an explicit uncached native read of the original scanner row rather than a copied object, so permission revocation and row invalidation still reject a pending read before decode or publication. Fresh reads do not insert File objects into the gallery LRU or reuse preview bytes; ordinary reads retain their existing single-flight cache. A queued thumbnail checks its generation after acquiring a decoder permit, so removed/replaced video rows never start stale decoder work. Router error and not-found screens join the existing React/bootstrap recovery markers; startup monitoring and the bounded router retry respect them, and recovery is not logged as gallery readiness. The UMP privacy form applies its returned boolean requirement only if it is newer than prior privacy updates, invalidating an older pending settings snapshot. Existing native consent admission, encryption, delete confirmations, UI and SDK remain unchanged. Runtime Android 10–13 is not certified by these targeted changes.

### Final Safe move revalidation and chooser/network recovery (2026-12-01)
After encryption and index persistence, the Safe move revalidates each secured original against the current authorized scanner row by object identity and the current deletion-protection flag. A failed scan, pending access change, removed/replaced row or new protection cannot authorize deletion; the encrypted copy is retained and all unconfirmed originals are counted in the existing warning. This is an app-side revalidation, not an atomic OS guarantee against external edits after admission. Single-file browser sharing uses the existing exact-selection Web Share helper so capability exceptions cannot escape the UI. A failed foreground native connectivity read invalidates stale online admission unless a newer native event superseded it; the next valid event or lifecycle snapshot can recover, without weakening UMP or adding retry loops. No new permissions, encryption schema, SDK or visual changes.

### Live authorization between public delete batches (2026-12-01)
The public delete bridge accepts an optional synchronous admission check before every batch of at most 500 paths. A Safe move rechecks the captured key epoch, live authorized native row identities and deletion protection before sending each batch; gallery deletion rechecks the current album and protection for its next batch. If authorization is lost, prior native receipts are preserved and unsent originals are reported unconfirmed. A retained album from an unsuccessful full-access scan remains visible but cannot authorize a new share/delete, and native actions wait for an ongoing scan to settle. Native viewer and action admission reject a same-ID replacement object, not only a missing ID. Browser matching retains its existing ID-based behavior. An already submitted Android system confirmation cannot be revoked by this JS guard; this is not atomic against external file changes or permission changes inside a native batch. Encryption, permissions, SDK, ad IDs and UI layout are unchanged.

### Cancellation of superseded native scans and independent ad initialization (2026-12-01)
MediaStore normalization, grouping and large-album merge sorting share an optional synchronous assertion checked at cooperative yield boundaries. A reselect or confirmed deletion invalidates the version/index revision; obsolete conversion stops rather than processing the remaining library, and the existing scanner single-flight revision guard prevents any partial publication. Native Ads starts with its required listeners and authoritative network/UMP snapshots; optional App lifecycle registration is independent, so an unreturned optional callback cannot prevent initial consent processing. Document visibility and native Activity handling remain. External view preference resets restore the existing defaults, and unchanged scopes retain their React snapshot references. No new storage schema, SDK, visual changes or permissions. The native provider query itself remains noncancellable through this JS mechanism.

### Independent native inset events and visible ad lifecycle recovery (2026-12-01)
SystemInsetsPlugin deduplicates only successfully published OS inset events, not independent getInsets reads or callbacks delivered before the WebView is attached. A malformed explicit keyboard state cannot supersede a trustworthy measurement. System bar styling retains the serialized appearance queue, but a rejected legacy StatusBar colour/style command cannot prevent the native navigation icon contrast update. NativeAds defers bridge startup and retries while the gallery is hidden, cancels pending retry timers on background, and retries a rejected optional App lifecycle subscription at the next visible lifecycle event, without duplicating a pending or successful subscription. Required ad listeners, UMP admission and native Activity safeguards remain unchanged. This does not certify the unresolved Android 10–13 WebView startup failure.

### Responsive media decoding, layout acknowledgement and independent network admission (2026-12-01)
Chunked Base64 decoding rejects interior padding in the whole payload before allocation, and materialization checks row invalidation at each cooperative chunk boundary. The existing whole-file Capacitor bridge is unchanged. The layout publisher schedules a fresh measurement after successful native acknowledgement, so readiness no longer depends only on the next periodic watchdog; it never certifies the old geometry after rotation and does not immediately retry a rejection. Browser sharing distinguishes AbortError cancellation from a real chooser failure and reports the latter with existing localized copy, without opening a second chooser. An initial network snapshot rejection no longer discards the required NativeAds listeners or prevents UMP status processing: the scheduler remains unvalidated until authoritative connectivity arrives. No SDK, encryption, ad unit, permissions, or layout design changes.

### Bounded gallery reconciliation and independent consent recovery (2026-12-01)
Native album reconciliation now yields during both old-index construction and incoming row comparison; permission/index revision cancellation discards the entire obsolete result before publication. Unchanged row/album identities remain intact. Thumbnail invalidation builds its lookup without a flattened tuple array. MediaStore rows are removed from the displayed index only by their exact provider URI; a legacy absolute-path receipt no longer matches every same-named row across storage volumes, and the next authoritative scan reconciles actual removed files. Legacy filesystem/browser rows retain their existing path matching. NativeAds retains the required listeners when an initial UMP snapshot rejects, keeps consent pending unless a newer authoritative event exists, and does not enter SDK backoff. Photo protection/rename writes use null-prototype dictionaries so special property names remain ordinary durable file keys. No changes to storage schema, permissions, crypto, ad units or design.

### Scoped gallery removals and authoritative UMP form results (2026-12-01)
Confirmed gallery removals retain untouched album and item identities, avoid a state notification for an empty match, and invalidate only actual removed thumbnail IDs even for a mismatched album selection. The native index revision still advances to reject an older in-flight scan. Typed MediaStore metadata with an explicitly contradictory image/video MIME is rejected before row conversion; generic MIME and untyped rows retain the existing fallback. NativeAdsPlugin returns the complete current UMP consent receipt when the privacy form closes. The JS form uses that receipt only when no newer native consent event superseded it, avoiding a redundant native read. Older partial form replies still use the existing refresh; a failed refresh without a newer authoritative event blocks the stale grant until valid consent is available. No changes to ad units, encryption, permissions, SDK, or visual layout.

### Independent ad admission snapshots, indexed public shares and physical-device recovery policy (2026-12-01)
After required native listener registration and build identity, network and UMP snapshots proceed independently with existing single-flight and freshness guards. Both conditions still gate every load; startup assumes unvalidated connectivity, and a current event can supersede a stalled snapshot without duplicate requests. Public single-file sharing derives its chooser type from the actual validated MediaStore collection and provider MIME, not a stale caller hint. Indexed legacy absolute paths now share the readable typed public URI directly instead of staging a duplicate file; unindexed public paths and explicit decrypted Safe exports retain private staging. The experimental software compositor fallback is restricted to emulators in both startup paths; a real device retains the bounded ordinary local recovery and the explicit native retry, without forced software rendering. These changes do not establish the root cause or fix for the reproduced API29/30/33 blank renderer.

### Superseded consent reads and malformed empty media receipts (2026-12-01)
The consent reader tracks its generation rather than a global pending flag. A newer authoritative UMP event can retire a stalled read; a subsequent visible lifecycle refresh can obtain the current decision, and obsolete completion cannot clear a newer pending read. No ad admission or backoff rules are relaxed. Native media scanning distinguishes an omitted legacy skipped-row count from an explicitly malformed count; an otherwise empty malformed receipt cannot replace the previous full-access gallery index. Existing partial-access clearing and action authorization remain unchanged. Native calls themselves are not cancellable by this change.

### Verified edited-image publication and malformed album isolation (2026-12-01)
Edited-image export now passes the exact decoded length of the compact canvas payload to the native writer. Both modern pending MediaStore publication and legacy staged publication use the existing length and SHA-256 readback verification used by Safe restore. Legacy export resolves its destination under the canonical public root. JS accepts success only with a public image destination and matching written length; a malformed payload or acknowledgement cannot trigger the existing success toast. The Android bridge contract now requires expectedBytes for saveImage; the current canvas caller supplies it through saveEditedImage. Native metadata validation rejects isolated invalid UTF-16 surrogate strings and names containing path separators, so one malformed album cannot throw during URI encoding and abort the whole scan. Valid Unicode including emoji, existing routes and album IDs remain unchanged. No new UI, storage schema, permissions, SDK, ad IDs or cryptographic format.

### Revision-scoped native ad reads and bounded image thumbnail work (2026-12-01)
Native ad status reads use revision-scoped read ownership. A newer request/consent generation permits a fresh status read without waiting for obsolete bridge completion; a stale completion cannot release the new read. Network snapshots remain physically single-flight; a newer authoritative network event can unblock admission without starting a second read while the old callback is pending. Status timers retain their existing four-check budget and schedule independently of a possibly stalled read, without duplicating reads within one revision. Ad slot cleanup is idempotent. The native UMP and validated-network admission gates, ad IDs and SDK remain unchanged. The thumbnail generator uses a separate two-permit FIFO limiter for full-resolution File image decoding, in addition to the existing two video permits. A removed or superseded queued image is checked before allocating a bitmap. Native borrowed image URLs, original media and cache ownership rules are unchanged. Already started native operations are not cancellable; unresolved Android renderer failures are not certified as fixed.

### Complete fresh source reads and restore preflight (2026-12-01)
Fresh native media reads used by a Safe move refuse zero bytes or a mismatch with known MediaStore source length. Unknown metadata size remains supported for nonempty content. Preview reads and cache behavior are unchanged; a rejected move candidate cannot be encrypted and used to authorize deletion. Safe restoration and edited image export share a compact Base64 length validator before crossing the native bridge. Native verified writer and output receipts remain required. Wallpaper paths and lazy byte fallback recognize only an explicit Boolean success and handle native rejection. No change to the Safe format, PIN, permissions, design, SDK or native advertisement configuration.

### Durable photo protection, view preference recovery and album share preflight (2026-12-01)
A transient localStorage access exception is distinct from an empty value. Photo flags retain last known maps and refuse destructive authorization while protection data cannot be read; protection/name mutations retry the relevant read and refuse overwriting unknown existing values. Focus retries unavailable flags and storage events refresh only their affected map. Listener failures are isolated with the shared store notification helper. View preference reads preserve the previous snapshot on a storage access exception and do not save over unreadable settings. Native album sharing validates every exact typed public URI before bridge admission, deduplicates identical selections in order, and keeps native per-URI access checks and the chooser size limit. No change to storage schema, SDK, permissions, crypto/PIN, ad IDs or visual design.

### Live protection admission, isolated media URL conversion and privacy refresh (2026-12-01)
Gallery deletion and Safe moves refresh the durable protection map before selecting destructive candidates and before each Android deletion batch, including when no gallery React subscriber is mounted. Equivalent refreshes preserve map identity; inaccessible protection remains fail-closed. This does not cancel an Android confirmation already launched. MediaStore row URL conversion errors are isolated per item and do not reserve a duplicate ID before successful conversion; an entirely failed conversion cannot certify an empty library. Native ad privacy-option status can recover on a later visible lifecycle event after an authoritative update supersedes an older stalled read; stale completion cannot clear current ownership. The privacy form does not create a parallel follow-up while its older read is outstanding. UMP admission, physical network single-flight and SDK configuration remain unchanged.

### Private Safe ciphertext readback and cryptographic lifecycle coverage (2026-12-01)
A native encrypted import reads back its newly written private ciphertext before committing the index; exact Base64 equality (allowing ASCII wrapping whitespace) is required, and the session is checked again after the read. Missing/truncated/altered data or a lock rolls back only the attempted import, preventing the caller from authorizing original deletion. Blob-form readback uses FileReader for legacy WebViews. Preview validates the indexed byte length and rejects size-substituted descriptors. Added an integration suite using real WebCrypto AES-GCM/PBKDF2, real PIN/vault stores and simulated Capacitor disk/publication boundary, including restart, wrong PIN, PIN rotation, tampered ciphertext and incomplete publication; this is not native instrumentation or real device certification. Additional ciphertext readback costs one native read and a temporary encoded string per file; no cryptographic format, key derivation, SDK, permissions or design change.

### Bounded Safe import admission, consent suspension and language recovery (2026-12-01)
Safe batch imports validate all source sizes before reading plaintext, provision the directory once per import rather than per encrypted file, and recheck free disk bytes before subsequent files. Insufficient capacity rolls back only attempted ciphertext; all existing write/readback and session checks remain. Empty imports are no-ops. A legacy privacy-form receipt now suspends stale ad admission while awaiting a complete native consent snapshot, unless a newer authoritative event already settled the decision. No changes to native UMP, network gates, ad units or SDK. Language startup distinguishes an unreadable preference from a first launch, avoids overwriting saved choices with auto-detection on read failure, preserves the current session language on failed storage events, and isolates notification errors. Layout remains LTR and all existing translations remain unchanged.

### Verified private share staging, durable flag mutations and inset listener recovery (2026-12-01)
Private share staging verifies saved bytes with SHA-256 and streaming readback before granting access; legacy source copies additionally require the known source length. Empty or incomplete staged copies are discarded without affecting other shares. Explicit malformed/empty Base64 share requests are rejected before the native bridge, not silently redirected to a path. Photo protection mutations refresh durable maps before merging; malformed top-level protection storage is treated as unavailable (fail-closed), preserving stored bytes and last known snapshot instead of authorizing deletion. The existing corruption test asserts this stricter safety contract; legacy aliases and name sanitization are unchanged. Explicit viewport refresh can reattach a failed native inset listener as well as recompute measured geometry, preserving single-flight snapshots. No SDK, storage schema, permissions, ad units, PIN or visual design change. Share staging adds one bounded native read; existing 24-hour cache expiry is unchanged.

### Safe session-aware media processing and uncertain scan results (2026-12-01)
A fresh public-source read for a Safe move receives the operation's session guard and checks it before starting the native read, after the bridge callback and between decoding chunks. Shared preview reads do not inherit a caller-specific cancellation. Known disk capacity is checked before reading the full public source, in addition to the existing import checks. Real AES-GCM helpers check session/index validity before and after crypto and during bounded Base64 encoding/decoding; if a native decrypt finishes after cancellation its temporary plaintext buffer is cleared. Already running native reads and SubtleCrypto operations cannot be interrupted. No file/key format changes. A scan containing damaged provider rows but no accepted media no longer certifies an empty library merely because some unsupported rows were valid; genuine unsupported-only scans remain empty, usable photos still appear when some rows fail. The existing empty-result test now enforces the stricter preservation rule.

### Actual ciphertext capacity, protected restore encoding and failed ad startup generation (2026-12-01)
Safe capacity preflight reserves the UTF-8 Base64 representation of AES-GCM ciphertext (4*ceil((plaintext+16)/3)), plus the existing per-file and metadata reserve. It rejects unsafe arithmetic; unknown capacity still relies on verified write/rollback. An empty persisted index is corruption rather than a new Safe; only an absent key permits initial setup. Restore FileReader checks the active session before reading, on progress and before returning encoded plaintext, aborting a pending read when the guard detects cancellation. Native publications already admitted are not cancellable. Ad initialization retires the listener generation before cleaning up failed registrations; stale consent/load callbacks cannot revive a failed attempt, and consent/network admission returns to unconfirmed. Existing UMP and ad unit selection remain unchanged. No schema, permissions, SDK or design change.

### Durable layout updates, published album metrics and ad startup cleanup (2026-12-01)
Grid layout and sorting mutations merge against one fresh durable snapshot, including when no subscriber was mounted. Failed reads leave cached choices intact and prevent writes; same-value scopes retain their object identity, and listeners are isolated. A focus event retries failed storage access. Published immutable album item arrays reuse their aggregate date/size metrics through a weak-key cache, avoiding repeated full-library traversal on sorting changes and unchanged rescans; new arrays recompute metrics. Native album share preflight rejects an explicit photo/video MIME conflicting with selected typed URI collections, while native URI authorization and chooser type derivation remain mandatory. Native ad startup requires Boolean build identity and retires all failed listener callbacks; per-handle cleanup acknowledgements no longer block a subsequent initialization. An unresolved native removal may retain an inert listener until process restart, but cannot affect current consent or creative state. UMP admission, ad IDs, SDK, crypto, permissions and design remain unchanged.

### Safe plaintext buffer retirement, MediaStore aliases and ad startup display admission (2026-12-02)
Safe import clears its owned read buffer after encryption, on rejection or cancellation, before native ciphertext publication. Decrypted preview copies into the authorized Blob and clears the extra buffer even after a size/session failure. This is best-effort JS buffer retirement, not a guarantee of erasing internal WebView/crypto copies or the original File. Index validation during chunked decrypt reuses the result while the immutable folders array is unchanged and reevaluates on replacement. Native scan deduplicates typed and Files collection aliases of the same volume/row ID without rewriting the first accepted URI; different volumes remain separate. Native ad creative callbacks cannot admit display before verified initialization, and placement also requires started; existing cache recovery and UMP admission remain unchanged. Wallpaper direct and fallback byte paths reject malformed/empty Base64 before native decoding. No schema, SDK, crypto format, ad IDs, permissions or design changes.

### Persistent MediaStore alias protection and authoritative ad failure recovery (2026-12-02)
The validated public MediaStore row-key helper supplies a single volume-scoped identity for scan alias deduplication, persisted protection/name metadata and album share preflight. Existing versioned IDs and native:<URI> typed flag keys resolve to the Files-row key. Read aliases are added in memory without rewriting stored data; explicit flag/name mutations clear only matching aliases. Existing canonical name overrides take precedence; when no canonical override exists the first stored alias is retained. Actual media URIs, permission checks, destructive native requests and exact deletion confirmations are unchanged. Album sharing rejects conflicting image/video aliases for the same row, preserving exact duplicates' deduplication and distinct volumes. Malformed native adFailed events now reconcile authoritative native status without throwing or scheduling a speculative duplicate request; callbacks before initialization are ignored. No SDK, PIN, encryption, visual design or permission change.

### Typed fallback admission, damaged flag entries and native ad acknowledgement recovery (2026-12-02)
Native scanning rejects extension-derived media kinds that contradict a typed MediaStore collection before reserving the deduplication key. A valid later alias remains eligible; a wholly invalid response preserves the full-access previous snapshot as unavailable. Individual malformed protection values now fail closed without rewriting persisted flags; explicit legacy false is still treated as unprotected. Invalid ad load acknowledgements retain the outstanding request and reconcile authoritative native status under the existing bounded status budget, rather than assuming the SDK did not start. Gallery sorting computes each key once and explicitly preserves tie order without mutating published rows; it uses a temporary O(n) decorated array instead of repeated comparison-time allocations. Native permissions, deletion confirmations, UMP, SDK, ad IDs, encryption format and design unchanged.

### Durable name and layout document integrity (2026-12-02)
Malformed persisted photo-name maps (including invalid individual values) no longer authorize replacing saved overrides with an empty or partially filtered map. The last valid snapshot remains available and explicit writes retry the durable read. Layout preferences likewise distinguish an absent document from invalid JSON, empty persisted strings or non-object roots, retain both last known scopes and reject mutation until a valid base is readable. Existing field-level layout sanitization and protection fail-closed behavior remain unchanged. No automatic repair, storage schema, design, SDK, PIN, crypto, permissions or ad configuration changes. Two regression cases cover blocked writes and recovery.

### Unambiguous album selection, destructive alias admission and language recovery (2026-12-02)
Album resolution rejects a selected identifier when distinct objects claim it in the current snapshot, and strict object selection rejects conflicting requested references. Unrelated IDs and exact repeated references remain usable. Native deletion checks public MediaStore row identity across the entire requested set before any confirmation, rejecting multiple different URIs for one row without rewriting a URI or its receipt; distinct volumes and exact duplicates retain existing semantics. Language startup keeps a consistent provisional detected language when storage reads fail; focus retries a missed durable language read, applies the recovered choice and never writes an automatic replacement. Explicit selection clears pending recovery. Four regression cases cover these boundaries. No storage format, design, SDK, permissions, crypto or ad changes.

### Recoverable Safe startup, rejected ad callbacks and bounded duplicate work (2026-12-02)
An initial Safe storage access exception can recover during explicit password setup or verification only after reading a valid existing index. A missing index after that exception cannot authorize new key creation, and malformed metadata remains fail-closed. Recovery notifies existing observers without changing disk data or unlocking the Safe. A rejected native ad load callback now reconciles the authoritative native SDK state within the existing bounded budget rather than assuming the request ended; no duplicate speculative load, no UMP or ad unit change. Base64 decoding clears the initialized portion of its owned output buffer on cancellation or malformed later chunks (best-effort JS memory retirement, not erasure of internal copies). Gallery scanning skips conversion of already accepted provider aliases while still allowing a later healthy alias after a failed first conversion. Four new regression cases and one strengthened scan assertion. No schema, permissions, SDK, design, PIN or crypto format changes.

### Privacy form failure admission, foreground inset recovery and indexed deletion guards (2026-12-02)
A rejected UMP privacy form callback no longer retains a potentially withdrawn old grant; a newer authoritative consent event remains authoritative. Admission is suspended and the existing visible consent refresh path can recover it, with no speculative SDK load. Exhausted initial system inset retry budgets can renew on a real focus/pageshow/orientation or visible lifecycle transition; ordinary resize and scroll bursts do not renew the budget. Large gallery deletion selections index exact original paths once, reject ambiguous paths, and retain live authorization, strict object identity and protection checks before every native batch. Four regression cases cover these changes. No schema, SDK, design, PIN, crypto format, permissions or ad unit changes.

### Safe source admission, decoded media retirement and unexplained ad placement recovery (2026-12-02)
Safe move admission checks exact current authorized native rows before reading private bytes, suppresses repeated object references and rejects conflicting original URI or selection-ID records at preflight and final destructive admission. The final per-batch session and protection guards remain mandatory. Materialization retires its owned decoded Uint8Array after File snapshots the bytes or on failure, without modifying caller-owned Blob inputs. Unexplained negative ad placement acknowledgements use the existing bounded placement retry, not a fresh ad request; known hidden/outside outcomes remain valid. Three new regression cases. No storage schema, crypto, PIN, permissions, SDK, visual design or ad IDs changed.

### Legacy system theme, Safe alias admission and temporary thumbnail failures (2026-12-02)
A partially implemented modern MediaQueryList event API no longer prevents using the legacy listener; registration and cleanup errors are isolated. System theme also refreshes on focus and visible lifecycle events, without changing explicit manual themes. Safe source admission detects distinct object records sharing a public MediaStore row across typed and untyped URI aliases; exact outgoing destructive receipts and separate storage volumes remain unchanged. A failed thumbnail decode caches its fallback for 30 seconds, allowing a later tile request to retry without background timers or exceeding existing decoder/LRU bounds. Four regression cases. No schema, crypto, PIN, permissions, SDK, visual design or ad IDs changed.

### Safe PIN record admission and recoverable initial authentication (2026-12-02)
Only an absent UI PIN record denotes new setup; malformed or unreadable records cannot authorize creation of a replacement key. PIN verification validates the existing salt/hash structure and the four-digit input; the existing AES verifier remains authoritative for recovering a corrupt UI PIN when a valid encrypted index exists. Explicit password-state resolution retries a transient initial index read before choosing verification or initialization, and still fails closed for malformed or missing-after-error metadata. Legacy PIN-only setup requires the existing PIN. Four regression cases, three using real AES-GCM/PBKDF2 with simulated native storage. No encryption format, iteration count, permissions, design, or biometric changes. Native E2E is not certified by these tests; Android boot failures remain independently tracked.

### Explicit media access recovery, confirmed row cleanup and native ad geometry admission (2026-12-02)
A failed explicit Android permission-change callback now invalidates the previous authorized index and retained File cache before the next fresh query, unlike routine provider read failures. Confirmed deletion cleanup recognizes typed/untyped aliases of the same public MediaStore row on the same volume in the gallery only; native request paths and receipt validation remain exact. Live deletion batch admission rejects conflicting row objects even if their display IDs differ. Unknown negative ad load acknowledgements reconcile authoritative native state within the existing bounded budget; the legitimate AD_SLOT_TOO_SMALL result waits for new geometry rather than retrying unchanged bounds. Album share rejects unsupported runtime MIME before opening a chooser. Six regression cases. No Safe/PIN, editor, schema, design, SDK, permission policy or ad unit changes.

### Complete browser rescan admission, reconnect creative recovery and layout preference lifecycle (2026-12-02)
Browser directory walking records supported-file read failures. A partial watcher rescan does not replace the last complete gallery or revoke displayed URLs; temporary URLs are cleaned and the next ordinary watcher event can recover. Obsolete filesystem observer callbacks are ignored. A cached native ad is reconciled on actual network reconnection, retaining a valid creative or replacing an expired one only after native IDLE acknowledgement; repeated online events do not trigger duplicate reads. Layout settings refresh their durable snapshot on focus and first subscription to recover missed storage events, preserving unchanged scope references. Five regression cases. No changes to Safe/PIN, editor, SDK, permission policy, ad IDs, or visual design.

### Native conflicting row admission, preview revision cache and bridge generation recovery (2026-12-02)
Native scanning rejects mutually contradictory valid image/video aliases of one public MediaStore row, preserving healthy unrelated rows and existing URI identities. A preview read whose actual length differs from the scan metadata is returned uncached; strict fresh Safe read requirements remain unchanged. Inset listener registration handles synchronous exceptions and retires callbacks of failed registration generations, without duplicate successful subscriptions or invented measurements. Native ad expiry advances the request freshness generation even if offline, preventing an older status or placement reply from resurrecting a retired creative. Four regression cases; no schema, permission, SDK, PIN, cryptography, ad ID or design changes. The Android renderer root cause is not established by these fixes.

### Native revision conflict admission, single browser picker, unique URI grant cap and photo flag lifecycle (2026-12-02)
Native scanning excludes a public provider row when valid aliases disagree on known byte size or modification time, including contradictions hidden by a first unknown-size/unknown-time alias. Zero metadata alone is not a conflict; exact native URIs and distinct storage volumes remain unchanged. Browser directory selection is single-flight even before the picker returns; synchronous fallback input activation failures clean up the input, and optional observer cleanup cannot throw an unhandled rejection. Album share validates and deduplicates in one pass before admitting up to 1000 unique typed URI grants, rejecting conflicting rows and excess unique selections rather than truncating. Photo protection and rename maps re-read durable snapshots on focus and first subscription, keeping unchanged object identity and existing fail-closed mutation guards. Five new regression cases. No Safe/PIN, editor, storage schema, design, SDK, permissions or advertising policy changes.


### Complete initial browser scan, confirmed-grant recovery and agreed native revisions (2026-12-02)
An incomplete initial browser directory traversal is not published as a complete gallery: temporary Blob URLs are retired, the selected handle is retained, and a subsequent ordinary scan can recover. An interrupted watcher traversal keeps its existing grant only if the browser explicitly confirms read permission; revoked or unverified grants stop automatic retries. Native aliases with nonconflicting known size/mtime fill missing revision metadata on the retained row before grouping and reconciliation; exact original URI and converted URL remain unchanged, and strict fresh reads use the known size. Photo protection and rename snapshots also refresh on visible lifecycle events and pageshow, with listener cleanup and unchanged durable mutation guards. Four regression cases. No changes to Safe encryption/PIN, editor, SDK, permissions, schema, design or ad IDs. Android runtime compatibility remains separately tracked.


### Browser share exclusion, layout resume, privacy bridge recovery and deletion receipt integrity (2026-12-02)
All browser share invocations share one in-flight guard, including album and individual media actions; duplicate taps do not open a second chooser and cancellation/failure releases the guard. Durable grid preferences refresh on visible lifecycle and pageshow while preserving unrelated scope references. A synchronous native privacy-status exception releases the same pending read guard as an asynchronous failure, allowing the next settings focus to obtain authoritative UMP status. Duplicate path entries in a native deletion receipt prevent launching subsequent batches, while preserving exact unambiguous confirmations already returned by Android. Four regression cases. No changes to Safe cryptography/PIN, editor, SDK, storage schema, permission policy, ad IDs or visual design. Android renderer and release compatibility are tracked separately.


### Native Android image thumbnail path and unique selection admission (2026-12-02)
Android API29+ grid images can use the MediaStore provider's loadThumbnail on a worker thread with a 256-pixel requested size, cancellation signal, bounded JPEG payload, current media permission checks and bitmap cleanup. The bridge accepts only validated public typed image URIs. Android 7–9 or a failed provider read retain the existing original URL fallback; original media, fullscreen viewer, Safe encryption, and persistence are unchanged. The TypeScript thumbnail cache verifies bounded JPEG payloads and source generation, respects the two concurrent image permits, and reclaims owned thumbnail URLs on removal. The gallery album admission helper now counts unique typed grants against the existing 1000 limit, without truncation or contradictory aliases. A previously unreadable language preference can recover on visible lifecycle, pageshow, and first subscription without overriding a manual session choice. Five regression cases. No SDK, visual design, permission policy or ad ID changes.


### Legacy image thumbnails, bounded native workers and independent system-bar recovery (2026-12-02)
Android API24–28 can now request the legacy MediaStore MINI_KIND thumbnail only after confirming the exact external typed image row. No secondary volume, video or private URI is reinterpreted as a legacy image ID. Both legacy and API29+ paths downscale to the existing 256px JPEG contract; two native worker permits limit concurrent work across activity recreation, including providers which ignore cancellation. A 10-second JS wait retires stalled thumbnail calls without holding decoder permits or publishing late receipts. Unsupported/failed providers retain the original source fallback. Native system-bar icon appearance and optional legacy status-bar commands now have independent single-flight queues; visible resume and pageshow refresh both without waiting for the optional bridge. Failed optional advertising App lifecycle listener generations are retired and nonboolean activity events ignored. Three Vitest regressions and one Android instrumentation URI-policy case; no changes to design, SDK, Safe encryption/PIN, storage schema, permissions or ad IDs. Renderer compatibility and signed release remain separate.


### Native video poster path, exact source cache and optional logging isolation (2026-12-02)
The bounded public thumbnail worker now handles typed video URIs via MediaStore loadThumbnail on API29+ and Video.Thumbnails MINI_KIND on API24–28. The legacy path accepts only exact external typed rows, preserving separate volumes and media kinds. Shared native worker cap, JPEG bounds, permission checks and cleanup are retained; failed or unsupported video receipts fall back to the previous WebView video poster path. Thumbnail cache identity also includes exact native URI. The timeout regression test waits for both admitted bridge calls before advancing its fake deadline, retaining assertions for permit release and late-result rejection. Optional native ad logcat failures no longer interrupt consent transitions or subscriber updates. Four new Vitest cases and one Android URI policy test; no changes to design, SDK, Safe cryptography/PIN, permissions or ad IDs. This package is awaiting CI.


### Thumbnail import scheduling and source-aware tile lifecycle (2026-12-02)
The thumbnail module reuses the existing lightweight native-vault proxy via a static import, removing dynamic import scheduling while decoder permits are held. The timeout regression retains the initial two-call cap, bounded timers, third-call release and late-receipt assertions. LazyThumb is now a separate component with the existing visual markup, a shared source revision key and a one-shot fallback for absent or rejecting IntersectionObserver; the old source is not displayed during a same-ID revision change. Failed or detached system-theme listener generations cannot override a manual theme, and pageshow refreshes system appearance and UMP settings availability. Five additional Vitest cases. No SDK, permission policy, encryption, ad ID, storage or visual design changes. Full CI pending; prior timeout regression was still failing.


### Streamed wallpaper decode, album preview reuse and public restore MIME admission (2026-12-02)
Photo album overview covers now reuse LazyThumb and the existing bounded source-aware thumbnail cache without changing the grid or video icons. An unavailable visibility observer preserves the previous lazy original image rather than eagerly decoding every cover; a failed or evicted poster can recover its original. Wallpaper decoding opens separate bounds and sampled pixel streams for content URIs, local files and base64, avoiding a whole compressed byte-array allocation. The bounded power-of-two sampling policy is JVM-testable; native and JS single-flight guards prevent concurrent wallpaper operations, including the fallback sequence, and recycle the resulting bitmap. Public restore validates and normalizes photo/video MIME before writing and accepts only the matching collection receipt; invalid metadata cannot authorize removing the encrypted original. Four Vitest and two JVM test cases. No change to cryptography, storage schema, SDK, permissions, visual design or ad IDs. New package awaiting CI.


### Bounded browser thumbnail work, recoverable system theme and legacy media indexing (2026-12-02)
The WebView bitmap decoder has an 8s UI deadline and retains at most two physical createImageBitmap jobs until settlement; late results are closed, and unavailable slots fall back to the legacy image decoder. OffscreenCanvas encoding has a 4s deadline with two physical slots and a normal canvas fallback; synchronous canvas/image source exceptions clear their timers. System theme obtains a missing color-scheme query on actual foreground lifecycle refresh, without duplicate subscriptions or post-cleanup updates. API24–28 restore and edited export register verified committed files using MediaScannerConnection instead of a file URI broadcast; indexing is asynchronous and a scanner exception does not misreport a durable write as failed. Three additional Vitest cases, pending CI. No changes to SDK, permission policy, Safe encryption, storage format, visual design or ad IDs.


### Bounded HTML canvas callback and read-only bridge recovery (2026-12-03)
Bitmap decode starts directly inside the existing limiter with synchronous-throw cleanup. The rescan regression waits for actual decoder admission, retaining late-result and resource cleanup assertions. HTML canvas toBlob retains at most two physical callbacks until settlement, with a bounded small PNG fallback and idempotent release. Insets reads use a five-second logical deadline and two physical read slots; the existing single-flight scheduler can recover a lost callback, ignoring timed-out results and preserving trusted geometry. This helper is limited to read-only calls, not commands with side effects. Native ad slot pageshow restores the existing foreground/consent workflow and detaches on unmount. Five additional Vitest cases; previous/new package pending full CI. No SDK, permission, cryptographic, storage, design or ad unit changes.


### Bounded complete native media reads and recoverable ad status (2026-12-03)
Native media materialization admits at most two simultaneous read/decode operations, with FIFO handoff and permission/Safe-session revalidation at admission. Fresh reads remain independent from preview cache; known expected size is checked before allocating a full decoded buffer or constructing a mismatched Blob File, in addition to the existing exact post-read validation. This reduces avoidable peak memory but is not a streaming native bridge. Read-only UMP, network and privacy snapshots share the existing bounded snapshot pattern (five-second deadline and two physical outstanding reads per type); direct admission preserves synchronous bridge behavior and late replies cannot settle retired reads. Consent must remain authoritative and no ad or form command is retried on timeout. Five new Vitest cases. Pending CI; no storage format, cryptography, SDK, permission, design or ad unit changes.


### Serialized verified public media writes and wallpaper completion (2026-12-03)
Restore and edited export share a JS and process-wide native single-flight guard; overlapping writes fail before public publication, avoiding competing full-size base64 operations. The common worker keeps the existing verified MediaStore/legacy publication, digest/length checks, scan registration and exact receipt. It releases its guard before the bridge acknowledgement, including worker startup failure. No timed-out write is automatically retried. Legacy receipts now require a directory and file below the external volume root, preserving Android and OEM volume aliases; edited image MIME is normalized and validated. Wallpaper recycling and guard release precede success/failure acknowledgement so immediate fallback cannot race the previous worker. Three new Vitest cases; pending CI. No permissions, SDK, Safe format, crypto, visual design or ad IDs changed.


### Chunked Blob materialization and recoverable native subscriptions (2026-12-03)
Native File reads retain two physical read/decode slots and a 16-entry FIFO wait queue with a 60-second admission deadline. Expired waits do not start native I/O; active calls remain physically bounded until settlement. Base64 materialization uses validated bounded byte chunks snapshotted into Blobs and immediately clears mutable arrays, avoiding the previous whole-file decoded JS array before File construction. Exact expected length, permission/Safe guards and cache restrictions remain; no plaintext disk staging or change to the encrypted format. Capacitor still returns complete base64 and browser Blob backing memory is implementation-dependent. SystemInsets and optional App lifecycle listeners recover lost registration acknowledgements using a shared five-second deadline, two outstanding registration cap, retired callback guards and late-handle-specific removal; retries happen on actual lifecycle/window events. Seven new Vitest cases, pending CI. No SDK, permissions, crypto, storage schema, ad units or visual design changes.


### Active media read deadline, initial language recovery and verified share length (2026-12-03)
Native materialization starts a size-aware 120–600 second logical deadline only at admission, rejects waiting callers on deadline and guards every later decode/cache/return against expiry. Physical permits remain held until actual settlement; the existing bounded waiting queue is unchanged, avoiding parallel unbounded reads after a lost callback. The full Capacitor base64 response remains a limitation. Initial language recovery completes first-launch detection only after storage becomes readable, preserves a genuinely saved language and retains LTR layout. Explicit decoded share carries the exact positive byte length through the native bridge into the existing digest-verified private staging; mismatch discards only the new temporary copy, and invalid explicit data cannot fall back to a source path. Two new Vitest cases, one strengthened test and one Android instrumentation regression, pending CI. No SDK, permission, encrypted format, visual design or ad changes.


### Weighted native media admission, recoverable index reads and deferred language persistence (2026-12-03)
Native File materialization uses a two-unit FIFO budget: unknown-sized or >=32 MiB sources reserve both units until physical settlement; small sources reserve one. Queue capacity and 60-second waiting deadline remain. A waiting large read cannot be bypassed by newer small reads, and expiration can admit a smaller waiter. The explicit Android media access generation also guards cached and active reads during reselect, so late reads cannot return or cache bytes from a retired access generation. Read-only permission and MediaStore index snapshots have bounded outstanding calls (two per type) and logical deadlines (5s / 120s); a lost callback no longer keeps the gallery scanning indefinitely, and late rows cannot republish. Permission dialogs and destructive operations are never automatically retried. A failed language write retains the in-session choice and retries on lifecycle recovery, while a newer external storage event supersedes it; LTR remains unchanged. Seven new Vitest regressions. Full base64 bridge and complete File remain limitations; no SDK, permission, encryption, storage schema, visual design or ad ID changes. Pending CI.


### Bounded required ad startup and native share ownership (2026-12-03)
Required NativeAds listener registrations have a five-second logical deadline and at most two outstanding acknowledgements per event. Failed startup retires the entire generation and late handles remove their original subscriptions. Read-only build identity and creative status use bounded snapshots with the existing revision, consent, foreground and layout guards. Load and form commands are not timed out or replayed. Three lifecycle regressions. Single media and album shares share a process-wide native ticket until chooser launch or failure, check original Activity ownership, reject duplicate native row aliases, and release before bridge acknowledgement. Failed private copies are discarded; successful copies retain the existing cache lifecycle. CI pending. No ad IDs, UMP rules, SDK, crypto, storage schema, permissions or design changes.


### Foreground-scoped ad status and access-scoped media bytes (2026-12-03)
Build 320 exposed a real race: a creative status result could arrive after background/foreground transition and overwrite the current state. A separate visibility revision retires reads on background, hidden document and last slot unmount, allows fresh bounded reads on return, and prevents an older lease from clearing a newer one. The existing failed test is unchanged; a rapid transition regression is added. Explicit media reselect now releases retained native File cache bytes even for unchanged full grants; pending preview reads are keyed by access generation so a newer grant never coalesces with retired work. Safe restore encoding uses aligned 3 MiB Blob slices and validates each encoded length before joining; session checks and failure cleanup are preserved. It removes a full-media data URL allocation, not the final base64 bridge or encrypted storage format. Four new Vitest regressions. No SDK, crypto, permission policy, ad IDs or design changes. Pending CI.


### Native chunk transport for large source media (2026-12-03)
Capacitor Filesystem 8 supports readFileInChunks (documented since 7.1). Large (>=32 MiB) and unknown-size native materializations now select a single native chunk stream when supported, 768 KiB per callback, independently decoded into Blob snapshots and mutable byte arrays cleared. EOF is the explicit empty chunk, not registration acknowledgement. Fresh known sizes are checked throughout and at EOF; empty Safe moves remain rejected. A logical timeout discards collected Blob references and drains late chunks without decoding while keeping the physical admission permit until EOF/error. No retry using full read after partial failure. The small-file and unavailable-method path remains existing behavior. The native producer's callback queue is not explicitly backpressured; whole-file Blob, AES-GCM buffer and restore/export base64 are still required by existing contracts. Seven new Vitest regressions, native runtime not yet confirmed. No crypto/format/SDK/permission/ads/design changes.


### Nonblocking public delete receipts and window-scoped native snapshots (2026-12-03)
Android 11+ positive deletion dialog results are verified off the Activity thread using copied selection/receipt lists. Pending-call ownership stays live through verification, duplicate system callbacks are ignored, cancellation does not query the provider, and a destroyed Activity cannot publish the old result. Only existing MediaStore absence policy authorizes a confirmed deletion; no additional delete request or automatic replay. Native preflight rejects typed/Files aliases of the same external-volume row before any deletion, complementing JS cross-batch validation. Insets reads begun before orientation change or document hide cannot overwrite the newer window; last trusted geometry remains until a new native snapshot. Free-space read-only calls have a 5s logical deadline and a two-outstanding cap, returning unknown rather than fabricated capacity; no destructive or write timeout. Three new Vitest cases and one native instrumentation regression. CI pending. No SDK, encryption, storage format, permission policy, UMP or design changes.


### Recoverable theme listeners, foreground UMP reads and complete album sharing (2026-12-03)
System theme recovery distinguishes an unavailable event subscription from a successfully attached one. A failed modern/legacy registration retries on the next existing lifecycle refresh; old callbacks remain retired and successful listeners are not duplicated. Read-only UMP consent snapshots use a lease keyed by both consent and gallery visibility revisions, rejecting stale grants after a background transition and allowing current snapshots under the existing two-outstanding physical cap. Actual privacy-form commands and authoritative UMP events remain unchanged. Full album sharing checks the entire visible album against the current authorized set, refusing missing, added, ambiguous or replaced rows instead of silently sharing a subset or unseen media; selected-file sharing remains unchanged. Three Vitest regressions, pending CI. No visual design, permissions, SDK, storage schema, crypto, ad IDs or UMP policy changes.


### Recoverable hardware Back listener and foreground network leases (2026-12-03)
The central hardware Back handler now uses the existing bounded recoverable native registration. Lost acknowledgements retire old callbacks after 5 seconds; at most two physical pending registrations, late handles removed individually. Focus/pageshow/visible and handler registration may recover a failed subscription without polling or duplicating an acknowledged listener. Overlay priority, browser Escape and normal history/exit semantics are unchanged. NativeAds network snapshots coalesce within the same visible generation even after a native network event, but a newer visible generation may retire a pending snapshot within the existing two-physical-read cap. Lease ownership and visibility revisions guard both publication and final cleanup so an old online reply cannot admit a load or release the current read. Authoritative native network events still supersede reads; UMP and build admission unchanged. Two new Vitest cases, pending CI. No SDK, permissions, encryption, storage format, ad IDs or design changes.


### Android 10 asynchronous deletion continuation and native lifecycle cleanup (2026-12-03)
Android 10 positive per-item deletion consent now starts a single worker for the approved URI only. It verifies removal using the existing conservative absence policy and returns to the Activity thread for receipt bookkeeping and the next prompt. The pending call and verifying flag prevent a new deletion or duplicate result from overtaking the current worker. Activity destruction retires the result; no next prompt is sent after cancellation, failed deletion or destroyed ownership. Android10DeleteContinuation pure JVM policy covers approval, confirmed deletion and selection bounds. SystemInsets detaches its observed WebView listener on destruction, ignores stale posts and does not let a bridge exception escape Android layout dispatch. Native connectivity events are serialized on the main handler, check original callback identity and retry an unsuccessful registration on resume; no UMP, SDK admission or network permission policy changes. Existing UI, crypto and storage format unchanged. New package pending CI.


### Isolated Android 17 runtime delivery and foreground first-route retry (2026-12-03)
The temporary API37/AGP9.2/Gradle9.4.1 build now preserves the exact app and instrumentation APK pair with SHA256 and aapt2 target-SDK assertion (37). A separate dependent CI job installs the official android-37.0 Google APIs x86_64 image, asserts the running device API, verifies both hashes and runs the existing instrumentation plus real screenshot/navigation smoke without rebuilding or weakening tests. Compile and runtime have separate concurrency groups so a later push cannot cancel an already-running target37 emulator. Existing manual production-SDK matrix uses the published 37.0 SDK identifier for API37. Production SDK36, min24, signing policy and other matrix cells unchanged. The existing one-time first-route retry is deferred to visibility/pageshow if the first deadline occurred in the background, retires permanently when actual route/privacy/recovery is seen, and removes callbacks on unmount. Two targeted Vitest cases. This is a functional CI integration and bounded retry, not proof of the Android 10–13 blank-screen cause or Android 17 compatibility until runtime passes.


### Privacy settings snapshot ownership and conservative deletion verification (2026-12-03)
Privacy requirement reads are now scoped to the Settings visibility generation and subscription lifetime as well as the authoritative UMP revision. A hidden or retired Settings screen cannot apply a delayed privacy snapshot; current visible reads recover within the existing bounded native read cap. Native privacy form admission is additionally guarded by the exact PluginCall identity so duplicate calls or callbacks cannot release a later form; destroyed Activity callbacks do not apply UMP state. This does not replay forms, change UMP permission, ad units or consent policy. MediaStore absence verification now catches errors from both initial permission inspection and provider access, treating unavailable access as unknown/present and preserving the pending deletion worker's ability to return conservative receipts. One new Vitest regression covering background and unmount privacy snapshots; CI pending. Production SDK, storage schema, encryption, design and permissions unchanged.


### Resolved deletion targets and optional UMP startup isolation (2026-12-03)
Before any destructive operation, native deletion resolves the entire batch to typed public MediaStore URIs or admitted legacy public paths. Canonical target keys reject multiple input spellings resolving to the same volume/row or canonical unindexed file, while distinct volumes remain separate. The original input paths are retained for receipts; invalid targets fail closed and legacy files are revalidated immediately before deletion. This is per native batch; it does not equate different volume identifiers or provide a filesystem transaction. One instrumentation policy regression covers typed/raw aliases, canonical legacy aliases and private-path refusal. Optional UMP startup catches synchronous runtime failures; only failures before handing control to UMP can release the admission guard for a later request, never uncertain submitted consent flows. Stale Activity callbacks cannot launch or resolve the consent form. UMP authority, debug-only fallback and ad units unchanged. No production SDK, permissions, encryption, design or storage schema changes. New package pending CI.
