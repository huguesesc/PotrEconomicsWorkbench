"""Optional, in-memory sample/cluster checks for pandas-backed statsmodels OLS.

Read docs/SCIENTIFIC_TOOLKIT.md before using. No file IO, original indices,
per-record labels, digests or group counts in the comparison report.
"""
from uuid import uuid4
from weakref import WeakKeyDictionary

MATCH, DIFFERENT, UNKNOWN = "match", "different", "not_verified"


class SamplePreview:
    """One local cohort, one process, one opt-in analysis only."""

    def __init__(self, source):
        import pandas as pd
        if not isinstance(source, pd.DataFrame) or source.empty:
            raise ValueError("An explicit nonempty pandas DataFrame is required.")
        # Give each occurrence its own token, even with duplicate source labels.
        # Keep the optional analysis copy separate: never replace the user's index.
        self._data = source.copy(deep=True)
        namespace = uuid4().hex
        self._data.index = pd.Index([f"{namespace}:{i}" for i in range(len(source))])
        if not self._data.index.is_unique:
            raise RuntimeError("Could not establish a unique snapshot index.")
        self._tokens = frozenset(self._data.index)
        self._witness = WeakKeyDictionary()

    def frame(self):
        """Get a fresh analysis copy. Do not assign new indices or rebind rows."""
        return self._data.copy(deep=True)

    def _used(self, result):
        import pandas as pd
        from statsmodels.regression.linear_model import (
            OLS, RegressionResults, RegressionResultsWrapper,
        )
        if (not isinstance(result, (RegressionResults, RegressionResultsWrapper))
                or type(result.model) is not OLS):
            return None
        index = result.model.data.row_labels
        if (not isinstance(index, pd.Index) or not index.is_unique or len(index) == 0
                or len(index) != result.nobs or
                not all(isinstance(k, str) and k in self._tokens for k in index)):
            return None
        return index.tolist()

    def fit(self, model, **fit_kwargs):
        """Forward an OLS fit unchanged; retain its observed membership immediately."""
        from statsmodels.regression.linear_model import OLS
        if type(model) is not OLS:
            raise TypeError("Only an explicitly constructed statsmodels OLS is supported.")
        result = model.fit(**fit_kwargs)
        used = self._used(result)
        if used is not None:
            signatures = _partitions(result, used)
            self._witness[result] = (frozenset(used), None if signatures is None else tuple(signatures))
        return result

    def compare(self, left, right):
        """Compare fit-time witnesses from this scope; never infer from legacy results."""
        try:
            a, b = self._witness.get(left), self._witness.get(right)
        except TypeError:
            a = b = None
        rows, groups = UNKNOWN, UNKNOWN
        if a is not None and b is not None:
            rows = MATCH if a[0] == b[0] else DIFFERENT
            if rows == MATCH and a[1] is not None and b[1] is not None:
                groups = MATCH if a[1] == b[1] else DIFFERENT
        return {"sample_membership": rows, "cluster_partitions": groups}


def _partitions(result, rows):
    """Native group arrays paired by fitted row position. Names/order irrelevant."""
    import numpy as np
    import pandas as pd
    if result.cov_type != "cluster" or not isinstance(result.cov_kwds, dict):
        return None
    raw = result.cov_kwds.get("groups")
    if raw is None:
        return None
    # Handle supported array/list containers only; never guess missing groups.
    if not isinstance(raw, (np.ndarray, pd.Series, pd.DataFrame, list, tuple)):
        return None
    try:
        g = np.asarray(raw)
        if g.ndim == 1:
            g = g[:, None]
        if g.ndim != 2 or g.shape[0] != len(rows) or g.shape[1] not in (1, 2):
            return None
        # Canonicalize without exporting tokens or labels. Counters of partitions
        # retain dimensional multiplicity (one dimension != two identical ones).
        signatures = []
        order = sorted(range(len(rows)), key=rows.__getitem__)
        for column in g.T:
            if bool(np.asarray(pd.isna(column)).any()):
                return None
            labels, membership = {}, []
            for i in order:
                x = column[i]
                if not isinstance(x, (str, bytes, int, float, bool,
                                      np.integer, np.floating, np.bool_)):
                    return None
                if isinstance(x, (float, np.floating)) and not np.isfinite(x):
                    return None
                membership.append(labels.setdefault(x, len(labels)))
            signatures.append(tuple(membership))
        return sorted(signatures)
    except (TypeError, ValueError, OverflowError):
        return None
