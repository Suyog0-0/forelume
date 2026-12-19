import type { Observation } from "../../contracts";
import { parseNptIso } from "../../simpleComparison";
import { formatNpt } from "../../time";
import Panel from "../ui/Panel";
import StatusBadge from "../ui/StatusBadge";
import { skyLines, visibilityLine, windLine } from "./words";
import type { SkyData } from "./worldData";

/** The same report the valley above is drawn from, as text. */
export default function SkyFacts({ observation, sky, ageMinutes }: { observation: Observation; sky: SkyData; ageMinutes: number | null }) {
  const reportMs = parseNptIso(observation.report_time);
  const stale = ageMinutes !== null && ageMinutes > 90;
  const when = Number.isFinite(reportMs) ? `${formatNpt(new Date(reportMs).toISOString())} NPT` : "time unknown";
  return (
    <Panel
      className="sky-panel"
      title="The sky over the airport"
      description="The airport report drawn in the view above, in words."
      actions={<StatusBadge tone={stale ? "warn" : "ok"}>{stale ? "Outdated report" : `Report ${when}`}</StatusBadge>}
    >
      <dl className="sky-facts">
        <div><dt>Cloud</dt>{skyLines(sky.sky).map((line) => <dd key={line}>{line}</dd>)}</div>
        <div><dt>Wind</dt><dd>{windLine(sky)}</dd></div>
        <div><dt>Visibility</dt><dd>{visibilityLine(sky)}</dd></div>
        <div><dt>Report</dt><dd>{when}{ageMinutes !== null ? `, ${ageMinutes} min ago` : ""}</dd></div>
      </dl>
      <details className="sky-raw"><summary>Raw METAR</summary><code>{observation.raw_metar}</code></details>
      <p className="sky-credit">Cloud heights are above the airport. Terrain: NASA SRTM via OpenTopoData. Airport and town: © OpenStreetMap contributors. Shading follows the sun's position at report time.</p>
    </Panel>
  );
}
