/** A database id from a form; 0 when it is missing or not a valid id, which never matches a row. */
export const formId = (v: FormDataEntryValue | null) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n < 2 ** 31 ? n : 0;
};

/** Postgres refuses anything else for a uuid column, so check before asking it. */
export const isUuid = (s: string) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);

/** Typed text without the NUL character, which Postgres refuses to store. */
export const cleanText = (s: string) => s.replaceAll("\u0000", "").trim();
