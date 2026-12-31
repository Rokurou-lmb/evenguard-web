import { useState } from "react";
import { int } from "../../shared/rules.js";

interface NumberProps {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  hideLabel?: boolean;
}

/** Shows exactly what is typed until the field is left, and passes on only whole numbers within bounds. */
export function NumberInput({ label, value, min, max, onChange, hideLabel }: NumberProps) {
  const [typed, setTyped] = useState<string | null>(null);
  const input = (
    <input
      type="number"
      aria-label={hideLabel ? label : undefined}
      min={min}
      max={max}
      value={typed ?? value}
      onChange={(event) => {
        setTyped(event.target.value);
        const next = int(event.target.value, min, max, NaN);
        if (!Number.isNaN(next)) onChange(next);
      }}
      onBlur={() => setTyped(null)}
    />
  );
  return hideLabel ? input : <label className="field number">{label}{input}</label>;
}

interface TextProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hideLabel?: boolean;
}

export function TextInput({ label, value, onChange, hideLabel }: TextProps) {
  const input = (
    <input
      type="text"
      aria-label={hideLabel ? label : undefined}
      placeholder={hideLabel ? label : undefined}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
  return hideLabel ? input : <label className="field">{label}{input}</label>;
}

/** Edits a list as text with commas. */
export function ListInput({ label, value, onChange }: { label: string; value: string[]; onChange: (value: string[]) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <label className="field">
      {label}
      <input
        type="text"
        value={typed ?? value.join(", ")}
        onChange={(event) => {
          setTyped(event.target.value);
          onChange(event.target.value.split(",").map((item) => item.trim()).filter(Boolean));
        }}
        onBlur={() => setTyped(null)}
      />
    </label>
  );
}

/** A row of circles, filled for what is left. Clicking one uses or restores up to that point. */
export function Pips({ label, count, filled, onChange }: { label: string; count: number; filled: number; onChange: (filled: number) => void }) {
  return (
    <span className="pips">
      {Array.from({ length: count }, (_, index) => (
        <button
          key={index}
          type="button"
          className="pip"
          aria-label={`${label} ${index + 1}`}
          aria-pressed={index < filled}
          onClick={() => onChange(index < filled ? index : index + 1)}
        >
          <span />
        </button>
      ))}
    </span>
  );
}
