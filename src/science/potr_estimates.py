"""Export fitted model results into Potr's explicit estimate CSV format.

No model is fitted, covariance changed, or confidence interval synthesized here.
Supply meaningful sample, estimand and specification labels yourself.
"""
import csv
import math
from pathlib import Path

FIELDS = ["model", "term", "estimate", "std_error", "ci_lower", "ci_upper",
          "ci_level", "nobs", "sample", "estimand", "specification", "inference"]

def _label(value, name, maximum=500):
    if not isinstance(value, str) or not value.strip() or len(value) > maximum:
        raise ValueError(f"{name} must be a nonempty string, <= {maximum} characters.")
    return value.strip()

def _finite(value):
    value = float(value)
    if not math.isfinite(value):
        raise ValueError("Nonfinite estimate, SE or interval; inspect the original result.")
    return value

def _write(destination, *, model, terms, estimates, errors, intervals, level,
           nobs, sample, estimand, specification, inference):
    model = _label(model, "model", 200)
    sample, estimand, specification, inference = [
        _label(v, k) for v, k in zip(
            (sample, estimand, specification, inference),
            ("sample", "estimand", "specification", "inference"))]
    terms, estimates, errors, intervals = map(list, (terms, estimates, errors, intervals))
    if not 0.5 < level < 1:
        raise ValueError("Confidence level must be between 0.5 and 1.")
    if not 0 < len(terms) <= 1000 or len({len(terms),len(estimates),len(errors),len(intervals)}) != 1:
        raise ValueError("Inconsistent coefficient dimensions.")
    if nobs is not None and (not math.isfinite(float(nobs)) or float(nobs) != int(nobs) or int(nobs) <= 0):
        raise ValueError("nobs must be a positive integer.")
    rows, seen = [], set()
    for term, estimate, error, interval in zip(terms, estimates, errors, intervals):
        term = _label(str(term), "term", 300)
        if term in seen:
            raise ValueError("Duplicate coefficient label.")
        seen.add(term)
        estimate, error = _finite(estimate), _finite(error)
        lo, hi = map(_finite, interval)
        if error < 0 or lo > hi:
            raise ValueError("Invalid uncertainty.")
        rows.append(dict(zip(FIELDS, [model,term,estimate,error,lo,hi,level,
                           "" if nobs is None else int(nobs),sample,estimand,specification,inference])))
    dest = Path(destination)
    if dest.suffix.lower() != ".csv":
        raise ValueError("Destination must end in .csv.")
    with dest.open("x", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(rows)
    return dest

def export_statsmodels(result, destination, *, model, sample, estimand, specification, level=0.95):
    """Single-equation linear regression result (including robust covariances)."""
    from statsmodels.regression.linear_model import RegressionResults, RegressionResultsWrapper
    if not isinstance(result, (RegressionResults, RegressionResultsWrapper)):
        raise TypeError("Expected a fitted statsmodels linear regression result.")
    intervals = result.conf_int(alpha=1-level)
    if hasattr(intervals, "to_numpy"):
        intervals = intervals.to_numpy()
    return _write(destination, model=model, terms=result.model.exog_names,
                  estimates=result.params, errors=result.bse, intervals=intervals,
                  level=level,nobs=result.nobs,sample=sample,estimand=estimand,
                  specification=specification,
                  inference=f"statsmodels {result.cov_type}; {'t' if result.use_t else 'normal'} reference")

def export_pyfixest(result, destination, *, model, sample, estimand, specification, inference, nobs=None):
    """Export the package's supplied default 95% tidy table; single fit only."""
    from pyfixest.estimation.models.feols_ import Feols
    if not isinstance(result, Feols):
        raise TypeError("Expected one PyFixest Feols result; export multi-model objects separately.")
    table = result.tidy()
    required = ["Estimate", "Std. Error", "2.5%", "97.5%"]
    if not all(name in table.columns for name in required) or table.index.nlevels != 1:
        raise ValueError("Unrecognized PyFixest tidy output; do not infer missing intervals.")
    return _write(destination, model=model, terms=table.index,
                  estimates=table["Estimate"], errors=table["Std. Error"],
                  intervals=table[["2.5%", "97.5%"]].to_numpy(),
                  level=0.95,nobs=nobs,sample=sample,estimand=estimand,
                  specification=specification,inference="PyFixest: "+_label(inference,"inference",470))
