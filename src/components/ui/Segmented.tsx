import { useId, useLayoutEffect, useRef } from "react";
interface SegmentOption<T extends string | number> { value: T; label: string; title: string }
interface SegmentedProps<T extends string | number> { label: string; value: T; options: readonly SegmentOption<T>[]; onChange: (value: T) => void }

export default function Segmented<T extends string | number>({ label, value, options, onChange }: SegmentedProps<T>) {
  const name = useId();
  const labelId = `${name}-label`;
  const groupRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLSpanElement | null>(null);

  // One thumb slides to the selected option, so the change reads as movement rather than a swap.
  useLayoutEffect(() => {
    const group = groupRef.current;
    const thumb = thumbRef.current;
    if (!group || !thumb) return;
    const place = () => {
      const checked = group.querySelector<HTMLInputElement>("input:checked")?.nextElementSibling as HTMLElement | null;
      if (!checked) { thumb.style.opacity = "0"; return; }
      const g = group.getBoundingClientRect();
      const c = checked.getBoundingClientRect();
      thumb.style.opacity = "1";
      thumb.style.width = `${c.width}px`;
      thumb.style.height = `${c.height}px`;
      thumb.style.transform = `translate(${c.left - g.left - group.clientLeft}px, ${c.top - g.top - group.clientTop}px)`;
    };
    place();
    // First placement happens without a transition; later changes slide.
    requestAnimationFrame(() => { group.dataset.thumbReady = ""; });
    const ro = new ResizeObserver(place);
    ro.observe(group);
    return () => ro.disconnect();
  }, [value, options]);

  return (
    <div className="field">
      <span className="field-label" id={labelId}>{label}</span>
      <div className="segmented has-thumb" role="radiogroup" aria-labelledby={labelId} ref={groupRef}>
        <span className="segmented-thumb" ref={thumbRef} aria-hidden="true" />
        {options.map((option) => (
          <label key={option.value} title={option.title}>
            <input type="radio" name={name} value={option.value} checked={option.value === value} onChange={() => onChange(option.value)} aria-label={option.title} />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </div>
  );
}
