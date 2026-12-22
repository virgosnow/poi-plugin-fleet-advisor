# Fleet Advisor 1.1 — MCP Agent Reference

Package: `poi-plugin-fleet-advisor`. Tool namespace: `fleet_advisor_`. Product version, MCP protocol version and contract version are independent identifiers.

Use this reference to query the account, evaluate and recommend fleets using read-only tools. The sections below define the current transport, constraints, result semantics and recovery workflow. The complete tool catalog is generated from runtime definitions. Game names and game-facing output may be localized; tool instructions and parameter definitions are in English.

## Connection

Connect to the running poi plugin using **Streamable HTTP**. The default URL is `http://127.0.0.1:47615/mcp`. The player must enable MCP in plugin settings and allow poi to observe game data first. If the player changes the port, use the URL displayed in settings; port conflicts fail explicitly rather than selecting another port.

Only the HTTP URL is required. No authentication header, access token, separately installed Node.js runtime or stdio adapter is needed by the client. The service listens only on `127.0.0.1`, validates Host and rejects browser requests carrying Origin. Disabling MCP stops the service. The only service endpoint is `/mcp`; clients must use Streamable HTTP. A container, remote host or cloud agent cannot use its own loopback address to reach the player's computer.

## API reference

### Transport and protocol

Implementation reference: [MCP Streamable HTTP specification](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/docs/specification/2026-07-28/basic/transports/streamable-http.mdx). Default protocol: `2026-07-28`; negotiated compatibility: `2025-03-26`, `2025-06-18`, `2025-11-25`.

Use stateless POST requests containing one JSON-RPC 2.0 message each. Responses are JSON; accepted notifications return HTTP 202. GET/DELETE return 405. No protocol sessions, GET/SSE stream or JSON-RPC batches are provided.

The following are protocol headers sent by the client implementation. Players do not need to configure them manually. No Authorization header or access token is required.

```http
Content-Type: application/json
Accept: application/json, text/event-stream
MCP-Protocol-Version: 2026-07-28
```

Call `initialize`, send `notifications/initialized`, then use `tools/list` and `tools/call`. Allow several minutes for long recommendation requests. All exposed tools are read-only.

### Common input semantics

- `snapshotId`: UUID from `fleet_advisor_create_snapshot`. Immutable capture, sliding 15-minute TTL, at most five retained snapshots. Does not force a game refresh. Capture a new snapshot after account changes. `capturedAt` is capture time, not a claimed last game response timestamp.
- Ship/equipment IDs are **owned instance IDs**, never catalog/master IDs. Query results label catalog IDs `masterId`.
- `fleet`: 1-based fleet number. Expedition recommendation/equipment fitting targets fleets 2–4. Only normal fleets of up to six ships are supported.
- `scheme`: an inline candidate. Required for equipment fitting and fleet evaluation; optional-source evaluations use the observed fleet when absent. Its `fleet` must match any supplied fleet argument.
- Game presets contain hull membership, not historical equipment. Unsynchronized or missing presets remain unknown.
- The saved `excludeHeavyDamage` setting retains its existing name for compatibility and excludes both moderate and heavy damage (HP at or below 50%) from automatic selection. Diagnostics distinguish `moderateDamage` and `heavyDamage`.
- Result, calculation, local quest data and log caches share one disk limit. Recommendations can populate local computation caches.
- Queries/recommendations/evaluations are read-only. The service has no tool to launch a sortie, dispatch an expedition, fight or buy resources.

#### Complete fleet scheme

```json
{
  "fleet": 2,
  "ships": [
    {"id": 1234, "slots": [20101, 20102, -1], "ex": 20103},
    {"id": 5678}
  ]
}
```

`ships` is the complete target fleet, in order. Items may be positive ship instance IDs, ship names, or objects with `id` / `name`. An equipment spec may be a positive instance ID, `-1`, `null`, `"empty"`, an equipment name, or `{"name":"…","star":4,"alv":7}`. Prefer exact IDs for reproducibility. Optional scheme metadata: `name`, `format`, `note`.

Omitting `slots` keeps the observed normal equipment. Providing `slots` defines the entire normal loadout: omitted trailing slots are emptied. Maximum five normal slots; their indices are **0–4**. `ex` is the already-open expansion slot; omit it to keep its item. `-1` / `null` / `"empty"` empties a slot. Recommendations may use equipment currently worn by another ship; no MCP tool applies changes.

#### Manual constraints

`fixedShipIds` requires those hulls to be included; it does not specify positions. `excludedShipIds` prevents inclusion. They cannot overlap. Automatic filters come from the independent sortie, practice and expedition settings; manual hulls override soft filters, while actual availability and legal equipment allocation are still checked. `planningOnly` means the result is not currently executable merely because recommendation succeeded.

`heldSlots` is a position-indexed array of up to six entries. Preserve holes with `null`. A row has `id`, optional `pin`, `slots` (up to five instance IDs / `-1` / `null`), `ex`, and `keep`. `pin:true` retains the hull in this position. `keep` keys are `"0"`–`"4"` or `"ex"`, with value `true`; these also retain the hull/position. A retained value `-1` deliberately leaves that slot empty. Retained equipment must exist, be equippable, and must not be claimed twice. Rows without pin/keep are not manual constraints.

```json
{
  "heldSlots": [
    {"id": 1234, "pin": true, "slots": [20101, null, null], "keep": {"0": true}},
    null,
    {"id": 5678, "pin": true}
  ]
}
```

Full recommendation may add other hulls. Equipment-only recommendation keeps exactly the supplied hulls and order. Both refit unlocked equipment from empty, so currently worn transport equipment does not bias sortie fitting. Final results are checked against manual constraints; invalid constraints are errors, never silently ignored.

#### Numeric conditions and paging

`evaluate_fleet.conditions` supports `enemyAirPower` (nonnegative integer), and `los:{coefficient:1..4,minimum?:number,maximum?:number}`. Bounds are nonnegative, minimum must not exceed maximum. For actual map routing, use `evaluate_normal_route`: node coefficients/thresholds come from that map. Current-fleet display coefficient 4 is not a substitute for a route's coefficient.

`query_ships` and `query_equipment`: default `limit=50` (1–100), `sort=instanceId`, `order=asc`. Ties break by instanceId ascending; unknown values sort last. Optional `fields` always retains `instanceId` and `name`; unavailable projected values are null. When using `nextCursor`, keep the same snapshot, filters, sort, order and fields. All sort/field allowlists are in the generated tables below. Equipment inventory lists individual instances; `query_equipment_options` instead groups legal replacements by master ID + improvement + proficiency.

#### Battle event polling

Call `fleet_advisor_query_battle_events` without `snapshotId`. With no `cursor`, `items` contains the latest `limit` events (default 20, maximum 100), oldest first. Pass `nextCursor` as `cursor` to read newer events. Continue while `hasMore` is true, then keep the cursor for the next poll. There is no push stream.

Only a verified game session with MCP enabled records events. The last 5,000 summaries stay in a memory-only ring buffer without raw game data. Disabling MCP, restarting or logging in again clears it. `observationErrors` counts recording failures in the current stream (null when unavailable). An increase means events may be missing even when `gap` is null. Previously recorded summaries remain readable, and the next observation starts with fresh battle context. `gap` is normally `null`. A previous session's cursor returns the latest page of the new session with `session_reset`; a cursor behind retained history resumes at the oldest available event with `history_truncated`.

