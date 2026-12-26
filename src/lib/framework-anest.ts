// Anest Sim scoring framework, transcribed from anetsim/Anest score.xlsx ("Score Caculation").
// min/max = the "Retry range" columns (D/E). Topics marked "*จำนวนครั้งการย้าย" use metric "move".
// Assumptions to confirm with อาจารย์ (see docs): PACU "รวมกัน 0-4" = combined retries of the
// two sub-questions, range 0–4; sub-items average into their topic; all weights 1.

export interface TopicSeed {
  code: string;
  name: string;
  metric?: "retry" | "move";
  min?: number;
  max?: number;
  children?: TopicSeed[];
}

export interface PhaseSeed {
  code: string;
  name: string;
  topics: TopicSeed[];
}

const leaf = (code: string, name: string, min: number, max: number, metric: "retry" | "move" = "retry"): TopicSeed =>
  ({ code, name, metric, min, max });

export const ANEST_PHASES: PhaseSeed[] = [
  {
    code: "pre_eval",
    name: "Preanesthetic evaluation",
    topics: [
      {
        code: "history_taking", name: "History taking", children: [
          leaf("ht_personal", "ประวัติส่วนตัว", 1, 4),
          leaf("ht_meds", "ยาที่ใช้ปัจจุบัน", 1, 4),
          leaf("ht_general", "สุขภาพและลักษณะทั่วไป", 1, 4),
        ],
      },
      {
        code: "physical_exam", name: "ตรวจสอบทางกายภาพ", children: [
          leaf("pe_physical", "Physical examination", 0, 1),
          leaf("pe_lab", "Lab and investigation", 0, 1),
          leaf("pe_airway", "Airway evaluation", 0, 5),
        ],
      },
      leaf("pre_summary", "Preanesthetic evaluation summary", 0, 4),
      leaf("anxiolytic", "Anxiolytic prescription", 1, 4),
      leaf("consent", "Information consent", 1, 6, "move"),
      leaf("npo", "NPO time", 0, 3),
    ],
  },
  {
    code: "preop",
    name: "Preoperative",
    topics: [
      leaf("who_checklist", "WHO Surgical safety checklist", 3, 12, "move"),
      leaf("monitor_preop", "Monitoring for preoperative", 0, 4),
      {
        code: "intubation", name: "Intubation", children: [
          leaf("airway_equipment", "Airway equipment", 0, 3),
          leaf("laryngoscope_blade", "Laryngoscopic blade", 0, 3),
        ],
      },
      {
        code: "induction", name: "Induction", children: [
          leaf("induction_agent", "Anesthetic for induction", 0, 4),
          leaf("muscle_relaxant", "Muscle relaxant", 0, 4),
        ],
      },
      leaf("volatile", "Volatile anesthetic", 0, 4),
      leaf("fluid_periop", "Perioperative fluid management", 0, 4),
    ],
  },
  {
    code: "periop",
    name: "Perioperative",
    topics: [1, 2, 3].map((n): TopicSeed => ({
      code: `event${n}`,
      name: `Intraoperative event ${n}`,
      children: [
        leaf(`event${n}_dx`, "Provisional diagnosis", 0, 4),
        leaf(`event${n}_mx`, "Proper management", 0, 4),
      ],
    })).concat([leaf("reversal", "Reversal agent", 0, 3)]),
  },
  {
    code: "postop",
    name: "Postoperative",
    topics: [
      leaf("monitor_postop", "Monitoring for postoperative", 0, 3),
      leaf("o2_postop", "Postoperative oxygen supplementation", 0, 3),
      leaf("fluid_postop", "Postoperative fluid management", 0, 4),
      {
        code: "pacu_admit", name: "Recovery score on PACU admission", children: [
          leaf("pacu_admit_order", "จัดเรียง Recovery score", 8, 15, "move"),
          leaf("pacu_admit_assess", "คำนวณคะแนน + Discharge ได้หรือไม่", 0, 4),
        ],
      },
      leaf("pacu_discharge", "Recovery score on PACU discharge", 0, 4),
      {
        code: "postop_care", name: "Postoperative care", children: [
          leaf("analgesic", "Analgesic", 0, 3),
          leaf("antiemetic", "Antiemetic", 0, 3),
          leaf("antidote", "Antidote", 0, 1),
        ],
      },
    ],
  },
];

