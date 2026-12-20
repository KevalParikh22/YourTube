"""Open from my phone: one Tailscale name added to the allowed hosts, the token still required."""
import http.client
import json
import threading
import unittest
from http.server import ThreadingHTTPServer
from unittest import mock

import dashboard
import llm

PHONE = "my-pc.tail1234.ts.net"


class RemoteAccessTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), dashboard.Handler)
        cls.addr = f"127.0.0.1:{cls.server.server_address[1]}"
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def setUp(self):
        self.addCleanup(setattr, dashboard, "TOKEN", None)
        dashboard.TOKEN = "s3cret-token"
        self.cookie = f"{dashboard.TOKEN_COOKIE}_{self.server.server_port}=s3cret-token"
        self.set_host("")
        self.addCleanup(self.set_host, "")

    def set_host(self, host):
        s = llm.load_settings()
        s["remote_host"] = host
        llm.save_settings(s)
        dashboard._remote_cache["mtime"] = None   # same-second writes keep the file time

    def req(self, method, path, host="127.0.0.1", cookie=True, body=None):
        conn = http.client.HTTPConnection(self.addr)
        headers = {"Host": host}
        if cookie:
            headers["Cookie"] = self.cookie
        if body is not None:
            headers.update({"X-YTKB": "1", "Content-Type": "application/json"})
        conn.request(method, path, body=None if body is None else json.dumps(body), headers=headers)
        r = conn.getresponse()
        data = r.read()
        conn.close()
        return r.status, r.getheader("Set-Cookie"), data

    def test_phone_name_refused_until_turned_on(self):
        self.assertEqual(self.req("GET", "/api/state", host=PHONE)[0], 403)
        self.set_host(PHONE)
        self.assertEqual(self.req("GET", "/api/state", host=PHONE)[0], 200)
        self.assertEqual(self.req("GET", "/api/state", host=PHONE, cookie=False)[0], 401)   # the token stays required
        self.assertEqual(self.req("GET", "/api/state", host="other-pc.tail1234.ts.net")[0], 403)
        self.assertEqual(self.req("GET", "/api/state", host="evil.example")[0], 403)

    def test_turn_on_only_here_and_only_tailscale_names(self):
        for bad in ("evil.example", f"{PHONE}.evil.example", "a..ts.net", "ts.net", "-x.ts.net", 5):
            self.assertEqual(self.req("POST", "/api/remote", body={"host": bad})[0], 400, bad)
        status, _, data = self.req("POST", "/api/remote", body={"host": PHONE.upper() + "."})
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(data)["link"], f"https://{PHONE}/?t=s3cret-token")
        self.assertEqual(llm.load_settings()["remote_host"], PHONE)
        # From the phone: still on, but no link (token) is shown and nothing can be changed
        status, _, data = self.req("GET", "/api/remote", host=PHONE)
        self.assertEqual((status, json.loads(data)["link"], json.loads(data)["local"]), (200, None, False))
        self.assertEqual(self.req("POST", "/api/remote", host=PHONE, body={"host": ""})[0], 403)
        self.assertEqual(self.req("POST", "/api/remote", body={"host": ""})[0], 200)
        self.assertEqual(self.req("GET", "/api/state", host=PHONE)[0], 403)

    def test_cookie_is_secure_over_the_phone_address(self):
        self.set_host(PHONE)
        self.assertNotIn("Secure", self.req("GET", "/?t=s3cret-token", cookie=False)[1])
        self.assertIn("Secure", self.req("GET", "/?t=s3cret-token", host=PHONE, cookie=False)[1])

    def test_app_manifest_and_icons_need_no_token(self):
        status, _, data = self.req("GET", "/static/manifest.webmanifest", cookie=False)
        self.assertEqual(status, 200)
        manifest = json.loads(data)
        for icon in manifest["icons"]:
            self.assertEqual(self.req("GET", icon["src"], cookie=False)[0], 200, icon["src"])
        self.assertEqual(self.req("GET", "/static/app.js", cookie=False)[0], 401)   # the app itself still needs it

    def test_folder_never_opens_for_the_phone(self):
        handler = dashboard.Handler.__new__(dashboard.Handler)
        handler.client_address = ("127.0.0.1", 5000)   # tailscale serve connects locally
        handler.headers = {"Host": PHONE}
        with mock.patch("os.path.exists", return_value=False):
            self.assertFalse(handler._can_open_folder())
            handler.headers = {"Host": "127.0.0.1:8765"}
            self.assertTrue(handler._can_open_folder())

    def test_tailscale_name_from_status(self):
        out = mock.Mock(stdout=json.dumps({"Self": {"DNSName": "My-PC.tail1234.ts.net."}}))
        with mock.patch("shutil.which", return_value="/usr/bin/tailscale"), mock.patch("subprocess.run", return_value=out):
            self.assertEqual(dashboard.tailscale_name(), PHONE)
        with mock.patch("shutil.which", return_value=None):
            self.assertIsNone(dashboard.tailscale_name())


if __name__ == "__main__":
    unittest.main()
