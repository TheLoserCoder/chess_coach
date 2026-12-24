import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { readHex, toHex, toHsv, type Hsv } from '../lib/color';

interface Props {
  label: string;
  value: string;
  /** Colours one click away. */
  swatches: readonly string[];
  onChange: (value: string) => void;
}

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** A field of shades, a strip of hues, a code to type and ready colours. */
function ColorPicker({ label, value, swatches, onChange }: Props) {
  // Grey has no hue and black no saturation, so the place of the handles is kept apart from the colour.
  const [hsv, setHsv] = useState(() => toHsv(value));
  const [text, setText] = useState(value);
  const sent = useRef(value);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    root.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  useEffect(() => {
    if (value === sent.current) return;
    sent.current = value;
    setHsv(toHsv(value));
    setText(value);
  }, [value]);

  const send = (hex: string) => {
    sent.current = hex;
    if (hex !== value) onChange(hex);
  };
  const move = (part: Partial<Hsv>) => {
    const next = { ...hsv, ...part };
    setHsv(next);
    setText(toHex(next));
    send(toHex(next));
  };
  const pick = (hex: string) => {
    setHsv(toHsv(hex));
    setText(hex);
    send(hex);
  };
  const point = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    move({ s: clamp((event.clientX - box.left) / box.width), v: clamp(1 - (event.clientY - box.top) / box.height) });
  };
  const nudge = (event: KeyboardEvent) => {
    const [ds, dv] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key] ?? [0, 0];
    if (!ds && !dv) return;
    event.preventDefault();
    const step = event.shiftKey ? 0.1 : 0.01;
    move({ s: clamp(hsv.s + ds * step), v: clamp(hsv.v + dv * step) });
  };

  return (
    <div ref={root} className="picker" style={{ '--hue': `hsl(${hsv.h} 100% 50%)`, '--color': value } as CSSProperties}>
      <div
        className="shades"
        role="slider"
        tabIndex={0}
        aria-label={`${label}: оттенок`}
        aria-valuenow={Math.round(hsv.v * 100)}
        aria-valuetext={`насыщенность ${Math.round(hsv.s * 100)}%, яркость ${Math.round(hsv.v * 100)}%`}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          point(event);
        }}
        onPointerMove={(event) => event.currentTarget.hasPointerCapture(event.pointerId) && point(event)}
        onKeyDown={nudge}
      >
        <i style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%` }} />
      </div>
      <input className="hues" type="range" min={0} max={359} value={Math.round(hsv.h) % 360} aria-label={`${label}: цвет`} onChange={(event) => move({ h: Number(event.target.value) })} />
      <div className="picker-foot">
        <input
          className="num"
          aria-label={`${label}: код цвета`}
          value={text}
          spellCheck={false}
          maxLength={7}
          onChange={(event) => {
            setText(event.target.value);
            const hex = readHex(event.target.value);
            // Three digits may be the beginning of six.
            if (hex && event.target.value.replace('#', '').length === 6) {
              setHsv(toHsv(hex));
              send(hex);
            }
          }}
          onBlur={() => pick(readHex(text) ?? value)}
        />
        <div className="swatches">
          {swatches.map((hex) => <button key={hex} type="button" aria-label={hex} title={hex} aria-pressed={hex === value} style={{ background: hex }} onClick={() => pick(hex)} />)}
        </div>
      </div>
    </div>
  );
}

interface ColorsProps<Key extends string> {
  /** Key, name and ready colours. */
  list: readonly (readonly [Key, string, readonly string[]])[];
  value: Record<Key, string>;
  onChange: (key: Key, color: string) => void;
}

/** Several colours in a list, one of them open for picking. */
export function Colors<Key extends string>({ list, value, onChange }: ColorsProps<Key>) {
  const [open, setOpen] = useState<Key | null>(null);
  return (
    <div className="colors">
      {list.map(([key, name, swatches]) => (
        <div key={key}>
          <button className="color" aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)}>
            <i style={{ background: value[key] }} />
            <span>{name}</span>
            <span className="muted num">{value[key]}</span>
          </button>
          {open === key && <ColorPicker label={name} value={value[key]} swatches={swatches} onChange={(color) => onChange(key, color)} />}
        </div>
      ))}
    </div>
  );
}
