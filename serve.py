"""Serves the app's frontend until the Flask app does (on port 8765 unless given another), telling
browsers to check for changes on every load."""

import posixpath
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).parent
APP_PAGE = ROOT / "templates" / "index.html"


class NoCacheHandler(SimpleHTTPRequestHandler):
    def translate_path(self, path: str) -> str:
        # Files under /static/ are served as they are; every other URL gets the app page.
        if posixpath.normpath(unquote(urlsplit(path).path)).startswith("/static/"):
            return super().translate_path(path)
        return str(APP_PAGE)

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


if __name__ == "__main__":
    handler = partial(NoCacheHandler, directory=str(ROOT))
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    ThreadingHTTPServer(("0.0.0.0", port), handler).serve_forever()
