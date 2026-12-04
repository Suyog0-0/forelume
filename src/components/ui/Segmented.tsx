import { useId } from "react";
interface SegmentOption<T extends string | number> { value: T; label: string; title: string }
interface SegmentedProps<T extends string | number> { label: string; value: T; options: readonly SegmentOption<T>[]; onChange: (value: T) => void }
export default function Segmented<T extends string | number>({ label, value, options, onChange }: SegmentedProps<T>) {
  const name = useId();
  const labelId = `${name}-label`;
  return <div className="field"><span className="field-label" id={labelId}>{label}</span><div className="segmented" role="radiogroup" aria-labelledby={labelId}>{options.map((option) => <label key={option.value} title={option.title}><input type="radio" name={name} value={option.value} checked={option.value === value} onChange={() => onChange(option.value)} aria-label={option.title} /><span>{option.label}</span></label>)}</div></div>;
}
