"""Run this ONCE on your own computer to authorize uploads to your channel.

    python3 get_refresh_token.py path/to/client_secret.json

It opens your browser, you sign in to the Google account that owns the
channel, and it prints three values to save as environment variables in the
cloud environment (YT_CLIENT_ID, YT_CLIENT_SECRET, YT_REFRESH_TOKEN).
Needs only Python 3, no extra packages. Do not paste the output into a chat.
"""
import http.server
import json
import secrets
import sys
import urllib.parse
import urllib.request
import webbrowser

# upload: post the daily Short. readonly: read view counts for pipeline/report.py.
SCOPE = ("https://www.googleapis.com/auth/youtube.upload "
         "https://www.googleapis.com/auth/youtube.readonly")
PORT = 8765


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    cfg = json.load(open(sys.argv[1]))
    cfg = cfg.get("installed") or cfg.get("web")
    client_id, client_secret = cfg["client_id"], cfg["client_secret"]
    redirect = f"http://127.0.0.1:{PORT}"
    state = secrets.token_urlsafe(16)
    url = "https://accounts.google.com/o/oauth2/v2/auth?" + urllib.parse.urlencode({
        "client_id": client_id, "redirect_uri": redirect, "response_type": "code",
        "scope": SCOPE, "access_type": "offline", "prompt": "consent", "state": state,
    })
    result = {}

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
            if q.get("state", [""])[0] == state and "code" in q:
                result["code"] = q["code"][0]
                msg = "Done. You can close this tab and go back to the terminal."
            else:
                msg = "Authorization failed: " + q.get("error", ["unknown"])[0]
            self.send_response(200)
            self.send_header("Content-Type", "text/plain")
            self.end_headers()
            self.wfile.write(msg.encode())

        def log_message(self, *args):
            pass

    print("Opening your browser. If it doesn't open, visit:\n" + url)
    webbrowser.open(url)
    server = http.server.HTTPServer(("127.0.0.1", PORT), Handler)
    while "code" not in result:
        server.handle_request()

    data = urllib.parse.urlencode({
        "code": result["code"], "client_id": client_id, "client_secret": client_secret,
        "redirect_uri": redirect, "grant_type": "authorization_code",
    }).encode()
    tokens = json.load(urllib.request.urlopen("https://oauth2.googleapis.com/token", data=data))
    if "refresh_token" not in tokens:
        sys.exit("No refresh token returned. Remove the app's access at "
                 "myaccount.google.com/permissions and run this again.")
    print("\nSave these as environment variables in the cloud environment:\n")
    print(f"YT_CLIENT_ID={client_id}")
    print(f"YT_CLIENT_SECRET={client_secret}")
    print(f"YT_REFRESH_TOKEN={tokens['refresh_token']}")


if __name__ == "__main__":
    main()
