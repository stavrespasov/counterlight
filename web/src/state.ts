import type { Report, Scenario, Verified } from './contracts';

export type Snapshot = { revision: number; scenario: Scenario; report: Report; verified?: Verified };
type Previous = { draft: Scenario; fixture: string; dirty: boolean };
export type State = Previous & { revision: number; history: Previous[]; snapshot?: Snapshot };
export type Action =
  { type: 'change'; scenario: Scenario; fixture?: string; clean?: boolean } |
  { type: 'touch' } | { type: 'undo' } |
  { type: 'submit'; revision: number; scenario: Scenario; report: Report } |
  { type: 'verified'; revision: number; verified: Verified };

export function reduce(state: State, action: Action): State {
  switch (action.type) {
    case 'change': {
      const previous = { draft: state.draft, fixture: state.fixture, dirty: state.dirty };
      return { ...state, draft: action.scenario, fixture: action.fixture ?? state.fixture, dirty: !action.clean,
        revision: state.revision + 1, history: [...state.history.slice(-19), previous] };
    }
    case 'touch':
      return { ...state, dirty: true, revision: state.revision + 1 };
    case 'undo': {
      const previous = state.history.at(-1);
      return previous ? { ...state, ...previous, history: state.history.slice(0, -1), revision: state.revision + 1 } : state;
    }
    case 'submit':
      if (state.revision !== action.revision) return state;
      return { ...state, snapshot: { revision: action.revision, scenario: action.scenario, report: action.report } };
    case 'verified':
      if (state.revision !== action.revision || state.snapshot?.revision !== action.revision) return state;
      return { ...state, snapshot: { ...state.snapshot, verified: action.verified } };
  }
}