export const COMPETENCIES = [
  { code: "assessment", short_name: "ประเมินผู้ป่วย", name: "ประเมินผู้ป่วย", name_en: "Patient assessment",
    description: "ซักประวัติ ตรวจร่างกาย ประเมิน airway, ASA และ NPO" },
  { code: "pharmacology", short_name: "การใช้ยา", name: "การใช้ยา", name_en: "Pharmacology & dosing",
    description: "เลือกยาและขนาดยา: anxiolytic, induction, muscle relaxant, volatile, reversal, ยาหลังผ่าตัด" },
  { code: "airway", short_name: "Airway", name: "Airway และการช่วยหายใจ", name_en: "Airway & ventilation",
    description: "ประเมิน airway, อุปกรณ์ใส่ท่อช่วยหายใจ และการให้ออกซิเจน" },
  { code: "monitoring", short_name: "Monitoring/สารน้ำ", name: "Monitoring และสารน้ำ", name_en: "Monitoring & fluids",
    description: "เลือก monitor ที่จำเป็นและให้สารน้ำอย่างเหมาะสม" },
  { code: "crisis", short_name: "ภาวะวิกฤต", name: "จัดการภาวะวิกฤต", name_en: "Crisis management",
    description: "วินิจฉัยและจัดการเหตุการณ์ระหว่างผ่าตัด" },
  { code: "safety", short_name: "ความปลอดภัย", name: "ความปลอดภัยและจริยธรรม", name_en: "Safety & ethics",
    description: "WHO Surgical safety checklist และ informed consent" },
  { code: "recovery", short_name: "หลังผ่าตัด", name: "ดูแลหลังผ่าตัด", name_en: "Post-anesthesia care",
    description: "ประเมิน PACU recovery score, การ discharge และดูแลหลังผ่าตัด" },
] as const;

/** topic code -> competency codes. Editable later in /instructor/framework. */
export const TOPIC_COMPETENCY: Record<string, string[]> = {
  history_taking: ["assessment"],
  physical_exam: ["assessment"],
  pe_airway: ["airway"],
  pre_summary: ["assessment"],
  npo: ["assessment"],
  anxiolytic: ["pharmacology"],
  consent: ["safety"],
  who_checklist: ["safety"],
  monitor_preop: ["monitoring"],
  intubation: ["airway"],
  induction: ["pharmacology"],
  volatile: ["pharmacology"],
  fluid_periop: ["monitoring"],
  event1: ["crisis"],
  event2: ["crisis"],
  event3: ["crisis"],
  reversal: ["pharmacology"],
  monitor_postop: ["monitoring"],
  o2_postop: ["airway"],
  fluid_postop: ["monitoring"],
  pacu_admit: ["recovery"],
  pacu_discharge: ["recovery"],
  postop_care: ["recovery", "pharmacology"],
};

/** SAMPLE learning outcomes, written by the project team to demonstrate the mapping. Not from a real course. */
export const SUGGESTED_OUTCOMES = [
  { name: "(ตัวอย่าง) ประเมินผู้ป่วยก่อนให้ยาระงับความรู้สึกได้", topics: ["history_taking", "physical_exam", "pre_summary", "npo"] },
  { name: "(ตัวอย่าง) เตรียมความพร้อมและคำนึงถึงความปลอดภัยของผู้ป่วยก่อนผ่าตัดได้", topics: ["consent", "who_checklist", "monitor_preop"] },
  { name: "(ตัวอย่าง) เลือกอุปกรณ์และยาสำหรับการระงับความรู้สึกได้", topics: ["intubation", "induction", "volatile", "reversal"] },
  { name: "(ตัวอย่าง) วินิจฉัยและจัดการเหตุการณ์ระหว่างผ่าตัดได้", topics: ["event1", "event2", "event3"] },
];

export const GRADE_SCALE = [
  { grade: "A", min: 80 },
  { grade: "B", min: 70 },
  { grade: "C", min: 60 },
  { grade: "D", min: 50 },
  { grade: "F", min: 0 },
];

export const OTHER_GAMES = [
  { id: "vr_elderly_home", name: "VR บ้านผู้สูงอายุ", description: "จัดบ้านหลังผ่าตัดสะโพก" },
  { id: "csi_forensic", name: "CSI นิติเวช", description: "สืบหาหลักฐาน" },
  { id: "circulatory_shock", name: "Circulatory Shock", description: "จำแนกชนิดช็อก" },
];
