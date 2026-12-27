import { Undo2, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';

interface IconButtonProps {
  icon: LucideIcon;
  label: string;
  onClick?: () => void;
  type?: 'button' | 'submit';
  disabled?: boolean;
  /** For switches: whether it is on. */
  pressed?: boolean;
  className?: string;
}

export function IconButton({ icon: Icon, label, onClick, type = 'button', disabled, pressed, className = '' }: IconButtonProps) {
  return (
    <button type={type} className={`icon-button ${className}`} aria-label={label} data-tip={label} onClick={onClick} disabled={disabled} aria-pressed={pressed}>
      <Icon size={20} strokeWidth={1.75} />
    </button>
  );
}

interface PopoverProps {
  label: string;
  trigger: ReactNode;
  className?: string;
  children: (close: () => void) => ReactNode;
}

/** A window next to its button; on a phone it becomes a sheet at the bottom. */
export function Popover({ label, trigger, className = '', children }: PopoverProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const close = () => {
    setOpen(false);
    root.current?.querySelector('button')?.focus();
  };
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => !root.current?.contains(event.target as Node) && setOpen(false);
    // Taken first: Escape must close this window and not the dialog it stands in.
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape, true);
    };
  }, [open]);
  return (
    <div className="popover" ref={root}>
      <button type="button" className={className} aria-label={label} data-tip={open ? undefined : label} aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        {trigger}
      </button>
      {open && (
        <div className="popover-window" role="dialog" aria-label={label}>
          {children(close)}
        </div>
      )}
    </div>
  );
}

interface ChoiceProps<T extends string> {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}

/** A few options side by side, one of them chosen. */
export function Choice<T extends string>({ label, value, options, onChange }: ChoiceProps<T>) {
  return (
    <div className="choice" role="group" aria-label={label}>
      {options.map(([key, name]) => (
        <button key={key} aria-pressed={value === key} onClick={() => onChange(key)}>
          {name}
        </button>
      ))}
    </div>
  );
}

interface RowProps {
  /** Where the row itself leads. */
  href?: string;
  /** For a row that opens something without an address of its own. */
  onOpen?: () => void;
  current?: boolean;
  /** A small board or an icon. */
  media: ReactNode;
  title: ReactNode;
  text?: ReactNode;
  /** A number, a progress bar and the like. */
  aside?: ReactNode;
  /** The button at the end; give it the class «action» so that buttons stand in one column. */
  action?: ReactNode;
  /** A button with a menu at the very end; unlike `action` it stays in the line on a phone. */
  menu?: ReactNode;
}

/** The one row of every list. */
export function Row({ href, onOpen, current, media, title, text, aside, action, menu }: RowProps) {
  const body = (
    <>
      <span className="media">{media}</span>
      <span className="text"><strong>{title}</strong>{text && <span className="muted">{text}</span>}</span>
      {aside}
    </>
  );
  return (
    <li className={`row${action ? ' wrap' : ''}`}>
      {href ? <a className="row-link" href={href} aria-current={current ? 'step' : undefined}>{body}</a> : onOpen ? <button className="row-link" onClick={onOpen}>{body}</button> : body}
      {action}
      {menu}
    </li>
  );
}

export function Meter({ share, label }: { share: number; label: string }) {
  return <span className="meter" role="img" aria-label={label} title={label}><i style={{ width: `${share * 100}%` }} /></span>;
}

export function Empty({ text, action }: { text: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <p>{text}</p>
      {action}
    </div>
  );
}

/** A question that must be answered before going on. Escape and a click beside it leave everything as it is. */
export function Question({ title, text, close, children }: { title: string; text: string; close: () => void; children: ReactNode }) {
  const window = useRef<HTMLDialogElement>(null);
  useEffect(() => window.current!.showModal(), []);
  return (
    <dialog ref={window} className="question" aria-label={title} onClose={close} onClick={(event) => event.target === event.currentTarget && close()}>
      <div>
        <h2>{title}</h2>
        <p>{text}</p>
        <div className="question-answers">{children}</div>
      </div>
    </dialog>
  );
}

/** A short message above the page that takes no place in it. */
export function useToast(): [ReactNode, (text: string, undo?: () => void, time?: number) => void] {
  const [toast, setToast] = useState<{ text: string; undo?: () => void; time: number } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.time);
    return () => clearTimeout(timer);
  }, [toast]);
  const { text, undo } = toast ?? {};
  return [
    toast && (
      <div className="toast" role="status">
        <span>{text}</span>
        {undo && <button onClick={() => { undo(); setToast(null); }}><Undo2 size={18} strokeWidth={1.75} />Вернуть</button>}
      </div>
    ),
    (next, back, time = 5000) => setToast({ text: next, undo: back, time }),
  ];
}
