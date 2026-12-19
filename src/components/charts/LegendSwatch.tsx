/** Legend key drawn with the same marks as the chart: airport = dot on a solid line, model = dashed line. */
export default function LegendSwatch({ kind }: { kind: "obs" | "fc" }) {
  return (
    <svg className="legend-swatch" width="22" height="10" viewBox="0 0 22 10" aria-hidden="true">
      {kind === "obs" ? (
        <>
          <line x1="1" y1="5" x2="21" y2="5" stroke="var(--obs-color)" strokeWidth="2" />
          <circle cx="11" cy="5" r="3" fill="var(--obs-color)" stroke="var(--surface)" strokeWidth="1" />
        </>
      ) : (
        <line x1="1" y1="5" x2="21" y2="5" stroke="var(--fc-color)" strokeWidth="2" strokeDasharray="5 3" />
      )}
    </svg>
  );
}
