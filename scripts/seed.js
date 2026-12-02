import { getPool } from "../lib/db.js";
import { stations, models } from "../config/index.js";

const pool = getPool("admin");

for (const station of stations) {
  await pool.query(
    `INSERT INTO station (icao, name, lat, lon, elev_m) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (icao) DO UPDATE SET name = EXCLUDED.name, lat = EXCLUDED.lat, lon = EXCLUDED.lon, elev_m = EXCLUDED.elev_m`,
    [station.icao, station.name, station.lat, station.lon, station.elev_m],
  );
}

for (const model of models) {
  await pool.query(
    `INSERT INTO model (code, label) VALUES ($1, $2)
     ON CONFLICT (code) DO UPDATE SET label = EXCLUDED.label`,
    [model.code, model.label],
  );
}

console.log(`Seeded ${stations.length} station(s) and ${models.length} model(s)`);
await pool.end();
