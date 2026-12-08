export type Bit = 0 | 1;
export type World = { id: string; classId: string; rule: number; initial: string };
export type Edit = { cell: number; value: Bit };
export type Probe = { id: string; edits: Edit[]; tick: number; cell: number; cost: number };
export type Observation = { probeId: string; outcome: Bit };
export type Scenario = {
  schemaVersion: 1;
  id: string;
  width: number;
  worlds: World[];
  probes: Probe[];
  observations: Observation[];
};
export type Limits = { adaptiveStates: number; staticNodes: number; certificateBytes: number };
export type Node = { mask: string; classId: string } |
  { mask: string; probeId: string; zero: string; one: string };
export type AdaptivePlan = { root: string; nodes: Node[] };
export type StaticPlan = { probeIds: string[] };
export type Certificate = { kind: 'witness'; worldIds: [string, string] } |
  { kind: 'bellman'; values: { mask: string; cost: number }[] } |
  { kind: 'staticEnumerated' } | { kind: 'staticProof'; tokens: string[] };
export type Objective<P> = {
  status: 'optimal' | 'bounded' | 'impossible' | 'inconsistent' | 'notNeeded';
  lowerBound: number | null;
  upperBound: number | null;
  plan?: P;
  certificate?: Certificate;
  reason?: 'stateLimit' | 'nodeLimit' | 'certificateLimit' | 'verificationLimit';
};
export type Report = {
  scenarioDigest: string;
  activeWorldIds: string[];
  adaptive: Objective<AdaptivePlan>;
  staticPanel: Objective<StaticPlan>;
  baselines: { adaptiveCost: number | null; staticCost: number | null };
  stats: { predictions: number; adaptiveStates: number; staticNodes: number; certificateBytes: number };
};
type Verdict = 'valid' | 'invalid' | 'inconclusive';
export type Verified = {
  scenarioDigest: string; verdict: Verdict; objectives: { adaptive: Verdict; staticPanel: Verdict };
  issues: { path: string; message: string }[];
};
export type Trace = { scenarioDigest: string; worldId: string; probeId: string; outcome: Bit; rows: string[] };
export type Operations = {
  solve: { input: { scenario: Scenario; limits?: Limits }; output: Report };
  verify: { input: { scenario: Scenario; claimed: unknown; limits?: Limits }; output: Verified };
  simulate: { input: { scenario: Scenario; worldId: string; probeId: string }; output: Trace };
};
export type Reply<T> =
  { schemaVersion: 1; requestId: string; ok: true; result: T } |
  { schemaVersion: 1; requestId: string; ok: false; error: { code: string; path: string; message: string } };
