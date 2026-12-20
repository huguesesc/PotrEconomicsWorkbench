"""Integration suite for the optional Potr scientific kit. Use synthetic data only.

Run with PYTHONPATH set to the installed scripts/potr-tools directory.
"""
import json
import tempfile
import unittest
from pathlib import Path

import numpy as np
import pandas as pd
import statsmodels.api as sm
import statsmodels.formula.api as smf
from potr_sample_preview import SamplePreview, _partitions
from potr_estimates import export_statsmodels


def fit(f, columns=(), cov_type=None):
    model = smf.ols("y ~ x + z", f)
    if cov_type or not columns:
        return Preview.scope.fit(model, cov_type=cov_type or "nonrobust")
    g = f[columns[0]].to_numpy(copy=True) if len(columns) == 1 else f[list(columns)].to_numpy(copy=True)
    return Preview.scope.fit(model, cov_type="cluster", cov_kwds={"groups": g})


class Preview(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        rng = np.random.default_rng(42)
        k = np.arange(120)
        cls.raw = pd.DataFrame(dict(y=rng.normal(size=120), x=rng.normal(size=120),
                                    z=rng.normal(size=120), firm=k % 10, town=(k // 10) % 4),
                               index=["secret-source-index-%d" % (i // 2) for i in k])
        cls.raw["firm2"] = (cls.raw.firm * 17 + 3).astype(int)
        # Reassign two observations while keeping every group size and count fixed.
        cls.raw["swapped"] = cls.raw.firm.to_numpy(copy=True)
        cls.raw.iloc[[0, 1], cls.raw.columns.get_loc("swapped")] = [1, 0]
        cls.scope = SamplePreview(cls.raw)
        cls.f = cls.scope.frame()
        cls.base = fit(cls.f, ("firm",))
        cls.cross = fit(cls.f, ("firm", "town"))

    def check(self, a, b, sample, clusters):
        result = self.scope.compare(a, b)
        self.assertEqual(result, {"sample_membership": sample, "cluster_partitions": clusters})
        # The complete report is exactly two enumerated status fields (no identifiers).
        self.assertNotIn("secret", json.dumps(result))
        return result

    def test_exact_self(self):
        self.check(self.base, self.base, "match", "match")

    def test_renamed_groups_and_reversed_rows(self):
        b = fit(self.f.iloc[::-1], ("firm2",))
        self.check(self.base, b, "match", "match")

    def test_equal_counts_and_group_sizes_but_different_partition(self):
        b = fit(self.f, ("swapped",))
        self.check(self.base, b, "match", "different")

    def test_equal_n_but_different_actual_rows(self):
        a, b = fit(self.f.iloc[1:], ("firm",)), fit(self.f.iloc[:-1], ("firm",))
        self.assertEqual(a.nobs, b.nobs)
        self.check(a, b, "different", "not_verified")

    def test_equivalent_crossed_dimensions_reordered(self):
        self.check(self.cross, fit(self.f.iloc[::-1], ("town", "firm2")), "match", "match")

    def test_different_crossed_partitions_same_group_counts(self):
        self.check(self.cross, fit(self.f, ("swapped", "town")), "match", "different")

    def test_one_way_and_two_way(self):
        self.check(self.base, self.cross, "match", "different")

    def test_formula_drops_rows_actually_missing(self):
        a, b = self.scope.frame(), self.scope.frame()
        a.iloc[2, a.columns.get_loc("x")] = np.nan
        b.iloc[3, b.columns.get_loc("x")] = np.nan
        self.check(fit(a), fit(b), "different", "not_verified")
        self.check(fit(a), fit(a.dropna()), "match", "not_verified")

    def test_foreign_scopes_not_content_or_display_label_match(self):
        self.check(self.base, fit(SamplePreview(self.raw).frame(), ("firm",)), "not_verified", "not_verified")

    def test_mixed_foreign_rows_are_not_partly_certified(self):
        g = self.f.copy()
        idx = list(g.index)
        idx[0] = "unrelated-row"
        g.index = idx
        self.check(self.base, fit(g, ("firm",)), "not_verified", "not_verified")

    def test_legacy_and_duplicate_indices_are_unknown(self):
        self.check(self.base, fit(self.raw, ("firm",)), "not_verified", "not_verified")
        g = self.f.copy()
        idx = list(g.index)
        idx[0] = idx[1]
        g.index = idx
        self.check(self.base, fit(g, ("firm",)), "not_verified", "not_verified")

    def test_array_only_and_unsupported_fits(self):
        array_fit = sm.OLS(self.f.y.to_numpy(), self.f[["x", "z"]].to_numpy()).fit()
        self.check(self.base, array_fit, "not_verified", "not_verified")
        wls = smf.wls("y ~ x", self.f, weights=np.ones(len(self.f))).fit()
        self.check(self.base, wls, "not_verified", "not_verified")
        self.check(None, self.base, "not_verified", "not_verified")

    def test_unclustered_fit_not_equal_cluster_or_proof_of_no_cluster(self):
        self.check(fit(self.f, cov_type="HC1"), self.base, "match", "not_verified")
        self.check(fit(self.f), fit(self.f), "match", "not_verified")

    def test_unknown_when_stored_group_metadata_absent_malformed_or_missing(self):
        for groups in [None, [], np.ones((120, 0)), np.ones((119,)), np.ones((120, 3)),
                       [np.nan] * 120, [np.inf] * 120]:
            with self.subTest(shape=np.shape(groups)):
                b = fit(self.f, ("firm",))
                b.cov_kwds["groups"] = groups  # malformed control, not a native fit claim
                self.assertIsNone(_partitions(b, self.f.index.to_list()))

    def test_mutation_after_fit_cannot_rewrite_the_witness(self):
        ordinary = fit(self.f, ("firm",))
        swapped = fit(self.f, ("swapped",))
        swapped.cov_kwds["groups"][:] = ordinary.cov_kwds["groups"]
        self.check(ordinary, swapped, "match", "different")

    def test_native_unobserved_fit_is_unknown_even_on_same_frame(self):
        plain = smf.ols("y ~ x + z", self.f).fit()
        self.check(self.base, plain, "not_verified", "not_verified")
        with self.assertRaises(TypeError):
            self.scope.fit(smf.wls("y ~ x", self.f, weights=np.ones(len(self.f))))

    def test_source_index_and_copies_not_modified(self):
        self.assertFalse(self.raw.index.is_unique)
        self.assertTrue(self.raw.index[0].startswith("secret-source"))
        f = self.scope.frame(); f.iat[0, 0] = -999
        self.assertNotEqual(self.scope.frame().iat[0, 0], -999)
        pd.testing.assert_frame_equal(self.raw.reset_index(drop=True),self.scope.frame().reset_index(drop=True))

    def test_default_export_bytes_unchanged(self):
        # Models from identical formulas/values with the original vs opt-in index.
        with tempfile.TemporaryDirectory() as td:
            a, b = Path(td)/"a.csv", Path(td)/"b.csv"
            kwargs = dict(model="ols", sample="all", estimand="slope", specification="x+z")
            reference = smf.ols("y ~ x + z", self.raw).fit(cov_type="cluster",
                            cov_kwds={"groups": self.raw["firm"].to_numpy(copy=True)})
            export_statsmodels(reference, a, **kwargs)
            export_statsmodels(self.base, b, **kwargs)
            self.assertEqual(a.read_bytes(), b.read_bytes())

    def test_bad_scope(self):
        for obj in [None, [], pd.DataFrame()]:
            with self.assertRaises(ValueError):
                SamplePreview(obj)


if __name__ == "__main__":
    unittest.main(verbosity=2)