Each event has `seq`, `observedAt` (ISO observation time, not animation time), `type` (`sortie_start`, `node`, `day`, `night`, `result`, `return`), `mode` (`sortie` or `practice`), `runId`, `fleet`, `area`, numeric `node` and `partial`. Optional fields include `battleType`, `combined`, `rank`, `mvp` (1-based), `escortMvp`, `dropShipId` and `damage` (simulated by poi).

### Output map

All successful tool calls return data in MCP `result.structuredContent`; `content` also supplies JSON text. Large ship/equipment pages use a compact text summary to avoid duplicating a large structured payload; text-only clients should request small `limit` and `fields`.

| Tool suffix | Important result fields |
| --- | --- |
| `get_status` | dataReady, mcpEnabled, activeJobId, recommendationFilters, capabilities, mcpHttp |
| `get_contract` | version=2, schemeSchema, semantics, workflow and limits |
| `create_snapshot` | snapshotId, capturedAt, expiresAt, shipCount, equipmentCount, fleets, resources |
| `query_battle_events` | status (`recording`, `not_ready` or `disabled`), items, nextCursor, hasMore, gap, truncated (boolean), observationErrors |
| `query_battle_history` | status, items with nodes, outcome and forecast, total, offset, nextOffset, matched, eligible, calibration |
| `query_saury_history` | status, area, total, points, field |
| `query_quests` | status, complete, items with id, code, category, period, state, progressFlag, goals, goalDetails, fleetRequirements, otherRequirements, rewards, selectRewards and rewardDetails |
| `evaluate_quest_fleet` | scheme, met, items with code, category, composition status, checks and fleetRequirements |
| `query_useitems` | snapshotId, synced, total, items (catalog id, game name, count), nextCursor; null count means unknown. Without ids, lists observed entries; explicit ids include zero-count items when inventory is available. Does not include resources stored separately by poi. |
| `query_fleets` | items: number, exists, ids, state, mission, remaining/returnAt, composition, totals, signals, issues, unknown |
| `query_fleet_presets` | synced, items: id, name, ids |
| `query_practice_opponents` | known, listUpdatedAt, opponents with opponentIndex, rank, fleetUpdatedAt, ships (masterId, name, level) |
| `recommend_practice_fleet` / `simulate_practice_combat` | scheme, opponentIndex, ownFormation, forecast, experience, training (samples, winRate, saRate, flagshipId, flagshipMvpRate, flagshipExpectedXp) |
| `query_fleet_status` | source, heading, scheme, ships (equipment, aircraft, stats, badges), metrics, speed, expedition, bonusPercent, warnings; candidate statsSource labels observed raw stats |
| `query_ships` / `query_equipment` | snapshotId, total, items, nextCursor |
| `query_equipment_options` | shipId, slot, currentItemId, items: instanceId/id, masterId, count, category, stars/improvement, proficiency, current, statsText; use another owned instance when equipping multiple copies |
| `evaluate_fleet` | valid, supportedChecks, unsupportedChecks, metrics, donorShipIds, reason when invalid |
| `query_expeditions` | missions: requirements, rewards, minutes, unlocked, completion, status, unlocks, income reference |
| `evaluate_expedition` | eligible, checks, greatSuccess, fleetBusy, ships, income, optional support and supportForecast |
| `recommend_expedition_fleet` | recommendations, optional closestRecommendation, goals.success, goals.great, selectionFilters, search; each candidate has scheme, evaluation, income |
| `recommend_expedition_equipment` | scheme, evaluation, warnings, drumTarget, income |
| `query_normal_maps` | maps: area, Boss/terminal nodes, branch catalog, source and static airControl |
| `query_normal_map` | routes, selectedRoute, progress, profile.mapPreview (nodes/enemies/edges), threat |
| `evaluate_normal_route` | verdict, probability, pointAssessments, selectedRoute, planning.chance, planning.losRequirements, arrival, fleetSummary.air (route losses), fleetSummary.los (node thresholds/current values) |
| `recommend_normal_fleet` | selectedRouteKey, routeResults (including notFound), recommendations (scheme, routeKey, selectedPath, pathChance, scores, route, donorShipIds, combat, rates, optional landBases), selectionFilters, airGoalSummary, search |
| `query_land_bases` | status, baseAreaId, maxSortieSquadrons, bases with rid, mode, slots, range, reading.sortieAirPower and reading.defense |
| `recommend_land_bases` | status, scheme, routeKey, landBases, combat, rates, warnings, incomplete |
| `simulate_normal_combat` | scheme, routeKey, landBases, combat (status, samples, diagnostics, balance, reasons), rates |
| `recommend_normal_equipment` | scheme, variants, selectedPath, pathChance, evaluation (same selected-route metrics as evaluate_normal_route) |

Mechanism badges retain their structured numeric fields and multiline detail: combat speed, opening air/torpedo/ASW, anti-air, day/night attacks, night CI, contact, ground and ship-specific special attacks, smoke/illumination, and expedition morale/drums/income where applicable. No tag means its detector did not establish eligibility, not that the ship can never activate it. For candidate status, raw ship attributes/plane counts remain observed values; `metrics` and mechanisms evaluate before/after equipment changes explicitly.

Normal search uses route requirements and a combat score; default `airGoal=superiority`. On known Boss routes containing air raids, the default can trade raid superiority for parity while considering friendly spotting, enemy special-attack capability and combat equipment; the reported full-route air result remains the actual estimate. Explicit supremacy remains prioritized. `routeKey` narrows search to a non-adaptive route. Without it, the current or requested phase's curated routes are searched first; an adaptive search follows if all fail or the best measured ordinary Boss S rate is under 20% per departure without a quest or forced supremacy. Adaptive routes cannot be requested directly, but a returned adaptive result can be evaluated. Without explicit phase, map preview/evaluation uses observed progress (phase 1 planning if unknown); the route catalog can include other phases. A route key itself identifies its phase.

`query_normal_map` retains all individual guide keys. An optional `groupKey` identifies nearby variants of one play style. A default search shares work across those variants and reports one concrete guide per group (or a group failure); `routeResults[].recommendationIndex` points to the actual winning scheme. To request a specific variant, use its exact `key` as `routeKey`. A group is not a merged set of random branches and does not have its own arrival probability.

Arrival excludes retreat/battle outcomes. `arrival` describes selected/merged route or overall Boss arrival according to the strategy; do not add probabilities from different recommended fleets. `fleetSummary.air.reference/estimate` contains selected-route per-node thresholds and aircraft-loss estimates. The map catalog field `airControl` contains static reference information; use route evaluation for loss-adjusted results. LoS gates may have different coefficients: read `planning.losRequirements` / `fleetSummary.los`, not just coefficient 4. Missing data remains unknown. Search is bounded; `notFound` does not prove a solution is impossible.

Expedition `eligible` and `greatSuccess` are separate. Recommendations may include unsupplied ships if all other requirements are met; their actual `evaluation.eligible` remains false and `checks` reports the failed `resupply` condition until the ships are supplied. `income.rows[].net/greatNet` deduct fuel/ammo supply; catalog reference income is not the proposed fleet's income. Recommendation defaults to `goal=great`; supply assumptions and uncertain probabilities remain explicit. The saved expedition borrowing setting applies independently of sortie: when disabled, only warehouse equipment and equipment on the candidate fleet are available. A recommendation may be prepared for an away destination fleet, but excludes ships and equipment currently on expedition; preview and execution still require the real destination fleet to be available.

