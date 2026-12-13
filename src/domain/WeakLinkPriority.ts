import type { AuditedHypertrophyRegion } from "./BiomechanicsCatalogV3";
import type { BalanceAxis, PatternKey } from "./WeakLinkAnalyzer";

const priorityRegions: Record<PatternKey, readonly AuditedHypertrophyRegion[]> = {
  bench: ["chest_mid_lower", "chest_upper"],
  row: ["upper_back", "delt_rear"],
  ohp: ["delt_mid", "chest_upper"],
  vpull: ["lats"],
  squat: ["quads_vasti", "quads_rectus_femoris"],
  hinge: ["hams_hinge", "hams_knee_flexion"],
};

export function weakLinkPriorityRegions(axes: readonly BalanceAxis[]): AuditedHypertrophyRegion[] {
  return [...new Set(axes.flatMap(({ laggingKey }) => laggingKey ? priorityRegions[laggingKey] : []))];
}
