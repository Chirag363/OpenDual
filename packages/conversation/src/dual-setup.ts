// Setting up the owner's Dual: the same suggestions, choices and wording on the desktop and the phone.
import { byArea, DEFAULT_COUNTERPART_ID, type Area, type Dual, type Profession, type SetupDual, type Traits } from "@opendual/protocol";

/** One suggested bot, and whether the owner wants it. */
export interface PlanBot { id: string; job: string; areaId: string; on: boolean; files: "none" | "read" | "write"; web: boolean }
/** What the owner has chosen so far. Nothing exists on the host until they finish. */
export interface Plan { profession: string; title: string; standards: string; never: string; voice: Traits; areas: Area[]; bots: PlanBot[] }

export const planBot = (id: string, job: string, areaId: string, on = true): PlanBot => ({ id, job, areaId, on, files: "none", web: false });

/** A profession's suggestions, with the first job in each area ticked. Rules and voice already chosen are kept. */
export function planFor(profession: Profession, newId: () => string, current?: Plan): Plan {
  const areas = profession.areas.map(({ name, jobs }) => ({ id: newId(), name, jobs }));
  return {
    profession: profession.id, title: profession.id === "other" ? "" : profession.title, standards: profession.standards, never: current?.never ?? "",
    voice: current?.voice ?? { tone: 50, detail: 50, initiative: 50 }, areas: areas.map(({ id, name }) => ({ id, name })),
    bots: areas.flatMap(({ id: areaId, jobs }) => jobs.map((job, index) => planBot(newId(), job, areaId, index === 0))),
  };
}

/** The bots that will be created: ticked, and in an area that was kept. */
export const chosenBots = (plan: Plan): PlanBot[] => plan.bots.filter(({ on, areaId }) => on && plan.areas.some(({ id }) => id === areaId));

/** What the host gets: only the ticked bots, and only the access the owner turned on. */
export function setupInput(plan: Plan, folder: string | null): SetupDual {
  const { bots: _bots, ...dual } = plan;
  return {
    dual: { ...dual, title: plan.title.trim(), standards: plan.standards.trim(), never: plan.never.trim(), areas: plan.areas.map(({ id, name }) => ({ id, name: name.trim() })) },
    bots: chosenBots(plan).map(({ id, job, areaId, files, web }) => ({
      id, templateId: job, areaId, ...(folder && files !== "none" && { workspace: { root: folder, access: files } }), ...(web && { web: true }),
    })),
  };
}

/** Why the areas cannot be saved as they are, or an empty string. */
export function areaProblem(areas: readonly Pick<Area, "name">[]): string {
  const names = areas.map(({ name }) => name.trim().toLowerCase());
  if (!names.length) return "Keep at least one area.";
  if (names.some((name) => !name)) return "Give each area a name.";
  return new Set(names).size < names.length ? "Two areas have the same name." : "";
}

type VoiceOption = readonly [value: number, text: string];
/** How the Dual works and speaks, as choices in words. Each is stored as a point on the matching 0 to 100 dial. */
export const voiceChoices: readonly { key: keyof Traits; title: string; options: readonly VoiceOption[] }[] = [
  { key: "tone", title: "How should it talk to you?", options: [[20, "Gently"], [50, "Plainly"], [85, "Directly"]] },
  { key: "detail", title: "How much should it say?", options: [[20, "Only the point"], [50, "Enough to act on"], [85, "The full reasoning"]] },
  { key: "initiative", title: "When it sees a next step?", options: [[20, "Do only what I ask"], [50, "Suggest it"], [85, "Prepare it for me"]] },
];
/** The choice a saved dial value shows as. */
export const nearestChoice = (options: readonly VoiceOption[], value: number): number =>
  options.reduce((best, option) => Math.abs(option[0] - value) < Math.abs(best[0] - value) ? option : best)[0];

/** The same news in the chosen voice, so the owner hears the difference before saving. */
export function voiceSample({ tone, detail, initiative }: Traits): string {
  return [
    tone > 65 ? "This isn't ready." : tone < 35 ? "This is close, and one thing needs another look." : "One thing needs fixing first.",
    detail < 35 ? "The save can fail silently."
      : detail > 65 ? "The save can fail silently: the error is ignored, so people see \"Saved\" while their work is lost. It happens whenever the disk is full or the connection drops, and nothing records it."
        : "The save can fail silently, so people see \"Saved\" while their work is lost.",
    initiative > 65 ? "I've prepared the fix for you to look at." : initiative < 35 ? "" : "I'd fix that before anything else. Shall I?",
  ].filter(Boolean).join(" ");
}

/** The Dual first, then each area that has bots, then the bots in no area. */
export function dualGroups<T extends { id: string; areaId?: string | null }>(people: readonly T[], dual: Pick<Dual, "title" | "areas"> | null | undefined): { key: string; label: string; items: T[] }[] {
  const main = people.filter(({ id }) => id === DEFAULT_COUNTERPART_ID);
  const bots = byArea(people.filter(({ id }) => id !== DEFAULT_COUNTERPART_ID), dual).filter(({ items }) => items.length);
  return [
    ...(main.length ? [{ key: "dual", label: "Your Dual", items: main }] : []),
    ...bots.map(({ area, items }) => ({ key: area?.id ?? "other", label: area?.name ?? (dual ? "Other bots" : "Bots"), items })),
  ];
}