### Reading saved observations

Call `query_battle_history` and `query_saury_history` without a snapshot. They respect the player's separate battle history and seasonal view settings. A disabled feature returns `disabled`. An unverified session or unavailable archive returns `not_ready`. Neither tool changes the settings, imports data, starts observation or sends game input.

Battle history pages contain the current account's saved summaries, newest first. Use `offset` and `nextOffset`. The optional time interval is `[from,to)` in epoch milliseconds. Filtering by rank affects the displayed results only. Calibration compares matched, eligible predictions with outcomes across all ranks in that time and map selection. Raw records, file paths, fingerprints and private opponent profiles are excluded. The separate `query_battle_events` cursor only covers the current event stream.

For fishing, pass an area such as `{"area":"1-5"}`. Each observed point includes sample counts, confirmed drops and a recent trend. A missing sample gives no evidence of a zero drop rate.

### Workflows

For a sortie quest, pass its catalog code to `recommend_normal_fleet` with a snapshot and a relevant area. For example, plan B135 on 1-2 with this request.

```json
{"snapshotId":"<snapshotId>","area":"1-2","questCodes":["B135"]}
```

Use `query_quests` with `category="sortie"` to look up `items[].code` and `goals`. B135 is the code for game ID 235. A known code can be used directly without querying or accepting the quest. Up to 10 distinct codes can be combined. The planner selects ships and fits equipment under all selected fleet requirements, saved filters and manual locks. Unknown codes, non-sortie codes and unrelated maps return `INVALID_QUERY`. If no compatible fleet is found, check `reason` and `routeResults`. A recommendation does not confirm quest availability, completion or victory.

Use `query_quests` to search by code, title or description. The game's `progressFlag` is coarse. Each `goalDetails` entry includes known destinations and, where available for an active quest, a local count and a manual correction flag. Local counts can miss activity outside the plugin. Unknown counts remain null. `rewardDetails` separates resources, fixed rewards and choice groups and identifies catalog references and game-provided choices. The original `rewards` and `selectRewards` fields retain the game values. Some catalog entries provide only reference information and cannot constrain a recommendation.

Pass the same `questCodes` and a complete `scheme` to `recommend_normal_equipment` to keep the hulls and order. Check any draft or observed fleet with `evaluate_quest_fleet` before refitting. This checks composition only. Inspect each task's `checks` for actual and required values. For example, check the observed first fleet with `{"snapshotId":"<snapshotId>","fleet":1,"questCodes":["B135"]}`. Both expedition recommendation tools accept expedition codes such as `["D1"]` for a compatible `missionId`. An unrelated mission or wrong quest category returns `INVALID_QUERY`.

#### Route selection, combat and land bases

The normal recommendation uses the workbench's final route comparison. Use `selectedRouteKey` and the first recommendation. `rank` starts at 1 and `routeResults[].recommendationIndex` starts at 0. An explicit route remains selected. When automatic dispatch is available, the first choice includes its base plan. Other candidates marked `awaitingDispatch` only have a preliminary fleet comparison. Request one of those routes explicitly for a final joint assessment.

Use the same snapshot, scheme, area, phase, target and route key throughout a comparison. `simulate_normal_combat` and `recommend_land_bases` use the observed fleet by default. Supply a scheme to evaluate an exact draft. Omitting the route key selects an adaptive journey where available. A formal forecast normally uses 1,024 samples and may extend to 4,096. Check `combat.status`, `combat.reasons` and `combat.samples`.

- `rates.routeProbability` measures the selected route before battle retreats. `rates.arrival`, `rates.retreat`, `rates.sVictory` and `rates.aOrBetter` are fractions per departure. Diversions account for the remaining probability. `rates.bossS` and `rates.flagship` are conditional on reaching the target.
- `rates.nodes` describes per-node arrival, severe damage risk among visitors, formation and smoke. Unverified branch weights, insufficient samples or missing data can leave rates null. A combat tier alone cannot establish a win rate.
- `query_land_bases` reads the observed squadrons for a map. `recommend_land_bases` holds the supplied fleet fixed, proposes aircraft and targets, and compares support options. Check warnings and `incomplete` before using the result.
- Copy the returned `landBases` into `recommend_normal_equipment` to reserve those planes during fitting or into `simulate_normal_combat` to evaluate the resulting scheme. `recommend_normal_fleet` plans bases automatically by default. In that call, `[]` disables support. Independent combat simulation uses no support unless supplied.

Each fixed group requires its regional `rid` (1–3). Optional `targets` contains up to two node IDs, one per wave. Repeat the node for concentration. Only sortie mode `1` can target nodes. Omit `itemIds` to keep observed planes or specify all four owned instance IDs in slot order. Zero represents an already empty slot. Counts, range and readiness come from the snapshot. Aircraft on ships, at bases in other regions or in transfer cannot be borrowed. Exchanges across squadrons must be reciprocal within the same region. For example, simulate an observed fleet using two waves from its first air group.

```json
{"snapshotId":"<snapshotId>","area":"6-5","fleet":1,"landBases":[{"rid":1,"targets":["M","M"]}]}
```

#### Practice and support

For practice, call `query_practice_opponents` with a fresh snapshot. Use an `opponentIndex` from that response and the same `snapshotId` in `recommend_practice_fleet`. Player names, comments and account IDs are omitted. If the list or a fleet is missing, wait for normal synchronization and take a new snapshot. Neither call requests data from the game.

Use `equipmentOnly:true` with a complete scheme or contiguous pinned `heldSlots` to refit a practice fleet in place. Omit `trainingShipIds` in that mode. For an unchanged fleet and loadout, use `simulate_practice_combat`. Both accept `ownFormation` and return XP ranges in `experience.ships` plus `experience.expectedPerShip` in fleet order when estimable. For example, compare the observed first fleet with `{"snapshotId":"<snapshotId>","opponentIndex":1,"ownFormation":"doubleLine"}`.

For support missions 33 and 34, `supportForecast` accompanies the evaluation, each recommended fleet and the refitted scheme. Choose `shelling`, `aviation`, `asw` or `torpedo` as the goal. Power and hit estimates assume support arrives. Aviation estimates include slot attacks where supported. Torpedo support is identified separately and missing hit data remains null.

For example, `{"snapshotId":"<snapshotId>","opponentIndex":1,"heldSlots":[{"id":1234}]}` fixes owned ship 1234 as flagship. Practice entries default to pinned positions. Use `pin:false` for a replaceable ship and `keep` to retain a particular item or empty slot. The recommendation uses the player's practice filters. S/A/B count as wins. Rates are fractions over all simulated battles. The MVP rate counts battles where the flagship survives and receives MVP. Unknown forecasts return null training metrics. Expected XP incorporates the simulated rank and MVP bonuses, with zero XP on a simulated sinking.

