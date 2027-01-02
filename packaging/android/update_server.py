"""Plays GitHub for the update test: offers the app given as the first argument as version 9.9."""
import hashlib, http.server, io, json, sys, zipfile
b = io.BytesIO()
with zipfile.ZipFile(b, "w") as z:
    z.write(sys.argv[1], "Visu Subtitru Vertejas 9.9 Android/Visu-subtitru-vertejas.apk")
pack = b.getvalue()
asset = {"name": "Visu.Subtitru.Vertejas.9.9.Android.zip", "size": len(pack), "digest": "sha256:" + hashlib.sha256(pack).hexdigest(),
         "browser_download_url": "http://10.0.2.2:8899/app.zip"}


class Handler(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        out = json.dumps({"tag_name": "v9.9", "body": "- Test", "assets": [asset]}).encode() if self.path == "/latest" else pack
        self.send_response(200)
        self.send_header("Content-Length", str(len(out)))
        self.end_headers()
        self.wfile.write(out)


http.server.ThreadingHTTPServer(("0.0.0.0", 8899), Handler).serve_forever()
