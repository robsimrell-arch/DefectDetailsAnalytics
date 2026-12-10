"""
Backend unit and integration tests for Defect Details Analytics.
"""
import os
import sys
import json
import time
import shutil
import tempfile
import threading
import urllib.request
import urllib.error
import unittest

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if PROJECT_ROOT not in sys.path:
    sys.path.insert(0, PROJECT_ROOT)

import server
from datetime import datetime
from backend import handlers as backend_handlers
from backend.auth import (
    append_solution_comment,
    format_comment_timestamp,
    normalize_display_username,
    session_manager,
    stamp_solution_comment,
)

class TestBackupRotation(unittest.TestCase):
    def setUp(self):
        self.test_dir = tempfile.mkdtemp(prefix="defect_test_backup_")
        self.sample_file = os.path.join(self.test_dir, "test_data.json")
        with open(self.sample_file, "w") as f:
            f.write(json.dumps({"key": "val1"}))

    def tearDown(self):
        shutil.rmtree(self.test_dir, ignore_errors=True)

    def test_rotating_backup_creation_and_pruning(self):
        max_b = 3
        # Directly test create_rotating_backup
        backup_dir = os.path.join(self.test_dir, "backups")
        os.makedirs(backup_dir, exist_ok=True)
        # Create dummy old backups
        for i in range(5):
            fn = f"test_data_2026010{i}_120000.json"
            fp = os.path.join(backup_dir, fn)
            with open(fp, "w") as f:
                f.write("old")
            # set mtime in past
            os.utime(fp, (1700000000 + i * 100, 1700000000 + i * 100))

        # Now call create_rotating_backup
        p = server.create_rotating_backup(self.sample_file, max_backups=max_b)
        self.assertIsNotNone(p)
        self.assertTrue(os.path.exists(p))

        remaining = [f for f in os.listdir(backup_dir) if f.startswith("test_data_")]
        self.assertLessEqual(len(remaining), max_b, f"Backups should be pruned to {max_b}, found {len(remaining)}")

