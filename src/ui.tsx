import { useEffect, useRef, type ReactNode } from 'react';

const paths = {
  conversation: 'M4 4h16v12H9l-5 4V4z M8 8h8 M8 12h5',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0z',
  eyeOff: 'M3 3l18 18 M10 5.2c.7-.1 1.3-.2 2-.2 6.5 0 10 7 10 7s-1 2-3 3.9 M6.2 6.9C3.5 9 2 12 2 12s3.5 7 10 7c1.8 0 3.4-.5 4.8-1.2 M9.9 9.9a3 3 0 0 0 4.2 4.2',
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  list: 'M8 6h13 M8 12h13 M8 18h13 M3 6h1 M3 12h1 M3 18h1',
  budget: 'M3 6h16v14H3z M3 6l13-4v4 M15 11h6v5h-6z',
  tag: 'M3 3h8l10 10-8 8L3 11z M7 7h.1',
  out: 'M10 4H4v16h6 M9 12h12 M16 7l5 5-5 5',
  arrow: 'M4 12h15 M14 6l6 6-6 6',
  plus: 'M12 5v14 M5 12h14',
  up: 'M6 18L18 6 M8 6h10v10',
  down: 'M6 6l12 12 M8 18h10V8',
  balance: 'M3 7h18v12H3z M3 10h18 M6 15h3',
  x: 'M6 6l12 12 M18 6L6 18',
  bin: 'M3 6h18 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7',
  cal: 'M3 5h18v16H3z M7 3v4 M17 3v4 M3 10h18',
  leaf: 'M4 19c0-8 4-14 16-15 1 10-5 16-13 15 M4 21l11-12',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
};
export function Icon({
  name,
  size = 18,
}: {
  name: keyof typeof paths;
  size?: number;
}) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function Brand() {
  return (
    <div className="brand">
      <svg aria-hidden="true" viewBox="0 0 36 36" width="33" height="33">
        <rect width="36" height="36" rx="11" fill="#b8ed80" />
        <path
          d="M8 23v-5l8-8h7l-9 9v8H8zm10-1 10-10v8l-10 10z"
          fill="#133f34"
        />
      </svg>
      FinanSmart
    </div>
  );
}
export function Modal({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      aria-labelledby="dialog-title"
    >
      <div className="dialog-head">
        <h2 id="dialog-title">{title}</h2>
        <button className="icon-btn" onClick={close} aria-label="Fechar">
          <Icon name="x" />
        </button>
      </div>
      {children}
    </dialog>
  );
}
