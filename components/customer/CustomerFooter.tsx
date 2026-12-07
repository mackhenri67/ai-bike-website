import Link from "next/link";
import Image from "next/image";
import { FOOTER_LOGO_SRC, STORE_INFO } from "./data";
import { FacebookIcon, MailIcon } from "./icons";
import styles from "./CustomerFooter.module.css";

export default function CustomerFooter() {
  return (
    <footer className={styles.footer}>
      <div className={styles.container}>
        <div className={styles.brand}>
          <Link href="/" aria-label="LNR Cycle Center home">
            <Image
              src={FOOTER_LOGO_SRC}
              alt="LNR Cycle Center"
              width={63}
              height={73}
              className={styles.logo}
            />
          </Link>
          <p className={styles.copyright}>© LNR Cycle Center 2026</p>
        </div>

        <nav className={`${styles.column} ${styles.navigation}`} aria-label="Footer navigation">
          <p className={styles.columnTitle}>Explore</p>
          <div className={styles.primaryLinks}>
            <Link href="/" className={styles.link}>Home</Link>
            <Link href="/products" className={styles.link}>Products</Link>
            <Link href="/about" className={styles.link}>About Us</Link>
            <Link href="/events" className={styles.link}>Events</Link>
            <Link href="/custom-bike-builder" className={styles.link}>Build a Bike</Link>
          </div>
          <div className={styles.legalLinks}>
            <Link href="/privacy-policy" className={styles.legalLink}>Privacy Policy</Link>
            <Link href="/terms" className={styles.legalLink}>Terms and Conditions</Link>
          </div>
        </nav>

        <div className={`${styles.column} ${styles.contact}`}>
          <p className={styles.follow}>Follow Us</p>
          <a
            href="https://www.facebook.com/p/LnR-Cycle-center-100063694245362/"
            target="_blank"
            rel="noreferrer"
            className={styles.socialLink}
            aria-label="LNR Cycle Center on Facebook"
          >
            <FacebookIcon size={14} />
          </a>
          <div className={styles.emailGroup}>
            <p className={styles.emailLabel}>Email us at:</p>
            <a href={`mailto:${STORE_INFO.email}`} className={styles.email}>
              <MailIcon size={12} />
              <span>{STORE_INFO.email}</span>
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
