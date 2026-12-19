/** Everything that needs three.js, loaded as one chunk after the page's text is up. */
import airport from "../../assets/vnkt-airport.json";
import terrain from "../../assets/vnkt-terrain.json";
import type { PageId } from "../../pages";
import { anemometer } from "./env/anemometer";
import { archive } from "./env/archive";
import { column } from "./env/column";
import { deck } from "./env/deck";
import { pipeline } from "./env/pipeline";
import { valley } from "./env/valley";
import type { EnvFactory } from "./stage";
import { readWorldData } from "./worldData";

export { createStage } from "./stage";

/** The environment for a page with whatever that page last published. */
export function environmentFor(page: PageId): EnvFactory {
  switch (page) {
    case "simple": return valley(readWorldData("simple") ?? null, terrain, airport);
    case "detailed": return column(readWorldData("detailed") ?? null);
    case "live": return deck(readWorldData("live") ?? null);
    case "history": return archive(readWorldData("history") ?? null);
    case "scoreboard": return anemometer(readWorldData("scoreboard") ?? null);
    case "operations": return pipeline(readWorldData("operations") ?? null);
  }
}
