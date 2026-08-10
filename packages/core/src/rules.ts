import type { RuleConfig } from "./types.js";

export const DEFAULT_RULES: RuleConfig = {
  fly: true,
  headJump: true,
  nagashiMangan: true,
  ippatsu: true,
  uraDora: true,
  kanDora: true,
  daiminkanPao: true,
  redFives: 4,
  startingPoints: 25_000,
  returnPoints: 30_000,
  hill: 20_000,
  roundLimit: 8,
};

export function resolveRules(overrides?: { [K in keyof RuleConfig]?: RuleConfig[K] | undefined }): RuleConfig {
  const defined = Object.fromEntries(Object.entries(overrides ?? {}).filter(([, value]) => value !== undefined)) as Partial<RuleConfig>;
  return { ...DEFAULT_RULES, ...defined };
}
