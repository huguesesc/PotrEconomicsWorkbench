"""Real integrations with upstream packages; synthetic inputs only."""
import csv
import json
import math
import subprocess
import sys
import tempfile
from pathlib import Path
import duckdb
import numpy as np
import pandas as pd
import statsmodels.api as sm
import pyfixest as pf
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src/science"))
from duckdb_profile import summarize
from potr_estimates import export_statsmodels, export_pyfixest

def read_estimates(path):
    with open(path, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))

def close(a,b):
    assert math.isclose(float(a),float(b),rel_tol=1e-8,abs_tol=1e-9), (a,b)

with tempfile.TemporaryDirectory() as td:
    root = Path(td)
    fixture = root / "synthetic.csv"
    fixture.write_text("x,y,label\n1,3,private-label\n2,,private-label\n3,7,other\n", encoding="utf-8")
    initial = fixture.read_bytes()
    profile = summarize(str(fixture))
    assert profile["rows"] == 3 and not profile["moreRows"], profile
    by = {c["name"]:c for c in profile["columns"]}
    close(by["x"]["mean"],2)
    close(by["x"]["sd"],1)
    assert by["y"]["missing"] == 1 and by["label"]["distinct"] == 2, by
    assert "private-label" not in json.dumps(profile) and fixture.read_bytes()==initial
    tsv = root/"test.tsv"
    tsv.write_text("x\ty\n1\t3\n2\t5\n",encoding="utf-8")
    assert summarize(str(tsv))["rows"] == 2
    parquet = root/"test.parquet"
    with duckdb.connect() as con:
        con.sql("SELECT i AS x, 2*i+1 AS y FROM range(10003) t(i)").write_parquet(str(parquet))
    limited=summarize(str(parquet))
    assert limited["rows"]==10000 and limited["moreRows"], limited
    close(limited["columns"][0]["mean"],4999.5)
    result=subprocess.check_output(["node","src/cli.js","profile","--root",td,"--file","synthetic.csv"],text=True)
    assert json.loads(result)["rows"]==3
    print("PASS DuckDB CSV, TSV, Parquet, bounded prefix, privacy and headless CLI")

    rng=np.random.default_rng(42)
    x=rng.normal(size=80)
    y=1+2*x+rng.normal(size=80)
    df=pd.DataFrame({"x":x,"y":y,"group":np.repeat(np.arange(20),4)})
    result=sm.OLS(df.y,sm.add_constant(df[["x"]])).fit(cov_type="HC3")
    dest=root/"statsmodels.csv"
    export_statsmodels(result,dest,model="HC3 OLS",sample="synthetic rows",estimand="conditional association",specification="y ~ x")
    rows=read_estimates(dest)
    assert len(rows)==2
    row=next(r for r in rows if r["term"]=="x")
    close(row["estimate"],result.params["x"]);close(row["std_error"],result.bse["x"])
    close(row["ci_lower"],result.conf_int().loc["x",0]);close(row["ci_upper"],result.conf_int().loc["x",1])
    assert "HC3" in row["inference"] and row["nobs"]=="80"
    try:
        export_statsmodels(result,dest,model="repeat",sample="synthetic",estimand="association",specification="y ~ x")
        raise AssertionError("existing export overwritten")
    except FileExistsError:
        pass
    print("PASS statsmodels actual robust covariance and intervals; no overwrite")

    fit=pf.feols("y ~ x | group",data=df,vcov={"CRV1":"group"})
    p=root/"pyfixest.csv"
    export_pyfixest(fit,p,model="group FE",sample="synthetic",estimand="within association",specification="y ~ x | group",inference="CRV1 cluster group",nobs=80)
    row=next(r for r in read_estimates(p) if r["term"]=="x")
    tidy=fit.tidy().loc["x"]
    close(row["estimate"],tidy["Estimate"]);close(row["std_error"],tidy["Std. Error"])
    close(row["ci_lower"],tidy["2.5%"]);close(row["ci_upper"],tidy["97.5%"])
    print("PASS PyFixest actual fixed effects, clustered uncertainty and tidy output")
    for f in (dest,p):
        subprocess.run(["node","-e",'const fs=require("node:fs");require("./src/research").parseEstimates(fs.readFileSync(process.argv[1],"utf8"))',str(f)],check=True)
    print("PASS both exports consumed by Potr's actual estimate parser")
