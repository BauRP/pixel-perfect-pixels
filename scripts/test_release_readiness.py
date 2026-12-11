import unittest
import hashlib
import tempfile
from pathlib import Path
from release_readiness import MATRIX, CHECKPOINT, select_run, select_full_matrix_run, verify_jobs
from verify_release_version import verify_version, latest_signed_candidate
from release_asset_policy import verify_uploaded_asset, verify_signed_draft, verify_signed_provenance, verify_published_preview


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

    def test_explicit_full_checkpoint_push_never_admits_ordinary_push(self):
        ordinary = {**self.run, "event": "push", "run_number": 14,
                    "head_commit": {"message": "Normal development"}}
        explicit = {**ordinary, "run_number": 13,
                    "head_commit": {"message": "Prepare release [nova-release-checkpoint]"}}
        self.assertEqual(select_full_matrix_run([self.run, ordinary, explicit], self.sha, self.branch), explicit)
        self.assertEqual(select_full_matrix_run([self.run, ordinary], self.sha, self.branch), self.run)
        for candidate in (ordinary, {**explicit, "head_sha": "b"*40},
                          {**explicit, "head_commit": None}, {**explicit, "head_branch": "other"}):
            with self.subTest(candidate=candidate), self.assertRaises(ValueError):
                select_full_matrix_run([candidate], self.sha, self.branch)
        with self.assertRaises(ValueError):
            select_full_matrix_run([self.run, {**explicit, "status": "in_progress", "conclusion": None}],
                                   self.sha, self.branch)

    def test_full_matrix_not_partial_or_skipped(self):
        def job(name):
            return dict(name=name, status="completed", conclusion="success", run_id=self.run["id"],
                        run_attempt=self.run["run_attempt"], head_sha=self.sha)
        jobs = [job(name) for name in sorted(MATRIX)]
        verify_jobs(jobs, MATRIX, self.run)
        for altered in (jobs[:-1], jobs + jobs[:1], [{**jobs[0], "conclusion": "skipped"}] + jobs[1:]):
            with self.assertRaises(ValueError):
                verify_jobs(altered, MATRIX, self.run)
        verify_jobs([job(n) for n in CHECKPOINT], CHECKPOINT, self.run)
        for wrong in ({"run_id": 999}, {"run_attempt": 2}, {"head_sha": "b" * 40}, {"head_sha": None}):
            with self.subTest(wrong=wrong), self.assertRaises(ValueError):
                verify_jobs([{**jobs[0], **wrong}] + jobs[1:], MATRIX, self.run)


class ReleaseVersionTest(unittest.TestCase):
    def test_first_candidate_and_increasing_version(self):
        sha = "a" * 40
        refs = "\n".join([f"{sha}\trefs/tags/nova-gallery-signed-rc-20-a1",
                          f"{sha}\trefs/tags/nova-gallery-signed-rc-20-a2",
                          f"{sha}\trefs/tags/nova-gallery-signed-rc-9-a3"])
        self.assertEqual(verify_version("1", ""), 0)
        self.assertEqual(verify_version("21", refs), 20)
        for code in ("20", "19", "0", "01", "1000000000"):
            with self.subTest(code=code), self.assertRaises(ValueError):
                verify_version(code, refs)

    def test_latest_prior_signed_candidate_uses_numeric_version_and_attempt(self):
        sha = "a" * 40
        refs = "\n".join(f"{sha}\trefs/tags/nova-gallery-signed-rc-{code}-a{attempt}"
                         for code, attempt in ((9, 99), (20, 2), (20, 11), (20, 3)))
        self.assertEqual(latest_signed_candidate(refs), (20, 11, "nova-gallery-signed-rc-20-a11"))
        self.assertEqual(latest_signed_candidate(""), (0, 0, ""))

    def test_ambiguous_history_fails_closed(self):
        for line in ("invalid", "a" * 40 + "\trefs/tags/nova-gallery-signed-rc-unknown"):
            with self.subTest(line=line), self.assertRaises(ValueError):
                verify_version("22", line)


