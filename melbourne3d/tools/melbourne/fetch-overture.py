#!/usr/bin/env python3
# Fetch Overture Maps buildings (buildings theme) for the map box into a JSON extract that
# build-buildings.mjs --overture=<file> reads. Needs `pip install duckdb`. Not stored in the repo.
# usage: python3 fetch-overture.py <out-dir> [release]   (anonymous S3; unset AWS_* credentials in the env)
import duckdb, json, sys
out = sys.argv[1]; rel = sys.argv[2] if len(sys.argv) > 2 else '2026-12-16.0'
c = duckdb.connect()
c.sql("install httpfs;load httpfs;install spatial;load spatial;create secret (type s3, provider config, region 'us-west-2');")
c.sql(f"""copy (select id, height, num_floors, class, subtype, names.primary as name, sources::varchar as sources, ST_AsText(geometry) as wkt
 from read_parquet('s3://overturemaps-us-west-2/release/{rel}/theme=buildings/type=building/*',hive_partitioning=1)
 where bbox.xmin>144.884 and bbox.xmax<144.991 and bbox.ymin>-37.868 and bbox.ymax<-37.799) to '{out}/buildings.parquet' (format parquet)""")
rows = c.sql(f"select id,height,num_floors,class,sources,wkt from '{out}/buildings.parquet'").fetchall()
json.dump([[r[0], r[1], r[2], r[3], r[4], r[5]] for r in rows], open(f'{out}/buildings.json', 'w'))
print(len(rows), 'buildings')
