import {
  CityKey,
  RelocationState,
  ScoredNeighbourhood,
  MovingCostBreakdown,
  RelocationVerdict,
  WorkplaceHub,
} from '../../types';
import { RouteInfo } from '../../services/routingService';
import { EvaluatedRelocationVerdict } from '../../services/verdictCalculator';

export interface WireframeScreenProps {
  state: RelocationState;
  onUpdateState: (updates: Partial<RelocationState>) => void;
  onNavigate: (screenIndex: number) => void;
  scoredNeighbourhoods: ScoredNeighbourhood[];
  chosenNeighbourhood: ScoredNeighbourhood;
  movingCosts: MovingCostBreakdown;
  verdict: EvaluatedRelocationVerdict | null;
  routeMap?: Map<string, RouteInfo>;
  onRouteLoaded?: (areaName: string, route: RouteInfo) => void;
  candidateWp?: WorkplaceHub | null;
  onSelectCandidateWp?: (wp: WorkplaceHub) => void;
  onStartNewPlan?: () => void;
  onResumePlan?: () => void;
  onSelectDestination?: (cityKey: CityKey) => void;
  onRestoreState?: (snapshot: RelocationState) => void;
}
