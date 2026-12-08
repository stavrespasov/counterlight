# Data contracts v1

UTF-8 JSON, camelCase. IDs are ASCII `[A-Za-z0-9][A-Za-z0-9_-]{0,47}`; IDs are case-sensitive and compare ordinally. Unknown properties, repeated object keys, nonintegral numbers, invalid UTF-8, trailing data and non-finite numeric literals fail validation. A field marked optional is absent when not used; explicit null is legal only where stated. Request limits: 1 MiB UTF-8 JSON, max nesting depth 24. Return errors using the structured envelope, not arbitrary managed exception strings.

## Scenario object

```json
{
  "schemaVersion": 1,
  "id": "blind-spot",
  "width": 7,
  "worlds": [
    {"id":"r0","classId":"rule-0","rule":0,"initial":"0000000"},
    {"id":"r128","classId":"rule-128","rule":128,"initial":"0000000"}
  ],
  "probes": [
    {"id":"no-edit","edits":[],"tick":1,"cell":3,"cost":1},
    {"id":"activate","edits":[{"cell":2,"value":1},{"cell":3,"value":1},{"cell":4,"value":1}],"tick":1,"cell":3,"cost":1}
  ],
  "observations": [{"probeId":"no-edit","outcome":0}]
}
```

Fields required; arrays may be empty except `worlds` (1..64). Width 3..64. Each `worlds[].id` unique in its array; class IDs may repeat and are user-defined. Rule integer 0..255; `initial` is exactly width ASCII bits where index j = cell j. Probe IDs unique across probes (0..128). Probe ticks 0..64; observed/read cell and edited cells in [0,width); edit value and outcome are integers 0 or 1; each edited cell appears once per probe; cost 1..1000. At most one observation per probe ID, all IDs must resolve. Contradictions across different observed probes are valid model inputs and can yield `inconsistent`. Identical laws or identical probes with distinct IDs are permitted and not silently collapsed.

Normalize worlds by id, probes by id, observations by probeId, edits by cell. Preserve top-level and nested field order shown in example. Hash SHA-256 of compact normalized UTF-8 scenario bytes without BOM or trailing newline: `scenarioDigest` is lower-case 64 hex digits. Comparable IDs and all normalized input strings are ASCII, so compact writer output is canonical; emit literal integers with no leading zeros. Bit masks in proof/policy are strings of 16 lower-case hex digits without 0x prefix, bit j at position j in sorted world order. Never send masks as JSON numbers.

## Request envelope

```ts
type Request =
  | {schemaVersion:1; requestId:string; op:"solve"; payload:{scenario:Scenario; limits?:Limits}}
  | {schemaVersion:1; requestId:string; op:"verify"; payload:{scenario:Scenario; claimed:SolveResult; limits?:Limits}}
  | {schemaVersion:1; requestId:string; op:"simulate"; payload:{scenario:Scenario; worldId:string; probeId:string}};
type Limits = {adaptiveStates:number;staticNodes:number;certificateBytes:number};
```

Request IDs follow same ID rule; host may use `run-123`. If limits omitted use `{adaptiveStates:50000,staticNodes:100000,certificateBytes:1048576}`. All are positive integers and may only lower those defaults in v1. The certificate budget bounds combined compact UTF-8 certificate bytes; adaptive is reserved first, static uses the remainder. Embedded verify requests may exceed the normal scenario-message budget; cap full verify request at 3 MiB while its embedded normalized scenario still obeys 1 MiB. Verify budgets count nodes read, including small static subset enumeration; when its cap prevents a conclusion, return a valid response with `verdict:"inconclusive"`. The calling UI may display its locally validated data but not mark it verified. Measurement durations are not part of this contract.

## Results and errors

```ts
type ErrorCode = "BAD_JSON"|"BAD_SCHEMA"|"BAD_SCENARIO"|"UNKNOWN_ID"|
                 "INPUT_TOO_LARGE"|"CANCELLED"|"INTERNAL";
type Response =
  | {schemaVersion:1;requestId:string;ok:true;result:SolveResult|VerifyResult|SimulateResult}
  | {schemaVersion:1;requestId:string;ok:false;error:{code:ErrorCode;path:string;message:string}};
type Mask = string;
type PlanNode = {mask:Mask;classId:string}|{mask:Mask;probeId:string;zero:Mask;one:Mask};
type AdaptivePlan = {root:Mask;nodes:PlanNode[]};
type StaticPlan = {probeIds:string[]};
type Certificate =
  | {kind:"witness";worldIds:[string,string]}
  | {kind:"bellman";values:{mask:Mask;cost:number}[]}
  | {kind:"staticEnumerated"}
  | {kind:"staticProof";tokens:("cost"|"uncoverable"|"skipEmpty"|"branch")[]};
type Objective<P> = {
  status:"optimal"|"impossible"|"bounded"|"notNeeded"|"inconsistent";
  lowerBound:number|null; upperBound:number|null;
  plan?:P; certificate?:Certificate;
  reason?:"stateLimit"|"nodeLimit"|"certificateLimit"|"verificationLimit";
};
type SolveResult = {
  scenarioDigest:string; activeWorldIds:string[];
  adaptive:Objective<AdaptivePlan>; staticPanel:Objective<StaticPlan>;
  baselines:{adaptiveCost:number|null;staticCost:number|null};
  stats:{predictions:number;adaptiveStates:number;staticNodes:number;certificateBytes:number};
};
type VerifyResult = {
  scenarioDigest:string; verdict:"valid"|"invalid"|"inconclusive";
  objectives:{adaptive:"valid"|"invalid"|"inconclusive";staticPanel:"valid"|"invalid"|"inconclusive"};
  issues:{path:string;message:string}[];
};
type SimulateResult = {
  scenarioDigest:string;worldId:string;probeId:string;outcome:0|1;rows:string[];
};
```

`path` is a JSON Pointer or empty for a request-level failure. If even the request id is malformed/absent, use `invalid-request`. On simulate, rows are time-ordered t=0 (after edits) through t=probe.tick inclusive. Outcome is the last row's designated cell. `predictions` counts world × probe columns built for solve, not verifier or display simulations. Static node count includes proof generation but not the independent verifier. In plan and Bellman tables, nodes/values are strictly mask-sorted; node kind inferred from exclusive properties in union. Static probe IDs are sorted and unique. Witness world IDs sorted; identical pair may be present in both objectives. Stats report local solver work, not trust evidence.

- `optimal`: bounds equal; validated plan and appropriate proof present.
- `bounded`: lower is nonnegative; upper equals independently replayable plan cost or null with no plan. No exact certificate. Reason mandatory. Safe lower bound is as documented in [algorithms](ALGORITHMS.md).
- `notNeeded`: both bounds 0; no plan or proof, recompute terminal class directly.
- `impossible`: both bounds null and no plan; witness required.
- `inconsistent`: both bounds null, no plan/certificate; active world list empty.

Certificate budgets, deterministic counters and schema are versioned. Do not compare or splice results from different digests. Native and WASM shells use identical payloads; CLI request construction is documented in [backend specification](BACKEND_SPECIFICATION.md).
