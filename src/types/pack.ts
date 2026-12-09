export type Placement = "gap" | "pause";
export type DescriptionSource = "ocr" | "vlm" | "human_edit";
export type ConfidenceLabel = "high" | "uncertain";

export interface LectureMeta {
  id: string;
  title: string;
  lang: string;
  duration_s: number;
  license: string;
  mock: boolean;
}

export interface PackFiles {
  video: string;
  captions: string;
}

export interface Description {
  id: string;
  t: number;
  text: string;
  /** null explicitly means no audio is available for this description. */
  audio: string | null;
  duration_s: number;
  placement: Placement;
  priority: 1 | 2;
  source: DescriptionSource;
  /** 0..1 — in mock packs this is an illustrative fixture value, not a measurement. */
  grounded_score: number;
  confidence_label: ConfidenceLabel;
}

export interface Slide {
  t: number;
  thumb: string;
  ocr_text: string;
}

export interface PackManifest {
  lecture: LectureMeta;
  files: PackFiles;
  descriptions: Description[];
  slides: Slide[];
}

export interface PackIndexEntry {
  id: string;
}

export interface PackIndex {
  packs: PackIndexEntry[];
}
