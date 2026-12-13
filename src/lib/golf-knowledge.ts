/** Golf swing knowledge bank for /pro/movement-analysis.
 *
 *  Summarized from the DPT 737 golf lecture (Teng H-L, California State University Long
 *  Beach, Department of Physical Therapy, 2021) and the studies it cites. Paraphrased as
 *  reference values and clinical points, with each item's source, rather than reproduced
 *  slide by slide. Everything is for a right-handed golfer; for a left-handed golfer, swap
 *  right and left (lib/movement-analysis.ts works in trail and lead sides for that reason).
 *
 *  lib/movement-analysis.ts reads the numeric references below (ADDRESS_KNEE_FLEX_DEG,
 *  IMPACT_SIDE_BEND_DEG) so a reference range lives in exactly one place, and the report
 *  shows the matching KnowledgeItem next to each finding. */

export const LECTURE_SOURCE =
  "Teng H-L. Golf lecture, DPT 737. California State University Long Beach, Department of Physical Therapy; 2021.";

/** Address: knees in 15–30° of flexion. */
export const ADDRESS_KNEE_FLEX_DEG = { min: 15, max: 30 } as const;
/** Address: hips in 20–30° of flexion ("minimal butt out"). */
export const ADDRESS_HIP_FLEX_DEG = { min: 20, max: 30 } as const;
/** Impact: trunk side-bent toward the trail side about 23°. */
export const IMPACT_SIDE_BEND_DEG = 23;
/** How far from IMPACT_SIDE_BEND_DEG still reads as "about" it, degrees. */
export const IMPACT_SIDE_BEND_TOLERANCE_DEG = 8;

export type KnowledgeId =
  | "address"
  | "backswing"
  | "top"
  | "transition"
  | "downswing"
  | "heel"
  | "finish"
  | "sequence"
  | "kinetic-chain"
  | "low-back"
  | "injuries"
  | "modern-swing";

export interface KnowledgeItem {
  id: KnowledgeId;
  title: string;
  /** Swing phase, or a topic heading for the non-phase items. */
  group: "Phases" | "Sequencing" | "Load and injury";
  points: string[];
  /** Primary study behind the item, when the lecture names one. */
  cite?: string;
  /** True when one phone camera can't measure it, so the report doesn't pretend to. */
  notMeasured?: boolean;
}

