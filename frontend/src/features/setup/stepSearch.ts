export const stepSlugs = { areas: "verein", people: "personen", members: "mitglieder", channels: "kanaele", permissions: "rechte", done: "fertig" } as const;

export type StepKey = keyof typeof stepSlugs;

type SetupSearch = { schritt?: (typeof stepSlugs)[StepKey] };

export const validateSetupSearch = ({ schritt }: Record<string, unknown>): SetupSearch => {
  const slug = Object.values(stepSlugs).find((s) => s === schritt);
  return slug ? { schritt: slug } : {};
};
