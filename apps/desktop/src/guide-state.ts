import { useMemo, useSyncExternalStore } from "react";
import { guideRaw, parseGuide, readGuide, saveGuide, tourSteps, watchGuide, type GuideLevel, type GuideState } from "./guide.ts";

export function useGuide(profileId: string): GuideState {
  const raw = useSyncExternalStore(watchGuide, () => guideRaw(profileId));
  return useMemo(() => parseGuide(raw), [raw]);
}
/** Starts the tour for a level, or continues the one the user left on that level. */
export function startTour(profileId: string, level: GuideLevel): void {
  const { level: before, tour } = readGuide(profileId), steps = tourSteps(level);
  const resume = before === level && tour?.status === "left" && steps.some((step) => step.id === tour.step);
  saveGuide(profileId, { level, tour: { status: "active", step: resume ? tour.step : steps[0]!.id } });
}
