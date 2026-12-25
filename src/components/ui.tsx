import * as Dialog from "@radix-ui/react-dialog";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import type { MoveGrade } from "../lib/shogi/evaluation";
import styles from "./ui.module.css";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "quiet" | "danger";
  busy?: boolean;
};

/** 送信中もラベルは変えず、横にスピナーを添える */
export function Button({ variant = "secondary", busy = false, className, children, ...rest }: ButtonProps) {
  return (
    <button type="button" className={[styles.button, styles[variant], className].filter(Boolean).join(" ")} {...rest}>
      {busy && <span className={styles.spinner} aria-hidden />}
      {children}
    </button>
  );
}

type SegmentedProps<T extends string> = {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
};

export function Segmented<T extends string>({ label, value, options, onChange }: SegmentedProps<T>) {
  return (
    <fieldset className={styles.segmented} aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          className={styles.segment}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </fieldset>
  );
}

export function Field({ label, help, children }: { label: string; help?: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.field}>
      <span className={styles.fieldLabel}>{label}</span>
      {children}
      {help && <span className={styles.fieldHelp}>{help}</span>}
    </div>
  );
}

type ConfirmProps = {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  onConfirm: () => void;
  onOpenChange: (open: boolean) => void;
};

/** 取り返しのつかない操作の確認。閉じる側は「戻る」、実行側は動詞で書く */
export function ConfirmDialog({ open, title, body, confirmLabel, onConfirm, onOpenChange }: ConfirmProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className={styles.overlay} />
        <Dialog.Content className={styles.dialog}>
          <Dialog.Title className={styles.dialogTitle}>{title}</Dialog.Title>
          <Dialog.Description className={styles.dialogBody}>{body}</Dialog.Description>
          <div className={styles.dialogActions}>
            <Dialog.Close asChild>
              <Button variant="quiet">戻る</Button>
            </Dialog.Close>
            <Button
              variant="primary"
              onClick={() => {
                onConfirm();
                onOpenChange(false);
              }}
            >
              {confirmLabel}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const gradeTone: Record<MoveGrade, string> = {
  best: "success",
  good: "neutral",
  inaccuracy: "caution",
  dubious: "caution",
  mistake: "critical",
};

export function GradeLabel({ grade, children }: { grade: MoveGrade; children: ReactNode }) {
  return <span className={`${styles.tone} ${styles[`tone-${gradeTone[grade]}`]}`}>{children}</span>;
}

export function Banner({ children, info = false }: { children: ReactNode; info?: boolean }) {
  return (
    <div className={`${styles.banner} ${info ? styles.bannerInfo : ""}`} role={info ? "status" : "alert"}>
      {children}
    </div>
  );
}
