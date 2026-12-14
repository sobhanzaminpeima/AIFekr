import random
import unittest

from forecast_core import quantile, summarize_paths


class SummarizeTest(unittest.TestCase):
    def test_quantile(self):
        self.assertEqual(quantile([1, 2, 3, 4, 5], 0.5), 3)
        self.assertAlmostEqual(quantile([0, 10], 0.1), 1.0)

    def test_bands_are_ordered_and_odds_bounded(self):
        rnd = random.Random(1)
        paths = []
        for _ in range(200):
            p, path = 100.0, []
            for _ in range(10):
                p *= 1 + rnd.gauss(0, 0.01)
                path.append(p)
            paths.append(path)
        s = summarize_paths(100.0, paths)
        self.assertEqual(len(s["bands"]), 10)
        for b in s["bands"]:
            self.assertLessEqual(b["q10"], b["q50"])
            self.assertLessEqual(b["q50"], b["q90"])
        self.assertGreater(s["bands"][-1]["q90"] - s["bands"][-1]["q10"], s["bands"][0]["q90"] - s["bands"][0]["q10"])
        self.assertTrue(0.3 < s["pUp"] < 0.7)
        self.assertGreater(s["expectedRangePct"], 0)

    def test_rejects_single_path_and_bad_prices(self):
        with self.assertRaises(ValueError):
            summarize_paths(1.0, [[1.0, 1.1]])
        with self.assertRaises(ValueError):
            summarize_paths(1.0, [[1.0, -1.0], [1.0, 1.0]])
        with self.assertRaises(ValueError):
            summarize_paths(1.0, [[1.0], [1.0, 1.0]])


if __name__ == "__main__":
    unittest.main()
