import styles from "./QualityBadges.module.css";

interface Props {
  /** "Dolby Digital", "Dolby Digital Plus", "Dolby TrueHD", "Dolby Atmos" or "Dolby". */
  name: string;
}

export const DolbyBadge = ({ name }: Props) => {
  const kind = name.replace(/^Dolby\s*/i, "");
  return (
    <span className={styles.dolby} title={name}>
      <span className={styles.dolbyBrand}>Dolby</span>
      {kind && <span className={styles.dolbyKind}>{kind}</span>}
    </span>
  );
};