class TestServerEndpoints(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # Bind on ephemeral port
        cls.httpd = server.ThreadedTCPServer(('127.0.0.1', 0), server.LocalHostServerHandler)
        cls.port = cls.httpd.server_address[1]
        cls.server_thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.server_thread.start()
        cls.base_url = f"http://127.0.0.1:{cls.port}"
        time.sleep(0.1)

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()

    def setUp(self):
        session_manager.clear_all()

    def _auth_headers(self, raw_user="BEI\\jdoe", password="pw"):
        sess = session_manager.create_session(raw_user, password, "127.0.0.1", 50000, "PFSHSP4")
        return {"Authorization": f"Bearer {sess['token']}"}

    def test_username_normalization_and_comment_stamping(self):
        self.assertEqual(normalize_display_username("BEI\\jdoe"), "jdoe")
        self.assertEqual(normalize_display_username("CORP/Alice.Smith"), "Alice.Smith")
        self.assertEqual(normalize_display_username("  bob  "), "bob")

        self.assertEqual(format_comment_timestamp(datetime(2026, 12, 10, 8, 5)), "12/10/2026 8:05 AM")
        self.assertEqual(format_comment_timestamp(datetime(2026, 12, 10, 14, 30)), "12/10/2026 2:30 PM")

        s1 = stamp_solution_comment("", "Replaced U4", "jdoe", timestamp="12/10/2026 8:05 AM")
        self.assertEqual(s1, "[jdoe | 12/10/2026 8:05 AM]: Replaced U4")

        # Unchanged timestamped lines keep original author and timestamp
        s2 = stamp_solution_comment(
            s1,
            "[jdoe | 12/10/2026 8:05 AM]: Replaced U4\nVerified on ICT",
            "asmith",
            timestamp="12/10/2026 9:15 AM",
        )
        self.assertEqual(
            s2,
            "[jdoe | 12/10/2026 8:05 AM]: Replaced U4\n[asmith | 12/10/2026 9:15 AM]: Verified on ICT",
        )

        # Unchanged legacy unprefixed lines stay unprefixed verbatim
        legacy_preserved = stamp_solution_comment(
            "Test 23456",
            "Test 23456\nConfirmed fix on station 2",
            "jdoe",
            timestamp="12/10/2026 10:00 AM",
        )
        self.assertEqual(
            legacy_preserved,
            "Test 23456\n[jdoe | 12/10/2026 10:00 AM]: Confirmed fix on station 2",
        )

        # Appending stacks oldest-on-top and preserves legacy unprefixed lines
        appended = append_solution_comment(
            "Test 23456",
            "Added new note",
            "BEI\\jdoe",
            timestamp="12/10/2026 10:05 AM",
        )
        self.assertEqual(appended, "Test 23456\n[jdoe | 12/10/2026 10:05 AM]: Added new note")

        # Editing an existing line re-stamps with current author + timestamp without double prefix
        s3 = stamp_solution_comment(
            s2,
            "[jdoe | 12/10/2026 8:05 AM]: Replaced U4 and R12\n[asmith | 12/10/2026 9:15 AM]: Verified on ICT",
            "jdoe",
            timestamp="12/10/2026 11:00 AM",
        )
        self.assertEqual(
            s3,
            "[jdoe | 12/10/2026 11:00 AM]: Replaced U4 and R12\n[asmith | 12/10/2026 9:15 AM]: Verified on ICT",
        )

        s4 = stamp_solution_comment(s3, "   \n  ", "jdoe")
        self.assertEqual(s4, "")

    def test_unauthenticated_endpoints_blocked(self):
        protected_gets = [
            "/api/annotations",
            "/api/dataset",
            "/api/auth/session",
            "/data/fix_annotations.json",
            "/data/fix_annotations.js",
        ]
        for path in protected_gets:
            req = urllib.request.Request(f"{self.base_url}{path}")
            with self.assertRaises(urllib.error.HTTPError, msg=f"GET {path} should return 401") as ctx:
                urllib.request.urlopen(req, timeout=5)
            self.assertEqual(ctx.exception.code, 401)

        protected_posts = [
            ("/api/annotations", b'{"key":"k"}'),
            ("/api/dataset", b"[]"),
            ("/api/pfs/sn-route", b'{"serialNumber":"SN1"}'),
        ]
        for path, body in protected_posts:
            req = urllib.request.Request(
                f"{self.base_url}{path}",
                data=body,
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with self.assertRaises(urllib.error.HTTPError, msg=f"POST {path} should return 401") as ctx:
                urllib.request.urlopen(req, timeout=5)
            self.assertEqual(ctx.exception.code, 401)

    def test_get_status(self):
        url = f"{self.base_url}/api/status"
        req = urllib.request.Request(url)
        with urllib.request.urlopen(req, timeout=10) as resp:
            self.assertEqual(resp.status, 200)
            data = json.loads(resp.read().decode('utf-8'))
            self.assertEqual(data.get('status'), 'online')
            self.assertTrue(data.get('auth_required'))
            self.assertEqual(data.get('auth_site', {}).get('database'), 'PFSHSP4')
            self.assertIn('active_data_dir', data)
            self.assertIn('port', data)

    def test_get_annotations_and_session_lifecycle(self):
        headers = self._auth_headers("BEI\\jdoe")
        sess_req = urllib.request.Request(f"{self.base_url}/api/auth/session", headers=headers)
        with urllib.request.urlopen(sess_req, timeout=10) as resp:
            self.assertEqual(resp.status, 200)
            s_data = json.loads(resp.read().decode('utf-8'))
            self.assertTrue(s_data.get('authenticated'))
            self.assertEqual(s_data.get('user', {}).get('username'), 'jdoe')

        url = f"{self.base_url}/api/annotations"
        req = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(req, timeout=10) as resp:
            self.assertEqual(resp.status, 200)
            data = json.loads(resp.read().decode('utf-8'))
            self.assertIsInstance(data, dict)

        logout_req = urllib.request.Request(f"{self.base_url}/api/auth/logout", data=b"{}", headers=headers, method="POST")
        with urllib.request.urlopen(logout_req, timeout=5) as resp:
            self.assertEqual(resp.status, 200)

        with self.assertRaises(urllib.error.HTTPError) as ctx:
            urllib.request.urlopen(urllib.request.Request(f"{self.base_url}/api/auth/session", headers=headers), timeout=5)
        self.assertEqual(ctx.exception.code, 401)

    def test_annotation_post_attribution_and_confirm_tracking(self):
        temp_data_dir = tempfile.mkdtemp(prefix="defect_test_anns_")
        orig_get_dirs = backend_handlers.get_all_candidate_data_dirs
        backend_handlers.get_all_candidate_data_dirs = lambda: [temp_data_dir]
        try:
            jdoe_headers = {"Content-Type": "application/json", **self._auth_headers("BEI\\jdoe")}
            asmith_headers = {"Content-Type": "application/json", **self._auth_headers("asmith")}

            def post_ann(headers, body):
                req = urllib.request.Request(
                    f"{self.base_url}/api/annotations",
                    data=json.dumps(body).encode("utf-8"),
                    headers=headers,
                    method="POST",
                )
                with urllib.request.urlopen(req, timeout=10) as resp:
                    self.assertEqual(resp.status, 200)
                    return json.loads(resp.read().decode("utf-8"))

            # Seed a legacy unprefixed annotation on disk
            legacy_file = os.path.join(temp_data_dir, "fix_annotations.json")
            with open(legacy_file, "w", encoding="utf-8") as f:
                json.dump({
                    "LEG1_2026-01-01_U1_OPEN": {
                        "key": "LEG1_2026-01-01_U1_OPEN",
                        "serialNo": "LEG1",
                        "faDate": "2026-01-01",
                        "confirmedFix": "Pending",
                        "fixComment": "Legacy unprefixed memo",
                    }
                }, f)

            r_leg = post_ann(jdoe_headers, {
                "key": "LEG1_2026-01-01_U1_OPEN",
                "serialNo": "LEG1",
                "faDate": "2026-01-01",
                "appendComment": "Follow-up from jdoe",
            })
            leg_lines = r_leg["annotation"]["fixComment"].split("\n")
            self.assertEqual(leg_lines[0], "Legacy unprefixed memo")
            self.assertRegex(leg_lines[1], r"^\[jdoe \| \d{1,2}/\d{1,2}/\d{4} \d{1,2}:\d{2} [AP]M\]: Follow-up from jdoe$")

            r1 = post_ann(jdoe_headers, {
                "key": "SN1_2026-01-01_U4_OPEN",
                "aliasKey": "SN1_2026-01-01",
                "serialNo": "SN1",
                "faDate": "2026-01-01",
                "refDes": "U4",
                "defectDescription": "OPEN",
                "confirmedFix": "Yes",
                "fixComment": "Replaced U4",
            })
            ann1 = r1["annotation"]
            self.assertRegex(ann1["fixComment"], r"^\[jdoe \| \d{1,2}/\d{1,2}/\d{4} \d{1,2}:\d{2} [AP]M\]: Replaced U4$")
            self.assertEqual(ann1["confirmedBy"], "jdoe")
            self.assertEqual(ann1["updatedBy"], "jdoe")

            # Second user appends via appendComment (oldest-on-top) -> preserves first line, timestamp & confirmedBy='jdoe'
            r2 = post_ann(asmith_headers, {
                "key": "SN1_2026-01-01_U4_OPEN",
                "serialNo": "SN1",
                "faDate": "2026-01-01",
                "refDes": "U4",
                "defectDescription": "OPEN",
                "appendComment": "Verified on ICT",
            })
            ann2 = r2["annotation"]
            lines2 = ann2["fixComment"].split("\n")
            self.assertEqual(len(lines2), 2)
            self.assertEqual(lines2[0], ann1["fixComment"])
            self.assertRegex(lines2[1], r"^\[asmith \| \d{1,2}/\d{1,2}/\d{4} \d{1,2}:\d{2} [AP]M\]: Verified on ICT$")
            self.assertEqual(ann2["confirmedBy"], "jdoe")
            self.assertEqual(ann2["updatedBy"], "asmith")

            # Reverting to Pending clears confirmedBy and clearing comment saves ''
            r3 = post_ann(asmith_headers, {
                "key": "SN1_2026-01-01_U4_OPEN",
                "serialNo": "SN1",
                "faDate": "2026-01-01",
                "refDes": "U4",
                "defectDescription": "OPEN",
                "confirmedFix": "Pending",
                "fixComment": "",
            })
            ann3 = r3["annotation"]
            self.assertEqual(ann3["fixComment"], "")
            self.assertEqual(ann3["confirmedBy"], "")
            self.assertIsNone(ann3["confirmedAt"])
        finally:
            backend_handlers.get_all_candidate_data_dirs = orig_get_dirs
            shutil.rmtree(temp_data_dir, ignore_errors=True)

    def test_status_reports_fresh_dataset_mtime(self):
        url = f"{self.base_url}/api/status"
        req = urllib.request.Request(url)
        with urllib.request.urlopen(req, timeout=10) as resp:
            self.assertEqual(resp.status, 200)
            data = json.loads(resp.read().decode('utf-8'))
            self.assertIn('dataset_updated_at', data)
            # mtime should be a non-empty string representing timestamp
            self.assertTrue(len(data['dataset_updated_at']) > 0)

    def test_post_dataset_validation(self):
        url = f"{self.base_url}/api/dataset"
        headers = {'Content-Type': 'application/json', **self._auth_headers()}
        # Test empty body rejection
        req = urllib.request.Request(url, data=b"[]", headers=headers, method='POST')
        try:
            with urllib.request.urlopen(req, timeout=5) as resp:
                self.fail("Server should reject empty dataset")
        except urllib.error.HTTPError as e:
            self.assertEqual(e.code, 500)

        # Test direct cache status function
        from backend.network_utils import get_latest_dataset_status
        mtime = get_latest_dataset_status()
        self.assertGreater(mtime, 0)

    def test_static_index_html(self):
        url = f"{self.base_url}/index.html"
        req = urllib.request.Request(url)
        with urllib.request.urlopen(req, timeout=10) as resp:
            self.assertEqual(resp.status, 200)
            content = resp.read().decode('utf-8')
            self.assertIn("Defect Details", content)

if __name__ == '__main__':
    unittest.main()
