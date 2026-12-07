import styles from "./ProofOfDeliveryViewer.module.css";

type ProofOfDeliveryViewerProps = {
  photos: string[];
  note?: string | null;
};

export default function ProofOfDeliveryViewer({
  photos,
  note,
}: ProofOfDeliveryViewerProps) {
  if (!photos.length && !note) return null;

  return (
    <div className={styles.proofLinks}>
      {photos.map((src, index) => (
        <a
          className={styles.link}
          href={src}
          target="_blank"
          rel="noopener noreferrer"
          key={src}
        >
          {index === 0 ? "View Proof of Delivery" : `View additional photo ${index + 1}`}
        </a>
      ))}
      {note ? <p className={styles.note}>{note}</p> : null}
    </div>
  );
}
