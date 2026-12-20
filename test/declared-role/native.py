"""Run from the checkout root with Node, native R, numpy, pandas and statsmodels."""
import csv, json, os, subprocess as sp, sys, tempfile
from pathlib import Path
import pandas as pd
import statsmodels
from statsmodels.regression.linear_model import OLS
sys.path.insert(0,str(Path.cwd()/"src/science"))
from potr_estimates import export_statsmodels
def exp(fit,path,**opt):
    return export_statsmodels(fit,path,model="OLS",sample="nine",estimand="linear",specification="y ~ x",**opt)
def rows(path):
    with path.open(encoding="utf-8",newline="") as s:return list(csv.DictReader(s))
with tempfile.TemporaryDirectory() as out:
    d=Path(out)
    sp.run([os.environ.get("RSCRIPT","Rscript"),"--vanilla","test/declared-role/native.R",out],check=True)
    y=[3,3,7,9,10,13,16,15,20]; x=list(range(1,10))
    m=OLS(y,pd.DataFrame({"const":[1]*9,"x":x})).fit()
    exp(m,d/"p-old.csv");exp(m,d/"p-tag.csv",intercept_term="const")
    for result,term in [(m,"x"),(OLS(y,pd.DataFrame({"const":x})).fit(),"const"),
                        (OLS(y,pd.DataFrame({"const":[2]*9,"x":x})).fit(),"const"),
                        (OLS(y,pd.DataFrame({"const":[1]*9,"z":[1]*9,"x":x})).fit(),"const")]:
        try:exp(result,d/"bad.csv",intercept_term=term)
        except ValueError:pass
        else:raise AssertionError("incorrectly accepted an ambiguous or non-unit parameter")
        assert not (d/"bad.csv").exists()
    for old,new in [("r-old/estimates.csv","r-tag/estimates.csv"),("p-old.csv","p-tag.csv")]:
        a,b=rows(d/old),rows(d/new)
        assert [row.pop("potr_term_role") for row in b]==["intercept",""]
        assert a==b, "raw labels, numeric strings and metadata must be identical"
    program="""const p=require('./src/research'),v=require('./media/coefficients').coefficientView;
    p.compareEstimates(process.argv[1],['r-tag/estimates.csv','p-tag.csv']).then(c=>{
      const g=v(c,{role:'intercept'});const x=v(c,'x');
      console.log(JSON.stringify({labels:g.rows.map(r=>r.term),ests:g.rows.map(r=>r.estimate),
        groupedSlopes:x.total,groups:g.terms}));});"""
    actual=json.loads(sp.check_output(["node","-e",program,out],text=True))
    assert actual["labels"]==["(Intercept)","const"] and actual["groupedSlopes"]==2
    assert len(actual["groups"])==2 and abs(actual["ests"][0]-actual["ests"][1])<1e-10
    print("statsmodels",statsmodels.__version__,"; checked actual native R/Python CSVs and comparison:",json.dumps(actual))
