import unittest
from release_readiness import MATRIX, CHECKPOINT, select_run, verify_jobs


class ReleaseReadinessTest(unittest.TestCase):
    def setUp(self):
        self.sha = "a" * 40
        self.branch = "chatgpt/nova-gallery-test"
        self.run = dict(head_sha=self.sha, head_branch=self.branch, event="workflow_dispatch",
                        run_number=12, run_attempt=1, status="completed", conclusion="success", id=123)

    def test_exact_manual_run_and_latest_failure(self):
        self.assertEqual(select_run([self.run], self.sha, self.branch, {"workflow_dispatch"}), self.run)
        for replacement in ({"head_sha": "b" * 40}, {"head_branch": "other"}, {"event": "push"}):
            with self.assertRaises(ValueError):
                select_run([{**self.run, **replacement}], self.sha, self.branch, {"workflow_dispatch"})
        for status, conclusion in (("in_progress", None), ("completed", "failure"), ("completed", "cancelled")):
            with self.assertRaises(ValueError):
                select_run([self.run, {**self.run, "run_number": 13, "status": status, "conclusion": conclusion}],
                           self.sha, self.branch, {"workflow_dispatch"})

    def test_full_matrix_not_partial_or_skipped(self):
        jobs = [dict(name=name, status="completed", conclusion="success") for name in sorted(MATRIX)]
        verify_jobs(jobs, MATRIX)
        for altered in (jobs[:-1], jobs + jobs[:1], [{**jobs[0], "conclusion": "skipped"}] + jobs[1:]):
            with self.assertRaises(ValueError):
                verify_jobs(altered, MATRIX)
        verify_jobs([dict(name=n, status="completed", conclusion="success") for n in CHECKPOINT], CHECKPOINT)


if __name__ == "__main__":
    unittest.main()
