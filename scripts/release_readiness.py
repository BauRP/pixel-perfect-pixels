"""Fail closed before distributing signed APK/AAB; use exact-source CI evidence."""
import json
import os
import re
from urllib.parse import urlencode
from urllib.request import Request, urlopen

MATRIX = {"Build and validate the single emulator APK pair"} | {
    f"Android API {api} device smoke" for api in range(24, 38)
} | {f"AOSP differential API {api}" for api in (29, 30, 33)}
CHECKPOINT = {"Android 17 API 37 compile", "Android 17 target-37 runtime (isolated)"}
FULL_CHECKPOINT_MARKER = "[nova-release-checkpoint]"


def select_run(runs, sha, branch, events):
    matches = [r for r in runs if r.get("head_sha") == sha
               and r.get("head_branch") == branch and r.get("event") in events]
    if not matches:
        raise ValueError("Required exact-source workflow run missing")
    latest = max(matches, key=lambda r: (r["run_number"], r["run_attempt"]))
    if latest.get("status") != "completed" or latest.get("conclusion") != "success":
        raise ValueError("Latest required workflow has not passed")
    return latest


def select_full_matrix_run(runs, sha, branch):
    # An ordinary successful push matrix covers only eight APIs; it never
    # substitutes for the full, explicitly requested exact-source checkpoint.
    explicit = [r for r in runs if r.get("event") == "workflow_dispatch" or
                (r.get("event") == "push" and
                 FULL_CHECKPOINT_MARKER in ((r.get("head_commit") or {}).get("message") or "").lower())]
    return select_run(explicit, sha, branch, {"push", "workflow_dispatch"})


def verify_jobs(jobs, required, run):
    names = [j.get("name") for j in jobs]
    if len(names) != len(set(names)) or not required.issubset(names):
        raise ValueError("Required job coverage missing or ambiguous")
    if any(j.get("status") != "completed" or j.get("conclusion") != "success" for j in jobs):
        raise ValueError("Required workflow contains unsuccessful jobs")
    if any(j.get("run_id") != run["id"] or j.get("run_attempt") != run["run_attempt"]
           or j.get("head_sha") != run["head_sha"] for j in jobs):
        raise ValueError("Required job evidence does not belong to the selected exact-source attempt")


def main():
    sha = os.environ["GITHUB_SHA"]
    branch = os.environ["GITHUB_REF_NAME"]
    repo = os.environ["GITHUB_REPOSITORY"]
    if not re.fullmatch(r"[0-9a-f]{40}", sha):
        raise ValueError("Invalid source SHA")
    api = os.environ["GITHUB_API_URL"].rstrip("/") + "/repos/" + repo
    headers = {"Authorization": "Bearer " + os.environ["GH_TOKEN"],
               "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"}

    def pages(path, field, params):
        result = []
        for page in range(1, 101):
            query = urlencode({**params, "per_page": 100, "page": page})
            with urlopen(Request(api + path + "?" + query, headers=headers), timeout=30) as response:
                items = json.load(response)[field]
            result.extend(items)
            if len(items) < 100:
                return result
        raise ValueError("Incomplete workflow evidence")

    for label, workflow, events, required in (
        ("full_matrix", "android-device-smoke.yml", {"push", "workflow_dispatch"}, MATRIX),
        ("sdk37_checkpoint", "android-api37-probe.yml", {"push", "workflow_dispatch"}, CHECKPOINT),
    ):
        runs = pages("/actions/workflows/" + workflow + "/runs", "workflow_runs", {"head_sha": sha})
        run = (select_full_matrix_run(runs, sha, branch) if label == "full_matrix"
               else select_run(runs, sha, branch, events))
        jobs = pages(f"/actions/runs/{run['id']}/attempts/{run['run_attempt']}/jobs", "jobs", {})
        verify_jobs(jobs, required, run)
        # Include the exact evidence in published release provenance.
        print(f"{label}_run_id={run['id']}")
        print(f"{label}_run_attempt={run['run_attempt']}")


if __name__ == "__main__":
    main()
