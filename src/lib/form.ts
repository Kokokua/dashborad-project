/** A database id from a form; 0 when it is missing or not a valid id, which never matches a row. */
export const formId = (v: FormDataEntryValue | null) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n < 2 ** 31 ? n : 0;
};

/** Typed text without the NUL character, which Postgres refuses to store. */
export const cleanText = (s: string) => s.replaceAll("\u0000", "").trim();
