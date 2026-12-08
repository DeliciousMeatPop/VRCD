import contextlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import review_missing_trailers as review


class ReviewMissingTrailersTest(unittest.TestCase):
    def run_review(self, report, overrides, answers, mode="--community-reports"):
        with tempfile.TemporaryDirectory() as directory:
            report_path = Path(directory) / "report.json"
            overrides_path = Path(directory) / "overrides.json"
            report_path.write_text(json.dumps(report), encoding="utf-8")
            overrides_path.write_text(json.dumps(overrides), encoding="utf-8")
            output = io.StringIO()
            with (
                patch.object(sys, "argv", [
                    "review_missing_trailers.py", mode, str(report_path),
                    "--overrides", str(overrides_path),
                ]),
                patch.object(review, "IGNORED_FILE", Path(directory) / "ignored.json"),
                patch.object(review.urllib.request, "urlopen") as lookup,
                patch.object(review.webbrowser, "open") as browser,
                patch("builtins.input", side_effect=answers),
                contextlib.redirect_stdout(output),
            ):
                lookup.return_value.__enter__.return_value = io.StringIO(
                    '{"title":"ReactPRO","author_name":"Ivanovich Games"}'
                )
                review.main()
            return json.loads(overrides_path.read_text()), output.getvalue(), browser

    def test_confirms_a_reported_replacement_and_skips_superseded_reports(self):
        old = "https://www.youtube.com/watch?v=original001"
        suggested = "https://www.youtube.com/watch?v=LQLIFmb74N0"
        package = "com.ivanovichgames.reactpro"
        report = {package: {"gameName": "ReactPRO", "reports": [
            {"issue": 148, "currentTrailer": None, "suggestedTrailer": old},
            {"issue": 149, "currentTrailer": old, "suggestedTrailer": suggested},
        ]}}

        overrides, output, browser = self.run_review(report, {package: old}, ["1", "y"])

        self.assertEqual(overrides, {package: suggested})
        self.assertIn("Ivanovich Games", output)
        self.assertIn("#149", output)
        self.assertNotIn("#148", output)
        browser.assert_called_once_with(suggested)

        _, output, browser = self.run_review(report, overrides, [])

        self.assertNotIn("#149", output)
        browser.assert_not_called()

    def test_declining_a_suggestion_preserves_the_existing_file(self):
        suggested = "https://www.youtube.com/watch?v=LQLIFmb74N0"
        report = {"com.ivanovichgames.reactpro": {"gameName": "ReactPRO", "reports": [
            {"issue": 149, "currentTrailer": None, "suggestedTrailer": suggested},
        ]}}

        overrides, _, _ = self.run_review(report, {}, ["1", "n", ""])

        self.assertEqual(overrides, {})

    def test_scan_report_still_accepts_a_pasted_url(self):
        suggested = "https://www.youtube.com/watch?v=LQLIFmb74N0"
        report = {"noTrailerFound": {"com.ivanovichgames.reactpro": {"gameName": "ReactPRO"}}}

        overrides, _, _ = self.run_review(report, {}, [suggested], mode="--report")

        self.assertEqual(overrides, {"com.ivanovichgames.reactpro": suggested})


if __name__ == "__main__":
    unittest.main()
