// Rebuilds api/lagos-venues.json from Overture Maps open data (free, no key).
// Run from the project folder:  npm i --no-save @duckdb/node-api  then  node scripts/build-venues.mjs [release]
// Releases: https://stac.overturemaps.org/catalog.json ("latest").
import { DuckDBInstance } from "@duckdb/node-api";
import fs from "fs";
const release = process.argv[2] || (await (await fetch("https://stac.overturemaps.org/catalog.json")).json()).latest;
const c = await (await DuckDBInstance.create(":memory:")).connect();
await c.run("INSTALL httpfs; LOAD httpfs; SET s3_region='us-west-2';");
const r = await c.runAndReadAll(`
  SELECT names.primary AS n, basic_category AS cat, round(bbox.ymin, 6) AS lat, round(bbox.xmin, 6) AS lng, confidence AS conf
  FROM read_parquet('s3://overturemaps-us-west-2/release/${release}/theme=places/type=place/*', hive_partitioning=1)
  WHERE bbox.xmin BETWEEN 2.70 AND 4.10 AND bbox.ymin BETWEEN 6.35 AND 6.75 AND names.primary IS NOT NULL`);
const rows = r.getRowObjects().map((x) => [x.n, x.cat, x.lat, x.lng, Math.round((x.conf || 0) * 100) / 100]);
fs.writeFileSync("api/lagos-venues.json", JSON.stringify(rows));
console.log(`release ${release}: ${rows.length} Lagos places`);
