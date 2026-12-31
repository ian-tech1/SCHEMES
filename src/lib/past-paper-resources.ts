export const KNEC_DOWNLOADS_HUB = "https://www.knec.ac.ke/downloads/";

export const AI_PRACTICE_NOTICE = "AI practice papers (not official KNEC papers)";
export const PRACTICE_YEAR_NOTICE = "A selected year is a style reference only, never an official or sourced paper.";

export type OfficialKnecResource = {
  id: string;
  label: string;
  description: string;
  source: string;
  href: string;
};

export const OFFICIAL_KNEC_RESOURCES: OfficialKnecResource[] = [
  {
    id: "samples-and-guides",
    label: "Official sample papers and marking guides",
    description: "Check the hub for the latest KPSEA, KJSEA and KCSE samples and guides published by KNEC.",
    source: "KNEC Downloads Hub",
    href: KNEC_DOWNLOADS_HUB,
  },
  {
    id: "timetables",
    label: "Official examination timetables",
    description: "Check the hub for current examination timetables published by KNEC.",
    source: "KNEC Downloads Hub",
    href: KNEC_DOWNLOADS_HUB,
  },
];

/** Future catalogue entries require an actual licensed copy and its source. */
export type LicensedPaperResource = {
  id: string;
  exam: "KPSEA" | "KJSEA" | "KCSE";
  year: number;
  subject: string;
  title: string;
  href: string;
  source: string;
  license: string;
};

export const LICENSED_PAPERS: LicensedPaperResource[] = [];