Monthly expedition fitting adjusts unlocked equipment against firepower, anti-air, ASW and LoS deficits, including bounded joint exchanges of scarce items. It reserves mandatory drums and manual slots, allocates owned available instances, and checks dispatch attributes again after reward fitting. Evaluation removes original raw/blue bonuses before adding the candidate outfit, uses expedition-specific improvement rules, and uses full aircraft capacity. Unresolved aircraft contributions use a conservative lower bound: a total check with `estimated=true` reports that bound in `left`, explains it in `detail`, and is satisfied only when the bound itself meets `right`. These are dispatch stats, not combat power or formula-33 LoS.

If the initial attribute-fitting shortlist fails, an additional bounded search ranks bare hull stats and compatible equipment-slot potential, without current-panel dominance pruning. Potential is only a ranking heuristic; every returned outfit is allocated and evaluated again. `search.rescue` indicates that this retry ran; `search.fitted` counts distinct hull sets that completed fitting and preview validation. Shortlists deduplicate hull sets, retain at most 64 alternatives per ranking, and try a small beam before widening. Fitting also expands stalled raw-stat equipment shortlists to include known blue-bonus enablers. When extra great-success drums prevent eligibility, it retries with mandatory drums before returning a closest reference. Manual gear, empty slots, filters and availability remain binding.

Expedition attribute checks and attribute-based fitting exclude positive aircraft stats and equipment bonuses. Known negative bonuses remain in the conservative total; unknown bonuses or negative raw aircraft attributes can result in a zero lower bound. Displayed values follow this planning policy and are not the game's exact expedition stats. When expedition `recommendations` is empty, `closestRecommendation` may contain the nearest previewable reference found by the bounded search. It has `status="closest"`, `departureReady=false`, `evaluation.eligible=false`, and `shortfalls` (numeric entries include `actual`, `required`, `missing`). For an uncertain stat below its threshold, the corresponding check and shortfall have `uncertain=true`: `actual` is a conservative lower bound and `missingToGuarantee` replaces `missing`; this is the additional confirmed contribution needed to guarantee the threshold, not a claim about the actual deficit. A lower bound at or above the threshold still passes that check. The same fields may appear under each goal. It respects filters, inventory and manual constraints; it is not an eligible recommendation or a proof that no feasible outfit exists. Adjust and re-evaluate before treating a reference as dispatch-ready. If no usable reference can be assembled, this field is absent. `planningOnly` has the same meaning as on ordinary recommendations.

1. Observe: `get_status` → `create_snapshot` → `query_fleets` / `query_fleet_presets` → `query_fleet_status`. A returned scheme can be copied into a different destination fleet by changing its `fleet`, then evaluated.
2. Normal map: `query_normal_map` → choose exact `routes[].key` → `recommend_normal_fleet` with routeKey + optional locks → use returned scheme → optionally `query_equipment_options` / edit scheme / `recommend_normal_equipment` → `evaluate_normal_route`.
3. Expedition: `query_expeditions` → `recommend_expedition_fleet` → select success/great result → optionally `recommend_expedition_equipment` → `evaluate_expedition`.

`get_status.experimentalSettings.performanceDebug` reports the developer-only local performance logging flag (default OFF; hidden from player settings). It does not grant execution permission, bypass caches, alter recommendations, or expose account snapshots in diagnostic logs. Players manage these files in Settings → Cache files → Log cache. MCP cannot change experimental settings.


Example read-only tool call:

```json
{
  "jsonrpc": "2.0",
  "id": 3,
  "method": "tools/call",
  "params": {
    "name": "fleet_advisor_evaluate_normal_route",
    "arguments": {
      "snapshotId": "<UUID returned by create_snapshot>",
      "area": "5-2",
      "routeKey": "<key returned by query_normal_map>",
      "fleet": 1
    }
  }
}
```


### Errors, resources and verification

Tool errors use `result.isError=true`, with `structuredContent.error:{code,message,details,retryable,nextAction}`. Invalid arguments, unknown keys, impossible/duplicate manual locks and contradictory sources fail explicitly. `INVALID_QUERY`, `INVALID_SCHEME`, `SNAPSHOT_EXPIRED`, `BUSY` and `PERMISSION_DENIED` are stable codes. Origin/Host rejection uses HTTP 403, oversized input 413; unknown methods/tools use JSON-RPC errors.


`resources/list` exposes `poi-plugin-fleet-advisor://contract/v2`; `resources/read` returns the same JSON contract as `get_contract`. Tool schemas reject unknown parameters without coercion or silent stripping.

Offline protocol/page/constraint/loopback-boundary tests are part of root `npm test`; there is no separate MCP dependency installation. Optional **read-only** live check (no compilation, fitting or game changes): set `POI_FLEET_ADVISOR_MCP_URL` if needed, then run `node tools/live/smoke-mcp.mjs`. It reports counts, not account details. Offline tests do not count as actual game-operation acceptance.

Regenerate the parameter catalog after changing tools: `node tools/dev/generate-mcp-reference.js`. The regression suite checks that documentation matches the tool definitions.

### Complete tool catalog

<!-- BEGIN GENERATED TOOL REFERENCE -->

#### `fleet_advisor_get_status`

Read data readiness, MCP permission, active job, global recommendation filters and supported capabilities.

Effect: **read-only**.

Parameters: `{}`.

#### `fleet_advisor_get_contract`

Read scheme JSON format, ID/slot semantics, workflow, calculation limits and stable error conventions.

Effect: **read-only**.

Parameters: `{}`.

#### `fleet_advisor_create_snapshot`

Capture account data already observed by poi. Does not refresh the game. Tools accepting snapshotId use this immutable snapshot.

Effect: **read-only**.

Parameters: `{}`.

#### `fleet_advisor_query_battle_history`

Page saved local battle summaries and forecast calibration. Requires enabled battle history and verified current account. No raw archive, account identifiers, imports or game requests.

Effect: **read-only**.

| Parameter | Type / allowed values | Required | Meaning / constraints |
| --- | --- | --- | --- |
| `area` | string | no | Map ID. pattern=^[0-9]+-[0-9]+$ |
| `mode` | `sortie` / `practice` | no | — |
| `match` | `none` / `manual` / `applied` / `changed` | no | — |
| `rank` | `SS` / `S` / `A` / `B` / `C` / `D` / `E` | no | S includes SS. Rank filters reports only, never calibration. |
| `from` | integer | no | Inclusive UTC epoch milliseconds. minimum=0 |
| `to` | integer | no | Exclusive UTC epoch milliseconds. minimum=0 |
| `offset` | integer | no | minimum=0 |
| `limit` | integer | no | Default 20. minimum=1; maximum=100 |

#### `fleet_advisor_query_saury_history`

Read personal catch and recent fishing trends by node. Requires the seasonal view and a verified session.

Effect: **read-only**.

| Parameter | Type / allowed values | Required | Meaning / constraints |
| --- | --- | --- | --- |
| `area` | string | yes | Normal map ID, e.g. 5-2. pattern=^[1-7]-[1-6]$ |

#### `fleet_advisor_query_battle_events`

Poll observed sortie and practice summaries without a snapshot. The first page returns the latest events oldest first. Pass nextCursor to read new events; check gap for session resets or lost history. Observation times are not animation times.

Effect: **read-only**.

| Parameter | Type / allowed values | Required | Meaning / constraints |
| --- | --- | --- | --- |
| `cursor` | string | no | Opaque nextCursor from the previous poll. minLength=1 |
| `limit` | integer | no | Default 20. minimum=1; maximum=100 |

