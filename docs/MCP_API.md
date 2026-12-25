# Fleet Advisor MCP API

Fleet Advisor exposes read-only tools for the account observed by poi. You can inspect a fleet, plan around quests, compare loadouts and estimate battle results. Calls can populate local caches. No tool accepts quests, changes settings, applies a plan, dispatches a fleet or sends game controls.

[Quick start](#quick-start) · [Tool index](#tool-index) · [Fleet inputs](#fleet-inputs) · [Quests](#quests) · [Normal maps](#normal-maps) · [Land bases](#land-bases) · [Practice](#practice) · [Expeditions](#expeditions) · [History](#battle-events-and-history) · [Errors](#errors-and-recovery) · [Parameters](#complete-tool-catalog)

## Quick start

1. Enable MCP in Fleet Advisor settings. Connect a local **Streamable HTTP** client to the displayed URL, normally `http://127.0.0.1:47615/mcp`. The URL is the only client setting required.
2. After [initialization](#transport-and-discovery), call `fleet_advisor_get_status` with `{}`. Wait for `dataReady` before reading fleets. Check `recommendationFilters` for the player's selection preferences.
3. Call `fleet_advisor_create_snapshot` with `{}`. Copy `result.structuredContent.snapshotId` into the request below.
4. To plan sortie quest **B135** on **1-2**, send this `tools/call` request. Omit `questCodes` to plan the same map without quest constraints.

```json
{
  "jsonrpc": "2.0",
  "id": 3,
  "method": "tools/call",
  "params": {
    "name": "fleet_advisor_recommend_normal_fleet",
    "arguments": {
      "snapshotId": "11111111-1111-4111-8111-111111111111",
      "area": "1-2",
      "questCodes": ["B135"]
    }
  }
}
```

Check `result.isError` first. On success, read `result.structuredContent`. Use `selectedRouteKey` and `recommendations[0].scheme` for the first choice. If `recommendations` is empty, inspect `reason` and `routeResults`. A bounded search can miss a feasible fleet.

The remaining JSON examples show only **`params`**. Replace the sample UUID and instance IDs with values from the same account snapshot. Game names and messages may be localized. Use field names and codes for decisions. Preserve unknown values such as `null`.

## Tool index

All tool names start with `fleet_advisor_`. The links below use suffixes and lead to the parameter tables. **Omit `snapshotId` for the first two rows.** Every other tool requires it.

| Task | Tools |
| --- | --- |
| Connect and capture | [`get_status`](#fleet_advisor_get_status) · [`get_contract`](#fleet_advisor_get_contract) · [`create_snapshot`](#fleet_advisor_create_snapshot) |
| Read current quests and observations | [`query_quests`](#fleet_advisor_query_quests) · [`query_battle_events`](#fleet_advisor_query_battle_events) · [`query_battle_history`](#fleet_advisor_query_battle_history) · [`query_saury_history`](#fleet_advisor_query_saury_history) |
| Inspect fleets | [`query_fleets`](#fleet_advisor_query_fleets) · [`query_fleet_presets`](#fleet_advisor_query_fleet_presets) · [`query_fleet_status`](#fleet_advisor_query_fleet_status) |
| Inspect inventory | [`query_ships`](#fleet_advisor_query_ships) · [`query_equipment`](#fleet_advisor_query_equipment) · [`query_equipment_options`](#fleet_advisor_query_equipment_options) · [`query_useitems`](#fleet_advisor_query_useitems) |
| Check a draft | [`evaluate_fleet`](#fleet_advisor_evaluate_fleet) · [`evaluate_quest_fleet`](#fleet_advisor_evaluate_quest_fleet) |
| Inspect maps and routes | [`query_normal_maps`](#fleet_advisor_query_normal_maps) · [`query_normal_map`](#fleet_advisor_query_normal_map) · [`evaluate_normal_route`](#fleet_advisor_evaluate_normal_route) |
| Plan and simulate sorties | [`recommend_normal_fleet`](#fleet_advisor_recommend_normal_fleet) · [`recommend_normal_equipment`](#fleet_advisor_recommend_normal_equipment) · [`simulate_normal_combat`](#fleet_advisor_simulate_normal_combat) |
| Plan air support | [`query_land_bases`](#fleet_advisor_query_land_bases) · [`recommend_land_bases`](#fleet_advisor_recommend_land_bases) |
| Plan practice | [`query_practice_opponents`](#fleet_advisor_query_practice_opponents) · [`recommend_practice_fleet`](#fleet_advisor_recommend_practice_fleet) · [`simulate_practice_combat`](#fleet_advisor_simulate_practice_combat) |
| Plan expeditions | [`query_expeditions`](#fleet_advisor_query_expeditions) · [`recommend_expedition_fleet`](#fleet_advisor_recommend_expedition_fleet) · [`recommend_expedition_equipment`](#fleet_advisor_recommend_expedition_equipment) · [`evaluate_expedition`](#fleet_advisor_evaluate_expedition) |

## Fleet inputs

### Snapshots and inventory

`create_snapshot` captures data already observed by poi without refreshing the game. `capturedAt` is the capture time. The snapshot also reports `expiresAt`, fleet and resource data, and ship and equipment counts. Each access renews its 15-minute lifetime. The service keeps up to five snapshots.

Use one snapshot for a comparison. Take a new one after account, equipment or fleet changes. Resolve instance IDs and opponent indices again when switching snapshots.

| Need | Read |
| --- | --- |
| Current composition and availability | `query_fleets.items[]` includes fleet number, ship IDs, mission, return time, totals and issues. |
| A preset or draft in detail | `query_fleet_status` accepts a fleet, preset or inline scheme. Read `scheme`, `ships`, `metrics`, `speed` and `warnings`. Presets store hull membership only and use the ships' current equipment. Check `query_fleet_presets.synced`. |
| Specific ships or equipment | Use `query_ships` and `query_equipment`. Select owned copies by `instanceId`. The catalog identifier `masterId` can be shared by many copies. |
| Legal replacements for one slot | `query_equipment_options` groups by master ID, improvement and proficiency. Each row gives one representative instance and a count. Allocate a different instance for each copy. |
| Consumables | `query_useitems` uses catalog IDs. Explicit `ids` can include zero counts when synced. A null count is unknown. Resources are reported separately. |
| General legality and thresholds | `evaluate_fleet` requires a complete scheme. Inspect `valid`, `supportedChecks`, `unsupportedChecks`, `metrics`, `donorShipIds` and any `reason`. |

Ship and equipment pages default to 50 rows, maximum 100. Pass `nextCursor` back as `cursor` with the same snapshot, filters, sort, order and fields. The default order is ascending instance ID. Ties use ascending ID and unknown values sort last. `fields` always retains `instanceId` and `name`. Large pages may have abbreviated text in `content`. Use `structuredContent` or request fewer rows and fields.

For candidate status, `statsSource` identifies observed raw attributes and aircraft counts. Use the computed metrics and mechanism badges to compare equipment. An absent badge means eligibility was not established.

### Complete schemes

A `scheme` contains a destination `fleet` (1–4) and the **complete ordered list** of 1–6 `ships`. Optional metadata includes `name`, `format` and `note`. When a tool accepts both a top-level `fleet` and a `scheme`, their fleet numbers must agree. Evaluations with an optional scheme use the observed fleet when it is absent.

```json
{
  "name": "fleet_advisor_evaluate_fleet",
  "arguments": {
    "snapshotId": "11111111-1111-4111-8111-111111111111",
    "scheme": {
      "fleet": 2,
      "ships": [
        {"id": 1234, "slots": [20101, 20102, -1], "ex": 20103},
        {"id": 5678}
      ]
    },
    "conditions": {"enemyAirPower": 80, "los": {"coefficient": 2, "minimum": 35}}
  }
}
```

- Each ship can be an owned ID, a name, or an object with `id` or `name`. Prefer IDs to avoid ambiguous names.
- For evaluation, omitted `slots` keep observed equipment. Supplied `slots` replace the entire normal loadout, clearing trailing slots. Omit `ex` to keep the current expansion item. The expansion slot must already be open.
- A slot takes an owned ID, a name, or a specification such as `{"name":"…","star":4,"alv":7}`. Use `-1`, `null` or `"empty"` to clear it.
- `conditions.enemyAirPower` takes a nonnegative integer. `los.coefficient` ranges from 1 to 4. Optional `minimum` and `maximum` are nonnegative and ordered. Use map-specific checks for real route thresholds.

### Select ships or refit equipment

| Goal | Input |
| --- | --- |
| Choose ships and gear | Use a fleet recommendation. For sorties and expeditions, `fixedShipIds` requires inclusion without specifying positions. `excludedShipIds` must be disjoint. |
| Keep selected ships or slots | Use `heldSlots` with up to six entries in fleet order. Preserve gaps with `null`. Set `pin:true` for a required ship. For sorties and expeditions, `holdPosition:false` permits reordering. |
| Keep all ships in order and refit | Pass `scheme` to `recommend_normal_equipment` or `recommend_expedition_equipment`. Put the destination in `scheme.fleet` only. Both rebuild unlocked slots from empty. For practice use `equipmentOnly:true`. |
| Measure an unchanged loadout | Pass the scheme to an evaluation or simulation tool. |

For example, keep the flagship and its first item, leave position two open and pin the third ship.

```json
{
  "name": "fleet_advisor_recommend_normal_fleet",
  "arguments": {
    "snapshotId": "11111111-1111-4111-8111-111111111111",
    "area": "2-2",
    "heldSlots": [
      {"id": 1234, "pin": true, "slots": [20101], "keep": {"0": true}},
      null,
      {"id": 5678, "pin": true}
    ]
  }
}
```

`keep` keys are `"0"`–`"4"` and `"ex"`. Each retained key must be `true` and have a corresponding owned item ID or `-1` for an intentionally empty slot. Keeping equipment also retains the ship. A row without a pin or kept slot imposes no constraint on sortie or expedition search. Practice pins ships by default. Duplicate, unavailable or incompatible locks fail validation.

Sorties, practice and expeditions have separate selection and borrowing settings. With borrowing disabled, fitting uses the warehouse and the proposed fleet's own gear. Ships away on expeditions and their gear are unavailable. Manual hulls can override soft filters but must still be available. `excludeHeavyDamage` excludes both moderate and heavy damage (HP at or below 50%) from automatic selection. Treat `planningOnly` as a warning to check actual availability.

## Quests

Use the **catalog code** from `query_quests.items[].code`. For example, `"B135"` corresponds to game quest ID `235`. A known code works directly in a recommendation, even without fetching or accepting the quest.

```json
{
  "name": "fleet_advisor_query_quests",
  "arguments": {"category": "sortie", "search": "B135"}
}
```

`query_quests` reads the current quest list independently of snapshots. It may request the full list from the game when safe. If the read is deferred or interrupted, check `status` and `complete` before interpreting an empty page. Partial lists are withheld.

| Question | Fields |
| --- | --- |
| What is required? | `goals`, `fleetRequirements` and `otherRequirements`. Some catalog entries provide reference information only. |
| How far along is the player? | `state` and the game's coarse `progressFlag`. `goalDetails` adds destinations, available local counts and manual correction flags. Local counts can miss activity outside the plugin. |
| What is awarded? | `rewardDetails` separates resources, fixed rewards and choices. `rewards` and `selectRewards` preserve the game values. |

Pass up to **10 distinct** `questCodes` of the appropriate category. All selected composition requirements must hold together. Sortie codes must cover the requested area and expedition codes must cover the mission. Unknown, mismatched or unrelated codes can produce `INVALID_QUERY`.

To check composition before fitting, use `evaluate_quest_fleet` with an observed `fleet` or a complete `scheme`. Read `met` and each entry's `checks` for required and actual values. This check does not establish quest acceptance, victory or completion.

```json
{
  "name": "fleet_advisor_evaluate_quest_fleet",
  "arguments": {
    "snapshotId": "11111111-1111-4111-8111-111111111111",
    "fleet": 1,
    "questCodes": ["B135"]
  }
}
```

To refit the [quick start](#quick-start) recommendation, copy the returned `scheme` and repeat `area` and `questCodes`. Pass the concrete `routeKey` as well when retaining a specific guide. The five IDs here illustrate a complete fleet.

```json
{
  "name": "fleet_advisor_recommend_normal_equipment",
  "arguments": {
    "snapshotId": "11111111-1111-4111-8111-111111111111",
    "area": "1-2",
    "questCodes": ["B135"],
    "scheme": {"fleet": 1, "ships": [1, 2, 3, 4, 5]}
  }
}
```

## Normal maps

### Choose a route

1. Use `query_normal_maps` for destinations and static `airControl` references. Use `query_normal_map` for `routes`, `progress`, `profile.mapPreview` and `threat`. The default target is `boss`. **1-6 requires `target:"N"`**.
2. For automatic comparison, omit `routeKey` from `recommend_normal_fleet`. Search covers curated non-fishing routes in the requested or observed phase. Unknown progress uses first-phase planning without assuming unlocks. The catalog can list other phases.
3. To restrict search, pass an exact `routes[].key`. A key can identify its own phase. Seasonal fishing routes require their explicit key and the player's enabled setting.
4. Read `selectedRouteKey` and `recommendations[0]`. To inspect another result, follow `routeResults[].recommendationIndex` only when present and non-null. The index starts at 0 and `rank` starts at 1. Check `notFound` diagnostics for failed searches.

A `groupKey` links competing guide variants. Automatic ranking follows the workbench and returns a concrete winner per group when possible. A merged route represents several physical paths within one strategy. Never add probabilities across alternative fleets.

If every guide fails, automatic search can try an adaptive route. It can also do so when the best measured ordinary Boss S rate is below 20% per departure without quest constraints or forced supremacy. You can evaluate a returned adaptive plan, but cannot force adaptive search with an explicit recommendation key.

`airGoal` defaults to `superiority`. The planner may accept parity at air raids to preserve combat capability. Explicit `supremacy` stays prioritized. A six-submarine fleet on 2-3 prioritizes torpedoes. Check the actual air estimate on the returned route.

### Compare routing and combat

Keep the snapshot, scheme, area, phase, target, route and air support consistent when comparing plans. `recommend_normal_equipment` returns the refitted `scheme`, `variants`, `selectedPath`, `pathChance` and `evaluation`.

- **Routing** — `evaluate_normal_route` reports `verdict`, `probability`, `pointAssessments` and `arrival` before battle retreats. Check whether the result covers a selected path, a merged route or overall Boss arrival. Use `planning.losRequirements` and `fleetSummary.los` for each node's coefficient and threshold. `fleetSummary.air` includes route-specific aircraft losses.
- **Combat** — `simulate_normal_combat` preserves the observed or supplied equipment. Omitting `routeKey` selects an adaptive journey where available. Check `combat.status`, `combat.reasons` and `combat.samples`. A formal forecast normally uses 1,024 samples and may extend to 4,096. A combat tier alone cannot establish a win rate.

| Forecast field | Denominator and meaning |
| --- | --- |
| `rates.routeProbability` | Fraction of departures following the strategy before battle retreats |
| `rates.arrival`, `rates.retreat` | Fractions of departures reaching the target or retreating along the route. Diversions account for the remainder. |
| `rates.sVictory`, `rates.aOrBetter` | S and A-or-better victories per departure, including failed journeys in the denominator |
| `rates.bossS`, `rates.flagship` | S victories and flagship kills among target arrivals |
| `rates.nodes` | Per-node arrival, severe damage risk among visitors, formation and smoke |

Use `sVictory` to compare the chance of an S victory **per sortie**. Use `bossS` to answer how often the fleet wins S **once it arrives**. Unknown branch weights, missing data or too few samples can leave individual values or the entire `rates` object null.

## Land bases

| Task | How to pass support |
| --- | --- |
| Inspect the map's squadrons | `query_land_bases` returns `baseAreaId`, `maxSortieSquadrons` and observed `bases` with modes, slots, range and air power. Dispatch targets are unknown. |
| Search ships and aircraft together | Omit `landBases` from `recommend_normal_fleet` for automatic planning. Pass `[]` to disable support or supply a fixed plan. |
| Optimize support for fixed ships and gear | Call `recommend_land_bases` with a `scheme` or observed `fleet`. Check `status`, `warnings` and `incomplete`. |
| Reserve planes during refitting | Pass the returned compact `landBases` array to `recommend_normal_equipment`. The observed `bases` records have a different shape. |
| Compare with and without support | Call `simulate_normal_combat` with the same scheme and route. Supply `landBases` for the supported run. Omitting it here means no support. |

When automatic dispatch is available, the first recommendation includes its base plan. A candidate marked `awaitingDispatch` has a preliminary fleet comparison. Request its specific guide for a final joint assessment.

For example, if squadron 1 can reach M on 6-5, simulate sending both waves there.

```json
{
  "name": "fleet_advisor_simulate_normal_combat",
  "arguments": {
    "snapshotId": "11111111-1111-4111-8111-111111111111",
    "area": "6-5",
    "fleet": 1,
    "landBases": [{"rid": 1, "mode": 1, "targets": ["M", "M"]}]
  }
}
```

- `rid` identifies a squadron from 1 to 3 within this region. Omitted squadrons stay idle. Only sortie mode `1` accepts `targets`, up to two node IDs in wave order.
- Omit `itemIds` to retain observed aircraft or provide four owned IDs in slot order. Zero denotes an already empty slot. Counts, range and readiness come from the snapshot.
- Use available stock or reciprocal exchanges between ready squadrons in the same region. Aircraft on ships, in transfer or at other regions' bases are unavailable.

### Reproduce a resupply forecast

Copy each returned `landBases` entry intact when repeating a simulation or refitting against the same snapshot. The following options affect forecast counts only. MCP never replenishes aircraft or changes observed counts.

| Squadron option | Forecast for ready aircraft already at a base |
| --- | --- |
| Omitted or `"assumeResupply": false` | Aircraft staying in their slots keep observed counts. Aircraft moved to another slot are assumed full. |
| `"assumeResupply": true` | All ready aircraft in the squadron are assumed full. |
| `"resupplySlots": [2]` | Only the aircraft in destination slot 2 is assumed full. Other base aircraft keep their observed counts, including after swaps. |
| `"resupplySlots": []` | All base aircraft keep their observed counts, including after swaps. |

`resupplySlots` uses unique **one-based** destination `slotId` values from 1 to 4, in the same order as `itemIds`. Each selected slot must contain a ready aircraft below capacity. An invalid slot or combining `resupplySlots` and `assumeResupply` in one squadron returns `INVALID_QUERY`. Normal readiness and range checks still apply.

## Practice

Start with `query_practice_opponents`. Check `known`, `listUpdatedAt` and each opponent's `fleetUpdatedAt`. Use the returned `opponentIndex` (1–5) with the **same snapshot**. If `ships` is null, wait for normal synchronization and take a fresh snapshot. The tool omits player identities and never requests a refresh.

To train a particular flagship, pin its owned ship ID. Practice positions default to pinned. Set `pin:false` for a replaceable ship.

```json
{
  "name": "fleet_advisor_recommend_practice_fleet",
  "arguments": {
    "snapshotId": "11111111-1111-4111-8111-111111111111",
    "opponentIndex": 1,
    "heldSlots": [{"id": 1234}],
    "ownFormation": "doubleLine"
  }
}
```

- For a fixed fleet refit, supply `equipmentOnly:true` and a complete `scheme` or contiguous pinned `heldSlots`. Omit `trainingShipIds`. Only `keep` flags lock equipment.
- To measure an existing loadout, call `simulate_practice_combat` with the same opponent and `ownFormation`. Supply `fleet` or `scheme`. Fleets below four ships can only use `lineAhead`.
- Both tools estimate enemy equipment. `training.winRate` includes S/A/B and `saRate` includes S/A. `flagshipMvpRate` counts battles where the flagship survives and receives MVP, divided by all simulated battles.
- Read `training.flagshipExpectedXp` for the flagship. `experience.ships` and `experience.expectedPerShip` cover individual ships in fleet order. Expected XP incorporates rank and MVP bonuses with zero XP for a simulated sinking. Unavailable estimates remain null.

## Expeditions

Use `query_expeditions` for mission IDs, unlocks, requirements, duration and reference rewards. To find missions with the highest expected number of instant repairs per hour, use the following request.

```json
{
  "name": "fleet_advisor_query_expeditions",
  "arguments": {
    "snapshotId": "11111111-1111-4111-8111-111111111111",
    "sort": "repair"
  }
}
```

| `sort` | Expected item per hour in `missions[].itemHourly` |
| --- | --- |
| `development` | Development material (开发资材) |
| `construction` | Instant construction (高速建造材) |
| `repair` | Instant repair (高速修复材) |

These three sorts use the expedition picker's reference model for successful departures with zero sparkling ships, the minimum flagship level and the bonus drum requirement met. Only great-success-only drops are weighted by the estimated great-success probability. Results sort highest first, with ties broken by ascending mission ID. A known zero precedes `null`, which means no matching reward or insufficient data. Other sorts omit `itemHourly`. Resource estimates remain available in `income.hourly` where known.

### Plan a fleet

For fleet search and refitting, use destination fleets **2–4**. The default fleet is 2 and the default goal is `great`.

```json
{
  "name": "fleet_advisor_recommend_expedition_fleet",
  "arguments": {
    "snapshotId": "11111111-1111-4111-8111-111111111111",
    "missionId": 1,
    "fleet": 2,
    "goal": "great",
    "questCodes": ["D1"]
  }
}
```

1. Compare `goals.success` and `goals.great`. `success` targets eligibility and net income. `great` prioritizes the estimated great-success probability.
2. To keep the hulls and order, pass a candidate's `scheme`, `missionId`, `goal` and any `questCodes` to `recommend_expedition_equipment`. Put the fleet number in `scheme.fleet`.
3. Check `evaluation` on the candidate or call `evaluate_expedition` with the exact scheme. Inspect `eligible`, `checks`, `fleetBusy` and `greatSuccess` separately. An unsupplied candidate can still appear with a failing `resupply` check. The destination fleet may itself be away.
4. Use the candidate's `income.rows[].net` and `greatNet` after fuel and ammunition costs. Combat expeditions label a repair reference separately from observed losses.

### Ineligible or uncertain results

If `recommendations` is empty, `closestRecommendation` may explain the shortfall. It has `status:"closest"`, `departureReady:false` and `evaluation.eligible:false`. The same fallback can appear under a goal. If no usable draft exists, the field can be absent.

| Check | Interpretation |
| --- | --- |
| Known shortfall | Compare `actual` and `required`. `missing` gives the deficit. |
| Estimated dispatch stat | `left` is a conservative lower bound. The check passes only when that bound reaches `right`. Read `detail` for assumptions. |
| Uncertain shortfall | With `uncertain:true`, `missingToGuarantee` gives the extra confirmed contribution needed to guarantee the threshold. The actual deficit can be smaller. |

Monthly fitting reserves mandatory drums and manual slots, then checks firepower, anti-air, ASW and LoS again after fitting reward gear. Dispatch totals use expedition-specific improvement rules and conservative treatment of aircraft and equipment bonuses. Positive aircraft stats and bonuses are excluded. Known negative bonuses remain. These values differ from combat power and formula-33 LoS.

`search.rescue` indicates a wider search after initial fitting failed. `search.fitted` counts distinct hull sets that completed fitting and preview validation. The search is bounded and a closest result still needs adjustment and reevaluation.

### Support missions

For missions 33 and 34, select `shelling`, `aviation`, `asw` or `torpedo`. The standard goals default to shelling here. Read `support` on the evaluation for fleet type, target and `arrivalPercent`. `supportForecast` estimates power and hit chance **conditional on support arriving**. Aviation results can include slot attacks. Unknown hit data stays null.

## Battle events and history

These tools are independent of fleet snapshots. Event cursors and history offsets are separate.

| Tool | Scope and pagination |
| --- | --- |
| `query_battle_events` | Current verified session with MCP enabled. The latest 5,000 summaries stay in memory. Poll with `cursor`. |
| `query_battle_history` | Saved summaries for the current account, newest first. Follow `nextOffset` as `offset`. The optional time window is `[from,to)` in epoch milliseconds. |
| `query_saury_history` | Seasonal observations by area, for example `{"area":"1-5"}`. Inspect samples, confirmed drops and recent trends by point. No samples leave the drop rate unknown. |

### Poll live events

1. Without a cursor, request the latest page (default 20, maximum 100). Read `items` oldest first. Continue with `nextCursor` while `hasMore`, then retain the cursor for the next poll.
2. Check `status` (`recording`, `not_ready` or `disabled`), `gap` and `observationErrors`. A rising error count can indicate missing events even when `gap` is null.
3. A `session_reset` gap returns the newest page of the new session. A `history_truncated` gap resumes at the oldest retained event. Disabling MCP, restarting or signing in again clears the buffer.

Group events by `runId` and order by `seq`. `observedAt` records observation time. `type` is `sortie_start`, `node`, `day`, `night`, `result` or `return`. Check `mode`, `fleet`, `area`, numeric `node` and `partial`. Details may include rank, one-based MVP positions, drops and damage simulated by poi.

### Read saved observations

Battle history and the seasonal view have separate opt-in settings. `disabled` means the feature is off. `not_ready` indicates an unverified session or unavailable archive. Queries do not enable recording, import records or expose raw files and private opponent profiles.

Battle history includes nodes, outcomes and forecasts. A rank filter affects displayed rows only. `calibration` compares matched, eligible forecasts with outcomes across all ranks in the selected map and time window.

## Protocol reference

### Transport and discovery

The server listens only on `127.0.0.1`, validates `Host` and rejects browser requests carrying `Origin`. A remote client's own loopback address cannot reach poi. There is no token, stdio adapter or fallback port. Disabling MCP stops the service.

Use one JSON-RPC 2.0 message per POST to `/mcp`. Send `initialize`, then `notifications/initialized`. Discover tools with `tools/list` and invoke them with `tools/call`. The server returns JSON and accepts notifications with HTTP 202. There are no sessions, batches or GET event streams. Allow several minutes for complex recommendations.

| Identifier | Where to read it |
| --- | --- |
| Plugin version | `initialize` → `result.serverInfo.version` for `poi-plugin-fleet-advisor` |
| MCP protocol | `initialize` → `result.protocolVersion`. Default `2026-07-28`. Also supported are `2025-03-26`, `2025-06-18` and `2025-11-25`. |
| Fleet Advisor contract | `get_contract` returns version `2`, `schemeSchema`, semantics, workflows and limits. `resources/list` and `resources/read` expose the same contract at `poi-plugin-fleet-advisor://contract/v2`. |

A [Streamable HTTP client](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/docs/specification/2026-07-28/basic/transports/streamable-http.mdx) handles these headers. Use the negotiated protocol version on subsequent calls.

```http
Content-Type: application/json
Accept: application/json, text/event-stream
MCP-Protocol-Version: 2026-07-28
```

### Errors and recovery

For a readiness problem, inspect `get_status`. Check `dataReason`, `activeJobId`, `mcpHttp` and `capabilities` before retrying. `experimentalSettings.performanceDebug` reports a local diagnostic logging flag. MCP cannot change it.

For `result.isError:true`, read `result.structuredContent.error`. Use `code`, `message`, `details`, `retryable` and `nextAction`. Unknown parameters are rejected. Keep numbers, booleans and arrays in their declared types.

| Failure | Next step |
| --- | --- |
| `STORE_NOT_READY` | Wait for poi to observe the required data and recheck `get_status`. |
| `SNAPSHOT_EXPIRED` | Capture a new snapshot and restart the comparison with fresh IDs and cursors. |
| `INVALID_QUERY` | Check the tool's allowed fields, quest category, target and constraints. Correct the request before retrying. |
| `INVALID_SCHEME` | Check fleet number, ordered hulls, instance ownership, equipment compatibility and duplicate allocations. |
| `BUSY` | Let the current job finish before retrying. |
| `PERMISSION_DENIED` | Check MCP availability and the player's settings. |
| JSON-RPC error | Verify the method and full tool name against discovery. |
| HTTP 403 | Use a local MCP client and check the loopback host and origin policy. |
| HTTP 405 | Send a POST request to `/mcp`. |
| HTTP 413 | Reduce the request size. |

### Verification

Run `npm test` for offline protocol, schema, constraint and local HTTP checks. For an optional read-only connection check, set `POI_FLEET_ADVISOR_MCP_URL` if needed and run `node tools/live/smoke-mcp.mjs`. The check reports counts without fitting or changing fleets.

### Complete tool catalog

The following tables are generated from runtime definitions. Use `tools/list` for nested schemas and `get_contract` for complete fleet semantics. After changing a tool, run `node tools/dev/generate-mcp-reference.js`. Tests check the generated section for drift.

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
| `sort` | `number` / `short` / `long` / `fuel` / `ammo` / `steel` / `bauxite` / `development` / `construction` / `repair` | no | Default number. Resources sort by reference net hourly income. development, construction and repair sort by expected items per hour (itemHourly), highest first, unknown last. |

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
| `landBases` | array<object> | no | Fixed dispatch. Reuse returned landBases including assumeResupply or resupplySlots. Omitted teams stay idle. An empty array disables air support. maxItems=3 |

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
| `landBases` | array<object> | no | Fixed dispatch. Reuse returned landBases including assumeResupply or resupplySlots. Omitted teams stay idle. An empty array disables air support. maxItems=3 |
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
| `landBases` | array<object> | no | Fixed dispatch. Reuse returned landBases including assumeResupply or resupplySlots. Omitted teams stay idle. An empty array disables air support. maxItems=3 |

<!-- END GENERATED TOOL REFERENCE -->