export const GOLF_KNOWLEDGE: KnowledgeItem[] = [
  {
    id: "address",
    title: "Address",
    group: "Phases",
    points: [
      "Hips in 20–30° of flexion with minimal \"butt out\", and slight abduction.",
      "Knees in 15–30° of flexion; ankles in minimal dorsiflexion.",
      "Thoracic spine in minimal flexion; cervical spine in minimal extension so the shoulders can turn under the chin.",
      "Lumbosacral junction in slight trail-side side-bend and lead-side rotation; arms hang freely.",
    ],
  },
  {
    id: "backswing",
    title: "Backswing",
    group: "Phases",
    points: [
      "Weight shifts to the trail leg and the body loads from the ground up.",
      "Trail leg loads in three planes: foot everts (weight along the medial border), knee flexes, internally rotates and abducts, hip internally rotates, flexes and adducts.",
      "Lead leg: foot everts, knee flexes and abducts, hip externally rotates, flexes and abducts.",
      "The lower thoracic spine does most of the trunk turn, until the back faces the target. The cervical and upper thoracic spine counter-rotate to keep the head still.",
    ],
  },
  {
    id: "top",
    title: "Top and X-factor",
    group: "Phases",
    points: [
      "Shoulders turn about 80–100°, hips about 30–50°.",
      "X-factor is the difference between shoulder and hip turn. Long hitters get more of their backswing turn from it.",
    ],
    cite: "McTeigue M, et al. 1994.",
    notMeasured: true,
  },
  {
    id: "transition",
    title: "Transition and X-factor stretch",
    group: "Phases",
    points: [
      "The trunk is still turning away while the legs start unloading toward the target.",
      "X-factor stretch: the hips start down before the shoulders, so the X-factor grows early in the downswing. It is significantly larger in highly skilled golfers and may matter more than the X-factor itself.",
      "Lead shoulder about 95–115° horizontal adduction; trail shoulder about 66° external rotation and 75–90° abduction.",
    ],
    notMeasured: true,
  },
  {
    id: "downswing",
    title: "Downswing and impact",
    group: "Phases",
    points: [
      "Stored torque unwinds as a lateral and rotary motion; the trunk rotates toward the target and the pelvis tilts posteriorly.",
      "The trail hip unloads fast, from adduction to abduction and from internal to external rotation, which drives trunk rotation toward the target.",
      "At impact the trunk is side-bent toward the trail side about 23°. The head side-bends to the trail side with relative trail-side rotation.",
    ],
  },
  {
    id: "heel",
    title: "Trail foot in the downswing",
    group: "Phases",
    points: [
      "The trail foot stays loaded as long as possible, so the hip's unloading can drive the trunk.",
      "The trail heel stays on the ground until trunk unwinding and the follow-through pull it off.",
    ],
  },
  {
    id: "finish",
    title: "Follow-through and finish",
    group: "Phases",
    points: [
      "All the weight is on the lead leg; the trail foot is turned in and up on the toes.",
      "The hips face slightly left of the target (right-handed), with the lead hip at maximum internal rotation.",
      "A balanced finish is held for a few seconds.",
    ],
  },
  {
    id: "sequence",
    title: "Kinematic sequence",
    group: "Sequencing",
    points: [
      "Every great ball striker uses the same order to build speed, whatever the swing looks like: lower body, then trunk, then arms, then club.",
      "Each segment speeds up on the one before it, then slows as the next one accelerates (a whip).",
      "Professionals show the proper order and higher peak rotation speeds; amateurs are less consistent and transfer energy less efficiently. Any movement fault can break the sequence.",
    ],
    notMeasured: true,
  },
  {
    id: "kinetic-chain",
    title: "Kinetic chain",
    group: "Sequencing",
    points: [
      "The ground, legs, hips and trunk generate 50–54% of the force and kinetic energy. The shoulder funnels and regulates it; the arm delivers it.",
      "A 20% loss of energy from the hips and trunk takes an 80% increase in mass or a 34% increase in rotational velocity at the shoulder to make up.",
      "Latissimus dorsi and pectoralis major are the shoulder's power muscles; subscapularis is most active in trail-arm internal rotation during acceleration.",
    ],
    cite: "Kibler WB, et al. Clin Sports Med. 1995; Escamilla R, et al. Sports Med. 2009.",
  },
  {
    id: "low-back",
    title: "Low back load",
    group: "Load and injury",
    points: [
      "Peak L4–L5 compression is about 6 times body weight, in the downswing near impact (3.7× in the backswing, 5.3× in early follow-through, 3× in late follow-through).",
      "Peak anterior-posterior shear is about 1.2× body weight and medial-lateral shear about 0.6×, both in the follow-through.",
    ],
    cite: "Lim YT, et al. Sports Biomech. 2012.",
  },
  {
    id: "injuries",
    title: "Golf injuries",
    group: "Load and injury",
    points: [
      "Low back pain is the most common. Others: medial or lateral elbow (lead), shoulder (lead AC joint, rotator cuff), De Quervain's, lead-wrist TFCC, knee, hip and cervical spine.",
      "Amateurs: about 15.8% injured a year; low back 18.3%, elbow and forearm 17.2%, foot and ankle 12.9%, shoulder 11.8% of injuries.",
      "Professionals are mostly hurt by overuse, amateurs by poor mechanics. Incidence rises with age.",
    ],
    cite: "McHardy A, et al. Am J Sports Med. 2007.",
  },
  {
    id: "modern-swing",
    title: "Modern vs classic backswing",
    group: "Load and injury",
    points: [
      "Classic: hips and shoulders turn almost equally, the trail leg straighter and the lead heel off the ground.",
      "Modern: a large shoulder turn over a minimal hip turn with the feet down. More X-factor, and more shear, torsion and compression in the back.",
    ],
  },
];

export function knowledge(id: KnowledgeId): KnowledgeItem {
  const item = GOLF_KNOWLEDGE.find((k) => k.id === id);
  if (!item) throw new Error(`No golf knowledge item ${id}`);
  return item;
}