#### `fleet_advisor_query_useitems`

Read observed use-item inventory, including special armament materials. synced=false means the inventory was unavailable; counts may be null. Without ids, lists observed inventory entries; explicit ids also return zero for absent entries when synced. This does not include resources stored separately by poi.

Effect: **read-only**.

| Parameter | Type / allowed values | Required | Meaning / constraints |
| --- | --- | --- | --- |
| `snapshotId` | uuid | yes | Immutable snapshot ID from create_snapshot. Sliding TTL: 15 minutes. |
| `limit` | integer | no | Default 50. minimum=1; maximum=100 |
| `cursor` | string | no | Opaque nextCursor; retain all other query arguments when paging. |
| `ids` | array<integer> | no | Use-item catalog IDs, not equipment instance IDs. maxItems=100 |
| `name` | string | no | Game item name substring, simplified/traditional matching. |

#### `fleet_advisor_query_quests`

Read current quests, fleetRequirements, goalDetails with local progress, and rewardDetails. Search includes quest codes. Guarded game requests collect the full list; if interrupted or incomplete, status is not ready and no partial list is returned. Period uses catalog or game label; unknown values remain null.

Effect: **read-only**.

| Parameter | Type / allowed values | Required | Meaning / constraints |
| --- | --- | --- | --- |
| `category` | `sortie` / `expedition` / `practice` / `other` | no | Game quest category. |
| `period` | `daily` / `weekly` / `monthly` / `quarterly` / `yearly` / `once` / `limited` | no | Catalog period; unmatched quests are excluded and counted as unknown. |
| `state` | `available` / `active` / `complete` | no | Game quest state. |
| `search` | string | no | Code, title or description substring. |
| `offset` | integer | no | minimum=0 |
| `limit` | integer | no | Default 50. minimum=1; maximum=100 |

#### `fleet_advisor_evaluate_quest_fleet`

Check composition requirements for one or more supported sortie, expedition or practice codes. Returns met and individual checks. Does not verify acceptance, battle outcomes or completion.

Effect: **read-only**.

| Parameter | Type / allowed values | Required | Meaning / constraints |
| --- | --- | --- | --- |
| `snapshotId` | uuid | yes | Immutable snapshot ID from create_snapshot. Sliding TTL: 15 minutes. |
| `fleet` | integer | no | Observed/destination fleet number, 1-based. minimum=1; maximum=4 |
| `scheme` | object | no | — |
| `questCodes` | array<string> | yes | minItems=1; maxItems=10 |

#### `fleet_advisor_query_fleets`

List four actual fleets: members, expedition state/return time, supply, aircraft, damage, fatigue and repair summaries.

Effect: **read-only**.

| Parameter | Type / allowed values | Required | Meaning / constraints |
| --- | --- | --- | --- |
| `snapshotId` | uuid | yes | Immutable snapshot ID from create_snapshot. Sliding TTL: 15 minutes. |

#### `fleet_advisor_query_fleet_presets`

List game presets and synchronization state. Presets store hull membership only; inspecting one uses each ship current equipment.

Effect: **read-only**.

| Parameter | Type / allowed values | Required | Meaning / constraints |
| --- | --- | --- | --- |
| `snapshotId` | uuid | yes | Immutable snapshot ID from create_snapshot. Sliding TTL: 15 minutes. |

#### `fleet_advisor_query_fleet_status`

Inspect actual fleet (default 1), presetId, or an inline scheme. Returns equipment/aircraft, HP/supply, air power, all LoS coefficients, speed, combat+expedition tags and numeric attack/rate details. Read-only; unsynchronized data stays unknown.

Effect: **read-only**.

| Parameter | Type / allowed values | Required | Meaning / constraints |
| --- | --- | --- | --- |
| `snapshotId` | uuid | yes | Immutable snapshot ID from create_snapshot. Sliding TTL: 15 minutes. |
| `fleet` | integer | no | Observed/destination fleet number, 1-based. minimum=1; maximum=4 |
| `presetId` | integer | no | minimum=1 |
| `scheme` | object | no | — |

#### `fleet_advisor_query_ships`

Page owned ship instances. slotCapacity includes hangar upgrades. slotAircraft reports aircraft currently aboard. Prefer small limit and fields. sort=level, order=desc, limit=1 finds the highest-level ship without scanning the account.

Effect: **read-only**.

| Parameter | Type / allowed values | Required | Meaning / constraints |
| --- | --- | --- | --- |
| `snapshotId` | uuid | yes | Immutable snapshot ID from create_snapshot. Sliding TTL: 15 minutes. |
| `limit` | integer | no | Default 50. minimum=1; maximum=100 |
| `cursor` | string | no | Opaque nextCursor; retain all other query arguments when paging. |
| `name` | string | no | Name substring, simplified/traditional matching. |
| `fleet` | integer | no | Observed/destination fleet number, 1-based. minimum=1; maximum=4 |
| `shipType` | integer | no | minimum=1 |
| `sort` | `instanceId` / `masterId` / `name` / `shipType` / `level` / `condition` | no | Default instanceId. |
| `order` | `asc` / `desc` | no | Default asc. |
| `fields` | array<`instanceId` / `masterId` / `name` / `shipType` / `level` / `fleet` / `position` / `expedition` / `repairing` / `locked` / `hp` / `maxHp` / `condition` / `fuel` / `ammo` / `speed` / `firepower` / `torpedo` / `antiAir` / `armor` / `evasion` / `antiSubmarine` / `lineOfSight` / `luck` / `slots` / `slotCapacity` / `slotAircraft` / `expansionOpen` / `expansionItemId` / `attributeSource`> | no | Optional projection; instanceId/name always returned. |

#### `fleet_advisor_query_equipment`

Page individual owned equipment instances: owners, stats, stars and proficiency. sourceAvailable includes equipment worn by repairing ships; expedition and airbase equipment remain unavailable. targetShipId/slot tests equippability. This is item availability, not permission to deploy a repairing hull or override the recommendation borrowing preference. Does not merge instances.

Effect: **read-only**.

| Parameter | Type / allowed values | Required | Meaning / constraints |
| --- | --- | --- | --- |
| `snapshotId` | uuid | yes | Immutable snapshot ID from create_snapshot. Sliding TTL: 15 minutes. |
| `limit` | integer | no | Default 50. minimum=1; maximum=100 |
| `cursor` | string | no | Opaque nextCursor; retain all other query arguments when paging. |
| `name` | string | no | Name substring. |
| `location` | `free` / `ship` / `airbase` | no | Current location. |
| `type` | integer | no | minimum=1 |
| `improvement` | integer | no | minimum=0; maximum=10 |
| `targetShipId` | integer | no | minimum=1 |
| `slot` | integer or `ex` | no | Zero-based normal slot 0..4, or ex. Five-slot ships supported. |
| `availableOnly` | boolean | no | Exclude unavailable donors and airbases. |
| `equipableOnly` | boolean | no | Requires targetShipId. |
| `sort` | `instanceId` / `masterId` / `name` / `type` / `improvement` / `proficiency` | no | Default instanceId. |
| `order` | `asc` / `desc` | no | Default asc. |
| `fields` | array<`instanceId` / `masterId` / `name` / `type` / `iconType` / `improvement` / `proficiency` / `locked` / `location` / `sourceShipId` / `sourceSlot` / `baseIndex` / `sourceAvailable` / `equipable` / `equipableReason` / `baseStats`> | no | Optional projection; instanceId/name always returned. |

