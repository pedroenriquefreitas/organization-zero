import type { Draft, Group } from "../../shared/model.ts";

export type TeamDraft = Group & Pick<Draft, "rules">;
/** The same content, in whatever order it was written. */
export const equal = (a: object | undefined, b: object) => !!a && [a, b].map((x) => JSON.stringify(Object.entries(x).filter(([, v]) => v !== undefined).sort(([k], [l]) => k.localeCompare(l)))).every((x, _, all) => x === all[0]);
/** Only what is different, so saving touches nothing else. */
export function toApply(base: TeamDraft, d: TeamDraft) {
  const changed = <T extends { id: string }>(was: T[], now: T[]) => now.filter((x) => !equal(was.find((y) => y.id === x.id), x));
  const gone = (was: { id: string }[], now: { id: string }[]) => was.map((x) => x.id).filter((id) => !now.some((y) => y.id === id));
  return { shape: { structure: d.structure, coordinator: d.coordinator, director: d.director },
    employees: changed(base.employees, d.employees), jobs: changed(base.jobs, d.jobs), leaving: gone(base.employees, d.employees), endingJobs: gone(base.jobs, d.jobs),
    rules: d.rules.filter((r) => !base.rules.some((x) => x.text === r.text)) };
}
