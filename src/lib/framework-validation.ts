/** Beyond this one topic decides the whole score; far beyond it the sums no longer fit a number and no round could be scored. */
export const MAX_WEIGHT = 1000;

export interface FrameworkTopicInput {
  id: number;
  name: string;
  metric: string | null;
  min: number | null;
  max: number | null;
  weight: number;
}

export interface FrameworkCompInput {
  id: number;
  name: string;
  target: number;
}

export interface FrameworkTargetUpdate {
  id: number;
  target: number;
}

export interface FrameworkTopicUpdate {
  id: number;
  weight: number;
  min: number | null;
  max: number | null;
}

export interface FrameworkMappingUpdate {
  topicId: number;
  competencyId: number;
  weight: number;
}

export type FrameworkValidationResult =
  | {
      ok: true;
      targets: FrameworkTargetUpdate[];
      topicUpdates: FrameworkTopicUpdate[];
      mappings: FrameworkMappingUpdate[];
    }
  | { ok: false; errors: string[] };

type ParsedNum =
  | { kind: "blank" }
  | { kind: "value"; value: number }
  | { kind: "invalid" };

function readOptionalNumber(formData: FormData, key: string): ParsedNum {
  const raw = formData.get(key);
  if (raw === null) return { kind: "blank" };
  const s = String(raw).trim();
  if (s === "") return { kind: "blank" };
  const v = Number(s);
  return Number.isFinite(v) ? { kind: "value", value: v } : { kind: "invalid" };
}

/**
 * Validates framework editor submissions before opening a DB transaction.
 * Blank fields keep their existing values instead of turning into 0 (D-42, Lane C #2).
 */
export function validateFrameworkForm(
  formData: FormData,
  topics: FrameworkTopicInput[],
  comps: FrameworkCompInput[],
): FrameworkValidationResult {
  const errors: string[] = [];
  const targets: FrameworkTargetUpdate[] = [];
  const topicUpdates: FrameworkTopicUpdate[] = [];
  const mappings: FrameworkMappingUpdate[] = [];

  for (const c of comps) {
    const parsed = readOptionalNumber(formData, `t_${c.id}`);
    if (parsed.kind === "blank") {
      targets.push({ id: c.id, target: c.target });
    } else if (parsed.kind === "invalid" || parsed.value < 0 || parsed.value > 100) {
      errors.push(`เป้าหมายทักษะ "${c.name}" ต้องเป็นตัวเลข 0–100`);
    } else {
      targets.push({ id: c.id, target: parsed.value });
    }
  }

  for (const t of topics) {
    let weight = t.weight;
    const wParsed = readOptionalNumber(formData, `w_${t.id}`);
    if (wParsed.kind === "invalid" || (wParsed.kind === "value" && (wParsed.value <= 0 || wParsed.value > MAX_WEIGHT))) {
      errors.push(`น้ำหนักของ "${t.name}" ต้องมากกว่า 0 และไม่เกิน ${MAX_WEIGHT}`);
    } else if (wParsed.kind === "value") {
      weight = wParsed.value;
    }

    let min = t.min;
    let max = t.max;
    if (t.metric) {
      const minParsed = readOptionalNumber(formData, `min_${t.id}`);
      const maxParsed = readOptionalNumber(formData, `max_${t.id}`);
      const minBad = minParsed.kind === "invalid" || (minParsed.kind === "value" && minParsed.value < 0);
      const maxBad = maxParsed.kind === "invalid" || (maxParsed.kind === "value" && maxParsed.value < 0);
      if (minBad || maxBad) {
        errors.push(`เกณฑ์ min/max ของ "${t.name}" ต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป`);
      } else {
        if (minParsed.kind === "value") min = minParsed.value;
        if (maxParsed.kind === "value") max = maxParsed.value;
        if (min == null || max == null || max <= min) {
          errors.push(`หัวข้อ "${t.name}": ค่า max ต้องมากกว่า min`);
        }
      }
    }

    topicUpdates.push({ id: t.id, weight, min, max });

    for (const c of comps) {
      const mParsed = readOptionalNumber(formData, `map_${t.id}_${c.id}`);
      if (mParsed.kind === "value" && mParsed.value > 0 && mParsed.value <= 100) {
        mappings.push({ topicId: t.id, competencyId: c.id, weight: mParsed.value / 100 });
      }
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, targets, topicUpdates, mappings };
}
