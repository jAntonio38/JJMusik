import styles from "./QualityBadges.module.css";

interface Props {
  /** Shown as a tooltip, e.g. "24-bit · 96 kHz". */
  detail?: string;
}

export const HiResBadge = ({ detail }: Props) => (
  <span
    className={styles.hiRes}
    title={detail ? `Audio de alta resolución · ${detail}` : "Audio de alta resolución"}
  >
    <svg width="14" height="12" viewBox="0 0 14 12" fill="none" aria-hidden="true">
      <path
        d="M1 6v0M3.5 3.5v5M6 1v10M8.5 3v6M11 4.5v3M13 6v0"
        stroke="#f0c864"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
    <span className={styles.word}>Hi-Res</span>
  </span>
);