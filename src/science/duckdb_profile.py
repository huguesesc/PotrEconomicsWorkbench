"""Local, bounded data profile. No user SQL, extensions or remote inputs."""
import sys
import json
import math
import hashlib
from pathlib import Path
from decimal import Decimal

MAX_ROWS = 10000
MAX_COLUMNS = 40
MAX_BYTES = 2 * 1024**3
DISTINCT_CAP = 2048

def summarize(filename):
    import duckdb
    path = Path(filename)
    if not path.is_absolute() or not path.is_file() or path.is_symlink():
        raise ValueError("Expected an ordinary absolute local file.")
    if any(c in str(path) for c in "*?[]") or path.stat().st_size > MAX_BYTES:
        raise ValueError("Unsupported filename or file exceeds 2 GiB.")
    before = path.stat()
    suffix = path.suffix.lower()
    if suffix not in (".csv", ".tsv", ".parquet"):
        raise ValueError("Supported formats: CSV, TSV, Parquet.")
    config = {
        "autoload_known_extensions": "false",
        "autoinstall_known_extensions": "false",
        "allow_unsigned_extensions": "false",
        "threads": "1",
        "memory_limit": "256MB",
        "max_temp_directory_size": "0B",
    }
    with duckdb.connect(":memory:", config=config) as db:
        if suffix == ".parquet":
            rel = db.read_parquet(str(path))
        else:
            rel = db.read_csv(str(path), header=True,
                              delimiter="\t" if suffix == ".tsv" else ",",
                              sample_size=2048, max_line_size=1048576,
                              strict_mode=True)
        width = len(rel.columns)
        names = rel.columns[:MAX_COLUMNS]
        types = [str(x) for x in rel.types[:MAX_COLUMNS]]
        if not names or any(len(name) > 512 for name in names):
            raise ValueError("Empty schema or oversized column name.")
        if len(set(n.lower() for n in names)) != len(names):
            raise ValueError("Ambiguous column names.")
        quoted = ",".join('"' + n.replace('"', '""') + '"' for n in names)
        # DuckDB 2.0 relations are stateless; the DB-API cursor supports streaming.
        # Identifiers come only from the inspected schema and are SQL-quoted.
        # File path and delimiter remain bound parameters, not interpolated SQL.
        source = "read_parquet(?)" if suffix == ".parquet" else "read_csv(?, header=true, delim=?, sample_size=2048, max_line_size=1048576, strict_mode=true)"
        params = [str(path)] if suffix == ".parquet" else [str(path), "\t" if suffix == ".tsv" else ","]
        result = db.execute("SELECT " + quoted + " FROM " + source + " LIMIT 10001", params)
        if [column[0] for column in result.description] != names:
            raise ValueError("Dataset schema changed during inspection.")
        accum = [{"missing": 0, "nonfinite": 0, "n": 0, "mean": 0.0,
                  "m2": 0.0, "min": None, "max": None, "distinct": set(),
                  "distinct_capped": False} for _ in names]
        total = 0
        more = False
        while True:
            batch = result.fetchmany(128)
            if not batch:
                break
            for row in batch:
                if total >= MAX_ROWS:
                    more = True
                    break
                total += 1
                for a, value in zip(accum, row):
                    if value is None:
                        a["missing"] += 1
                        continue
                    if not a["distinct_capped"]:
                        # Do not expose raw text values in the profile.
                        digest = hashlib.blake2b(repr(value).encode("utf-8", "replace"),
                                                digest_size=16).digest()
                        if digest not in a["distinct"]:
                            if len(a["distinct"]) >= DISTINCT_CAP:
                                a["distinct_capped"] = True
                            else:
                                a["distinct"].add(digest)
                    if isinstance(value, (int, float, Decimal)) and not isinstance(value, bool):
                        v = float(value)
                        if not math.isfinite(v):
                            a["nonfinite"] += 1
                            continue
                        a["n"] += 1
                        a["min"] = v if a["min"] is None else min(a["min"], v)
                        a["max"] = v if a["max"] is None else max(a["max"], v)
                        delta = v - a["mean"]
                        a["mean"] += delta / a["n"]
                        a["m2"] += delta * (v - a["mean"])
            if more:
                break
        columns = []
        def finite(x):
            return x if x is not None and math.isfinite(x) else None
        for name, dtype, a in zip(names, types, accum):
            sd = math.sqrt(max(0.0, a["m2"] / (a["n"] - 1))) if a["n"] > 1 and math.isfinite(a["m2"]) else None
            columns.append({"name": name, "type": dtype, "missing": a["missing"],
                            "nonfinite": a["nonfinite"], "distinct": len(a["distinct"]),
                            "distinctCapped": a["distinct_capped"],
                            "numericN": a["n"], "mean": finite(a["mean"]) if a["n"] else None,
                            "sd": finite(sd), "min": finite(a["min"]), "max": finite(a["max"])})
    after = path.stat()
    if (before.st_size, before.st_mtime_ns, before.st_ino) != (after.st_size, after.st_mtime_ns, after.st_ino):
        raise ValueError("Dataset changed during profile; retry.")
    return {"schemaVersion": 1, "engine": "DuckDB", "version": duckdb.__version__,
            "rows": total, "moreRows": more, "columnCount": width, "columns": columns,
            "notice": "First rows in engine scan order, not a random sample. Null counts use DuckDB parsing/type inference. Distinct counts are sample-only and capped; numeric statistics use finite numeric values and sample SD. No population inference."}

def main():
    if len(sys.argv) != 2:
        print(json.dumps({"error": "Expected one local dataset path."}))
        return 2
    try:
        print(json.dumps(summarize(sys.argv[1]), ensure_ascii=True, allow_nan=False))
        return 0
    except ModuleNotFoundError as e:
        print(json.dumps({"error": "DuckDB is not available in the selected Python environment." if e.name == "duckdb" else "Python dependency missing."}))
        return 2
    except Exception as e:
        # DuckDB parse errors can include raw rows. Do not copy them into the IDE.
        print(json.dumps({"error": "Profile refused or failed (" + type(e).__name__ + "). Check file format, schema, size and local DuckDB installation."}))
        return 2

if __name__ == "__main__":
    sys.exit(main())