class ReleaseAssetPolicyTest(unittest.TestCase):
    def test_provenance_matches_independent_signing_runtime_and_payload_receipts(self):
        sha = "a" * 40
        tag = "nova-gallery-signed-rc-257-a2"
        evidence = ["signing_cert_sha256=" + "b"*64, "full_matrix_run_id=123",
                    "full_matrix_run_attempt=1", "sdk37_checkpoint_run_id=456",
                    "sdk37_checkpoint_run_attempt=2", "offline_asset_count=10",
                    "offline_asset_manifest_sha256=" + "c"*64,
                    "native_dex_count=2", "native_dex_manifest_sha256=" + "d"*64,
                    "previous_signed_candidate=none"]
        lines = ["source_sha=" + sha, "version_code=257", "run_attempt=2",
                 "run_id=789", "variant=release", "min_sdk=24", "target_sdk=37"] + evidence
        verify_signed_provenance(lines, tag, sha, "789", evidence)
        for index, field in enumerate(evidence):
            changed = lines.copy()
            changed[-len(evidence)+index] = field.split("=")[0] + "=wrong"
            with self.subTest(field=field), self.assertRaises(ValueError):
                verify_signed_provenance(changed, tag, sha, "789", evidence)
            with self.assertRaises(ValueError):
                verify_signed_provenance(lines + [field], tag, sha, "789", evidence)
        with self.assertRaises(ValueError):
            verify_signed_provenance(lines, tag, sha, "789", evidence[:-1])
        with self.assertRaises(ValueError):
            verify_signed_provenance(lines, tag, sha, "789", evidence + evidence[:1])

    def test_upload_must_be_complete_before_publication(self):
        digest = "a" * 64
        receipt = dict(name="app-debug.apk", state="uploaded", size=123,
                       digest="sha256:" + digest,
                       browser_download_url="https://github.com/example/project/releases/download/test/app-debug.apk")
        self.assertEqual(verify_uploaded_asset(receipt, "app-debug.apk", 123, digest),
                         receipt["browser_download_url"])
        for change in ({"name": "wrong.apk"}, {"state": "starter"}, {"size": 0},
                       {"digest": "sha256:" + "b" * 64}, {"browser_download_url": None}):
            with self.subTest(change=change), self.assertRaises(ValueError):
                verify_uploaded_asset({**receipt, **change}, "app-debug.apk", 123, digest)


    def test_preview_summary_requires_post_publication_canonical_urls(self):
        repo = "example/project"
        tag = "nova-gallery-preview-412-a1"
        source = "a" * 40
        expected = {"app-debug.apk": (123, "b" * 64),
                    "app-debug.apk.sha256": (80, "c" * 64)}
        prefix = f"https://github.com/{repo}/releases/download/"
        assets = [dict(name=name, state="uploaded", size=size, digest="sha256:" + digest,
                       browser_download_url=prefix + tag + "/" + name)
                  for name, (size, digest) in expected.items()]
        release = dict(id=42, tag_name=tag, target_commitish=source,
                       draft=False, prerelease=True, assets=assets)
        self.assertEqual(verify_published_preview(release, repo, tag, source, 42, expected),
                         {a["name"]: a["browser_download_url"] for a in assets})
        # The actual reported 404: upload receipts use an untagged draft path.
        for i in range(len(assets)):
            for bad in ("untagged-e4631257d8b76593a003", "nova-gallery-preview-411-a1"):
                changed = [dict(a) for a in assets]
                changed[i]["browser_download_url"] = prefix + bad + "/" + changed[i]["name"]
                with self.subTest(asset=i, tag=bad), self.assertRaises(ValueError):
                    verify_published_preview({**release, "assets": changed},
                                             repo, tag, source, 42, expected)
        for change in ({"draft": True}, {"id": 43}, {"tag_name": "wrong"},
                       {"target_commitish": "b"*40}, {"prerelease": False},
                       {"assets": assets[:1]}, {"assets": assets[:1] * 2},
                       {"assets": [{**assets[0], "size": 0}, assets[1]]},
                       {"assets": [{**assets[0], "digest": "sha256:"+"d"*64}, assets[1]]}):
            with self.subTest(change=change), self.assertRaises(ValueError):
                verify_published_preview({**release, **change}, repo, tag, source, 42, expected)

    def test_signed_draft_requires_all_exact_source_assets_before_publication(self):
        with tempfile.TemporaryDirectory() as temp:
            paths = [Path(temp) / name for name in ("app-release.apk", "app-release.aab",
                     "nova-release-checksums.sha256", "nova-release-provenance.txt")]
            assets = []
            for path in paths:
                if path.name == "nova-release-checksums.sha256":
                    body = "".join(f"{hashlib.sha256(p.name.encode()).hexdigest()}  {p.name}\n"
                                   for p in paths[:2]).encode("ascii")
                elif path.name == "nova-release-provenance.txt":
                    body = ("source_sha=" + "a"*40 + "\nrun_id=1234\nrun_attempt=2\nvariant=release\nmin_sdk=24\ntarget_sdk=37\nversion_code=257\nsigning_cert_sha256=" + "b"*64 + "\n").encode("ascii")
                else:
                    body = path.name.encode()
                path.write_bytes(body)
                assets.append(dict(name=path.name, state="uploaded", size=len(body),
                                   digest="sha256:" + hashlib.sha256(body).hexdigest(),
                                   browser_download_url="https://github.com/example/project/releases/download/nova-gallery-signed-rc-257-a2/" + path.name))
            release = dict(id=123, tag_name="nova-gallery-signed-rc-257-a2", target_commitish="a"*40,
                           draft=True, prerelease=True, assets=assets)
            self.assertEqual(verify_signed_draft([[], [release]], "nova-gallery-signed-rc-257-a2", "a"*40, paths, "example/project"), 123)
            with self.assertRaises(ValueError):
                verify_signed_draft([[release]], "nova-gallery-signed-rc-257-a2", "a"*40, paths, "example/project", "9999")
            for wrong_url in ("https://github.com/other/project/releases/download/nova-gallery-signed-rc-257-a2/app-release.apk",
                              "https://github.com/example/project/releases/download/old/app-release.apk"):
                wrong_assets = [{**assets[0], "browser_download_url": wrong_url}] + assets[1:]
                with self.assertRaises(ValueError):
                    verify_signed_draft([[{**release, "assets": wrong_assets}]], "nova-gallery-signed-rc-257-a2", "a"*40, paths, "example/project")
            for change in ({"draft": False}, {"prerelease": False}, {"target_commitish": "b"*40},
                           {"assets": assets[:-1]}, {"assets": assets[:-1] + assets[:1]},
                           {"assets": [{**assets[0], "digest": "sha256:"+"b"*64}] + assets[1:]}):
                with self.subTest(change=change), self.assertRaises(ValueError):
                    verify_signed_draft([[{**release, **change}]], "nova-gallery-signed-rc-257-a2", "a"*40, paths)
            for missing_digest in (None, ""):
                incomplete = [{**assets[0], "digest": missing_digest}] + assets[1:]
                with self.assertRaises(ValueError):
                    verify_signed_draft([[{**release, "assets": incomplete}]], "nova-gallery-signed-rc-257-a2", "a"*40, paths, "example/project")
            # Matching upload metadata cannot authorize an incorrect
            # checksum document or provenance from another source.
            provenance = paths[3].read_bytes()
            for path, content in ((paths[2], b"wrong checksum\n"),
                                  (paths[3], b"source_sha=wrong\n"),
                                  (paths[3], provenance.replace(b"version_code=257", b"version_code=258")),
                                  (paths[3], provenance.replace(b"run_attempt=2", b"run_attempt=3")),
                                  (paths[3], provenance.replace(b"variant=release", b"variant=debug")),
                                  (paths[3], provenance.replace(b"target_sdk=37", b"target_sdk=36")),
                                  (paths[3], provenance + b"version_code=257\n"),
                                  (paths[3], provenance.replace(b"signing_cert_sha256=", b"missing_signer="))):
                original = path.read_bytes()
                path.write_bytes(content)
                altered = [{**asset, "size": len(content),
                            "digest": "sha256:" + hashlib.sha256(content).hexdigest()}
                           if asset["name"] == path.name else asset for asset in assets]
                with self.assertRaises(ValueError):
                    verify_signed_draft([[{**release, "assets": altered}]], "nova-gallery-signed-rc-257-a2", "a"*40, paths)
                path.write_bytes(original)


if __name__ == "__main__":
    unittest.main()