#### `fleet_advisor_query_equipment_options`

List legal slot replacements grouped by master ID, stars and proficiency, ordered by category. Returns selectable instance, count, stats and current highlight. Optional scheme reserves equipment worn by its other ships.

Effect: **read-only**.

| Parameter | Type / allowed values | Required | Meaning / constraints |
| --- | --- | --- | --- |
| `snapshotId` | uuid | yes | Immutable snapshot ID from create_snapshot. Sliding TTL: 15 minutes. |
| `shipId` | integer | yes | minimum=1 |
| `slot` | integer or `ex` | yes | Zero-based normal slot 0..4, or ex. Five-slot ships supported. |
| `scheme` | object | no | — |
| `search` | string | no | Name/category search. |

#### `fleet_advisor_evaluate_fleet`

Validate candidate structure, instance availability, equipment, air-power range, LoS, speed and opening ASW. For routing and route-loss air estimates use evaluate_normal_route.

Effect: **read-only**.

| Parameter | Type / allowed values | Required | Meaning / constraints |
| --- | --- | --- | --- |
| `snapshotId` | uuid | yes | Immutable snapshot ID from create_snapshot. Sliding TTL: 15 minutes. |
| `scheme` | object | yes | — |
| `conditions` | object | no | — |

#### `fleet_advisor_query_practice_opponents`

List already observed practice opponents by snapshot-local opponentIndex (1 to 5). Includes public hulls, levels, last observed rank and timestamps in milliseconds. Null ships means details are unavailable. Never refreshes the game.

Effect: **read-only**.

| Parameter | Type / allowed values | Required | Meaning / constraints |
| --- | --- | --- | --- |
| `snapshotId` | uuid | yes | Immutable snapshot ID from create_snapshot. Sliding TTL: 15 minutes. |

#### `fleet_advisor_simulate_practice_combat`

Simulate the exact observed fleet or supplied scheme against a snapshot opponent. Returns forecast, training and per-ship experience. No refit.

Effect: **read-only**.

| Parameter | Type / allowed values | Required | Meaning / constraints |
| --- | --- | --- | --- |
| `snapshotId` | uuid | yes | Immutable snapshot ID from create_snapshot. Sliding TTL: 15 minutes. |
| `opponentIndex` | integer | yes | minimum=1; maximum=5 |
| `fleet` | integer | no | Observed/destination fleet number, 1-based. minimum=1; maximum=4 |
| `scheme` | object | no | — |
| `ownFormation` | `auto` / `lineAhead` / `doubleLine` / `diamond` / `echelon` / `lineAbreast` | no | Default auto. Below four ships only lineAhead is available. |

#### `fleet_advisor_recommend_practice_fleet`

Recommend a practice fleet against a synced opponent from the same snapshot. Uses saved practice settings. Returns scheme, forecast, experience, and training with winRate (S/A/B), saRate, flagshipMvpRate and flagshipExpectedXp. Rates are fractions estimated with assumed enemy equipment. No game action.

Effect: **read-only**.

| Parameter | Type / allowed values | Required | Meaning / constraints |
| --- | --- | --- | --- |
| `snapshotId` | uuid | yes | Immutable snapshot ID from create_snapshot. Sliding TTL: 15 minutes. |
| `opponentIndex` | integer | yes | From query_practice_opponents on this snapshot. minimum=1; maximum=5 |
| `fleet` | integer | no | Observed/destination fleet number, 1-based. minimum=1; maximum=4 |
| `capacity` | integer | no | Fleet size, default 6. minimum=1; maximum=6 |
| `heldSlots` | array<null or object> | no | Position-indexed practice draft. Use null holes. Each ship defaults to pinned at that position. Set pin=false for an automatic choice. A kept equipment slot also pins the ship. maxItems=6 |
| `trainingShipIds` | array<integer> | no | Preferred owned ship IDs. More than six restricts selection to this pool. |
| `questCodes` | array<string> | no | maxItems=10 |
| `ownFormation` | `auto` / `lineAhead` / `doubleLine` / `diamond` / `echelon` / `lineAbreast` | no | Default auto. Below four ships only lineAhead is available. |
| `scheme` | object | no | — |
| `equipmentOnly` | boolean | no | Refit a complete scheme or pinned heldSlots in order. Do not specify trainingShipIds. Only keep flags lock equipment. |

#### `fleet_advisor_query_expeditions`

Read requirements, rewards, duration, unlock/completion/running state and reference net hourly income. evaluate_expedition calculates candidate income and identifies reference repair costs.

Effect: **read-only**.

| Parameter | Type / allowed values | Required | Meaning / constraints |
| --- | --- | --- | --- |
| `snapshotId` | uuid | yes | Immutable snapshot ID from create_snapshot. Sliding TTL: 15 minutes. |
| `missionId` | integer | no | minimum=1 |
| `search` | string | no | Number/name/duration/resource search. |
| `sort` | `number` / `short` / `long` / `fuel` / `ammo` / `steel` / `bauxite` | no | Default number; resources sort by reference net hourly income. |

#### `fleet_advisor_evaluate_expedition`

Evaluate observed fleet (default 2) or an inline scheme: dispatch checks, estimated great-success probability and success/great net rewards after resupply. For combat expeditions income.repair describes a reference damage scenario, not an expected loss; net rows subtract its fuel/steel cost when known. repair.time estimates additional summed dock occupancy, not elapsed time or actual damage. For Southern Area (5-x) support missions 33 (route) and 34 (boss), support reports type and estimated base arrivalPercent; greatSuccess and income are null. supportForecast gives conditional powers and hit estimates where modeled. Does not dispatch.

Effect: **read-only**.

| Parameter | Type / allowed values | Required | Meaning / constraints |
| --- | --- | --- | --- |
| `snapshotId` | uuid | yes | Immutable snapshot ID from create_snapshot. Sliding TTL: 15 minutes. |
| `fleet` | integer | no | Observed/destination fleet number, 1-based. minimum=1; maximum=4 |
| `missionId` | integer | yes | minimum=1 |
| `scheme` | object | no | — |
| `goal` | `success` / `great` / `shelling` / `aviation` / `asw` / `torpedo` | no | success: meet dispatch requirements, prefer unsparkled automatic hulls while considering resource cost, and optimize net income; spare slots may hold drums that improve great-success probability. great: prioritize estimated great-success probability. Missions 33/34 also accept shelling, aviation, asw, or torpedo. Manual hulls/equipment remain fixed. |

#### `fleet_advisor_recommend_expedition_fleet`

Recommend expedition ships/equipment with independent filters. Unsupplied ships may be recommended; evaluation.eligible remains false and checks identify resupply until they are supplied. Honors the saved expedition borrowing setting: when disabled, use only unequipped inventory and equipment owned by ships in each proposed fleet. Returns success/great goals, checks, probability and net income. Support candidates include supportForecast. For missions 33/34, select a support goal for 5-x (success/great default to shelling). evaluation.support gives the fleet type, target, base arrivalPercent and, for aviation, strikeSlots and aswReady. Combat expedition net income includes the explicitly labeled repair reference, not an observed or expected loss. Additional dock occupancy is a heuristic preference after dispatch and probability goals, not a resource deduction. If no otherwise eligible result exists, closestRecommendation is an explicitly ineligible reference with shortfalls; never treat it as dispatch-ready. Honors manual locks; read-only.

