// Motion settings for timeline.tsx. The 21st component ships these separately; these match its feel.
export const motionTokens = {
  ease: {
    enter: [0.22, 1, 0.36, 1],
    standard: [0.4, 0, 0.2, 1],
  },
  blur: { soft: 6, subtle: 3 },
  duration: { fast: 0.16, standard: 0.26 },
  spring: {
    smooth: { type: "spring", visualDuration: 0.4, bounce: 0 },
    morph: { type: "spring", visualDuration: 0.36, bounce: 0.2 },
    snappy: { type: "spring", visualDuration: 0.22, bounce: 0.1 },
  },
} as const;