Effect: **read-only**.

| Parameter | Type / allowed values | Required | Meaning / constraints |
| --- | --- | --- | --- |
| `snapshotId` | uuid | yes | Immutable snapshot ID from create_snapshot. Sliding TTL: 15 minutes. |
| `missionId` | integer | yes | minimum=1 |
| `goal` | `success` / `great` / `shelling` / `aviation` / `asw` / `torpedo` | no | success: meet dispatch requirements, prefer unsparkled automatic hulls while considering resource cost, and optimize net income; spare slots may hold drums that improve great-success probability. great: prioritize estimated great-success probability. Missions 33/34 also accept shelling, aviation, asw, or torpedo. Manual hulls/equipment remain fixed. |
| `fleet` | integer | no | Default 2. minimum=2; maximum=4 |
| `fixedShipIds` | array<integer> | no | Owned ship INSTANCE IDs, not catalog IDs. maxItems=6 |
| `excludedShipIds` | array<integer> | no | — |
| `heldSlots` | array<null or object> | no | Position-indexed draft with null holes. pin or keep retains the hull and, by default, its position. Set holdPosition=false to allow fleet sorting. keep keys retain exact equipment or -1 for empty. Unlocked equipment is refitted from empty. maxItems=6 |
| `questCodes` | array<string> | no | maxItems=10 |
| `fixedFlagshipId` | integer | no | minimum=1 |
| `limit` | integer | no | minimum=1; maximum=5 |

#### `fleet_advisor_recommend_expedition_equipment`

Missions 33/34 fit for the selected support goal where the supplied hulls allow it; warnings identify mismatches. Refit equipment only; preserve supplied hulls/order. Honors the saved expedition borrowing setting: when disabled, use only unequipped inventory and equipment owned by the supplied hulls. A held item from another ship is a conflict. Returns full scheme, dispatch checks, great-success estimate and net income. Combat expedition net income includes the explicitly labeled repair reference, not an observed or expected loss. Only heldSlots.keep equipment is retained. No game change.

Effect: **read-only**.

| Parameter | Type / allowed values | Required | Meaning / constraints |
| --- | --- | --- | --- |
| `snapshotId` | uuid | yes | Immutable snapshot ID from create_snapshot. Sliding TTL: 15 minutes. |
| `scheme` | object | yes | — |
| `missionId` | integer | yes | minimum=1 |
| `goal` | `success` / `great` / `shelling` / `aviation` / `asw` / `torpedo` | no | success: meet dispatch requirements, prefer unsparkled automatic hulls while considering resource cost, and optimize net income; spare slots may hold drums that improve great-success probability. great: prioritize estimated great-success probability. Missions 33/34 also accept shelling, aviation, asw, or torpedo. Manual hulls/equipment remain fixed. |
| `heldSlots` | array<null or object> | no | Position-indexed draft with null holes. pin or keep retains the hull and, by default, its position. Set holdPosition=false to allow fleet sorting. keep keys retain exact equipment or -1 for empty. Unlocked equipment is refitted from empty. maxItems=6 |
| `questCodes` | array<string> | no | maxItems=10 |

#### `fleet_advisor_query_land_bases`

Read observed squadrons for this map, action modes, aircraft counts, range and sortie air power. No dispatch targets are inferred.

Effect: **read-only**.

| Parameter | Type / allowed values | Required | Meaning / constraints |
| --- | --- | --- | --- |
| `snapshotId` | uuid | yes | Immutable snapshot ID from create_snapshot. Sliding TTL: 15 minutes. |
| `area` | string | yes | Normal map ID, e.g. 5-2. pattern=^[1-7]-[1-6]$ |

#### `fleet_advisor_recommend_land_bases`

Fit air squadrons and compare dispatch targets for this exact fleet. Pass returned landBases to simulate or refit. No game changes.

Effect: **read-only**.

| Parameter | Type / allowed values | Required | Meaning / constraints |
| --- | --- | --- | --- |
| `snapshotId` | uuid | yes | Immutable snapshot ID from create_snapshot. Sliding TTL: 15 minutes. |
| `area` | string | yes | Normal map ID, e.g. 5-2. pattern=^[1-7]-[1-6]$ |
| `target` | string | no | Destination node or boss (default). 1-6 requires target=N. pattern=^(boss\|[A-Z][0-9]?)$ |
| `phase` | `gauge1` / `gauge2` / `gauge3` / `gimmick` | no | Optional gauge phase. Evaluation and fleet recommendations default to the observed stage, or phase 1 planning if unknown. Set phase to plan another stage; fleet recommendations search only that stage. An explicit routeKey can identify its own stage. |
| `routeKey` | string | no | Exact query_normal_map.routes[].key, including merged branches and speed strategies. |
| `fleet` | integer | no | Observed/destination fleet number, 1-based. minimum=1; maximum=4 |
| `scheme` | object | no | — |

#### `fleet_advisor_simulate_normal_combat`

Forecast exact equipment and optional fixed air support with the workbench simulator. Omit routeKey for an adaptive journey. Rates include known diversions and retreat. Unknown rates stay null.

Effect: **read-only**.

| Parameter | Type / allowed values | Required | Meaning / constraints |
| --- | --- | --- | --- |
| `snapshotId` | uuid | yes | Immutable snapshot ID from create_snapshot. Sliding TTL: 15 minutes. |
| `area` | string | yes | Normal map ID, e.g. 5-2. pattern=^[1-7]-[1-6]$ |
| `target` | string | no | Destination node or boss (default). 1-6 requires target=N. pattern=^(boss\|[A-Z][0-9]?)$ |
| `phase` | `gauge1` / `gauge2` / `gauge3` / `gimmick` | no | Optional gauge phase. Evaluation and fleet recommendations default to the observed stage, or phase 1 planning if unknown. Set phase to plan another stage; fleet recommendations search only that stage. An explicit routeKey can identify its own stage. |
| `routeKey` | string | no | Exact query_normal_map.routes[].key, including merged branches and speed strategies. |
| `fleet` | integer | no | Observed/destination fleet number, 1-based. minimum=1; maximum=4 |
| `scheme` | object | no | — |
| `landBases` | array<object> | no | Fixed dispatch. Use recommend_land_bases.landBases. Omitted teams stay idle. An empty array disables air support. maxItems=3 |

#### `fleet_advisor_query_normal_maps`

List supported map IDs, route rules, Boss/terminal nodes and static air thresholds. For routes/progress/nodes/enemies use query_normal_map.

Effect: **read-only**.

| Parameter | Type / allowed values | Required | Meaning / constraints |
| --- | --- | --- | --- |
| `snapshotId` | uuid | yes | Immutable snapshot ID from create_snapshot. Sliding TTL: 15 minutes. |

#### `fleet_advisor_query_normal_map`

Read map route keys/names/requirements, nodes/enemies, gauge progress and threat summary before choosing ships. routeKey selects one route; nodeId returns that node threat.

Effect: **read-only**.

| Parameter | Type / allowed values | Required | Meaning / constraints |
| --- | --- | --- | --- |
| `snapshotId` | uuid | yes | Immutable snapshot ID from create_snapshot. Sliding TTL: 15 minutes. |
| `area` | string | yes | Normal map ID, e.g. 5-2. pattern=^[1-7]-[1-6]$ |
| `target` | string | no | Destination node or boss (default). 1-6 requires target=N. pattern=^(boss\|[A-Z][0-9]?)$ |
| `phase` | `gauge1` / `gauge2` / `gauge3` / `gimmick` | no | Optional gauge phase. Evaluation and fleet recommendations default to the observed stage, or phase 1 planning if unknown. Set phase to plan another stage; fleet recommendations search only that stage. An explicit routeKey can identify its own stage. |
| `routeKey` | string | no | Exact query_normal_map.routes[].key, including merged branches and speed strategies. |
| `nodeId` | string | no | profile.mapPreview.nodes[].id. |

#### `fleet_advisor_evaluate_normal_route`

Evaluate fleet (default 1) or an inline scheme on a map. routeKey adds selected/merged route arrival probability, blockers, per-node LoS gates and route-specific aircraft-loss air estimates. Probability excludes battle retreat.

Effect: **read-only**.

| Parameter | Type / allowed values | Required | Meaning / constraints |
| --- | --- | --- | --- |
| `snapshotId` | uuid | yes | Immutable snapshot ID from create_snapshot. Sliding TTL: 15 minutes. |
| `area` | string | yes | Normal map ID, e.g. 5-2. pattern=^[1-7]-[1-6]$ |
| `target` | string | no | Destination node or boss (default). 1-6 requires target=N. pattern=^(boss\|[A-Z][0-9]?)$ |
| `phase` | `gauge1` / `gauge2` / `gauge3` / `gimmick` | no | Optional gauge phase. Evaluation and fleet recommendations default to the observed stage, or phase 1 planning if unknown. Set phase to plan another stage; fleet recommendations search only that stage. An explicit routeKey can identify its own stage. |
| `routeKey` | string | no | Exact query_normal_map.routes[].key, including merged branches and speed strategies. |
| `fleet` | integer | no | Observed/destination fleet number, 1-based. minimum=1; maximum=4 |
| `scheme` | object | no | — |

#### `fleet_advisor_recommend_normal_fleet`

Recommend hulls/equipment for the requested map/stage. By default compare all curated non-fishing route groups, returning a concrete variant per group and trying an adaptive route if all groups fail or the best ordinary Boss S rate is below 20% per departure. query_normal_map retains all variants; groupKey groups comparable guides, not probabilities. To search a seasonal fishing route, select its exact routeKey while the event setting is enabled. An explicit routeKey searches only that route; adaptive routes cannot be requested directly. airGoal defaults to superiority. routeResults include notFound diagnostics and probabilities. Honors saved sortie filters/locks and equipment borrowing: when disabled, use only unequipped inventory and equipment owned by ships in each proposed fleet, including expansion slots. Clients cannot override this setting. Uses workbench route ranking. selectedRouteKey identifies the first choice. Includes combat, per-departure rates and automatic base planning unless landBases is specified. Bounded search without a victory guarantee.

Effect: **read-only**.

| Parameter | Type / allowed values | Required | Meaning / constraints |
| --- | --- | --- | --- |
| `snapshotId` | uuid | yes | Immutable snapshot ID from create_snapshot. Sliding TTL: 15 minutes. |
| `area` | string | yes | Normal map ID, e.g. 5-2. pattern=^[1-7]-[1-6]$ |
| `target` | string | no | Destination node or boss (default). 1-6 requires target=N. pattern=^(boss\|[A-Z][0-9]?)$ |
| `phase` | `gauge1` / `gauge2` / `gauge3` / `gimmick` | no | Optional gauge phase. Evaluation and fleet recommendations default to the observed stage, or phase 1 planning if unknown. Set phase to plan another stage; fleet recommendations search only that stage. An explicit routeKey can identify its own stage. |
| `routeKey` | string | no | Exact query_normal_map.routes[].key, including merged branches and speed strategies. |
| `fleet` | integer | no | Observed/destination fleet number, 1-based. minimum=1; maximum=4 |
| `fixedShipIds` | array<integer> | no | Owned ship INSTANCE IDs, not catalog IDs. maxItems=6 |
| `excludedShipIds` | array<integer> | no | — |
| `heldSlots` | array<null or object> | no | Position-indexed draft with null holes. pin or keep retains the hull and, by default, its position. Set holdPosition=false to allow fleet sorting. keep keys retain exact equipment or -1 for empty. Unlocked equipment is refitted from empty. maxItems=6 |
| `airGoal` | `ignore` / `superiority` / `supremacy` | no | MCP default superiority. Known Boss routes with air raids can use node-specific priorities, including raid parity and friendly/enemy combat needs. A six-submarine 2-3 fleet prioritizes torpedoes. Actual air status is reported separately; explicit supremacy remains prioritized. Estimates are not combat guarantees. |
| `landBases` | array<object> | no | Fixed dispatch. Use recommend_land_bases.landBases. Omitted teams stay idle. An empty array disables air support. maxItems=3 |
| `questCodes` | array<string> | no | Distinct sortie codes for this area, e.g. ["B135"]. Use query_quests items[].code. The fleet must meet all selected composition requirements. Omit or pass [] for normal planning. maxItems=10 |

#### `fleet_advisor_recommend_normal_equipment`

Refit only equipment for supplied hulls/order and map/route. Starts unlocked slots empty, retains heldSlots.keep. On 2-3 a six-submarine fleet prioritizes torpedo combat over air superiority. Honors the saved sortie equipment-borrowing setting: when disabled, only unequipped inventory and equipment owned by the supplied hulls can be used. A held item from another ship is a conflict; do not silently discard it. Returns full scheme and route assessment; can fail if hulls cannot meet the route. No game change.

Effect: **read-only**.

| Parameter | Type / allowed values | Required | Meaning / constraints |
| --- | --- | --- | --- |
| `snapshotId` | uuid | yes | Immutable snapshot ID from create_snapshot. Sliding TTL: 15 minutes. |
| `scheme` | object | yes | — |
| `area` | string | yes | Normal map ID, e.g. 5-2. pattern=^[1-7]-[1-6]$ |
| `target` | string | no | Destination node or boss (default). 1-6 requires target=N. pattern=^(boss\|[A-Z][0-9]?)$ |
| `phase` | `gauge1` / `gauge2` / `gauge3` / `gimmick` | no | Optional gauge phase. Evaluation and fleet recommendations default to the observed stage, or phase 1 planning if unknown. Set phase to plan another stage; fleet recommendations search only that stage. An explicit routeKey can identify its own stage. |
| `routeKey` | string | no | Exact query_normal_map.routes[].key, including merged branches and speed strategies. |
| `heldSlots` | array<null or object> | no | Position-indexed draft with null holes. pin or keep retains the hull and, by default, its position. Set holdPosition=false to allow fleet sorting. keep keys retain exact equipment or -1 for empty. Unlocked equipment is refitted from empty. maxItems=6 |
| `questCodes` | array<string> | no | maxItems=10 |
| `landBases` | array<object> | no | Fixed dispatch. Use recommend_land_bases.landBases. Omitted teams stay idle. An empty array disables air support. maxItems=3 |

<!-- END GENERATED TOOL REFERENCE -->
