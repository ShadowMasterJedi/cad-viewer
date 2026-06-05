#!/usr/bin/env python3
"""Static file server med API til mappe-listing af STL-filer."""

from __future__ import annotations

import json
import mimetypes
import os
import sys
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

ROOT = Path(__file__).resolve().parent
BROWSE_ROOT = Path(os.environ.get('STL_BROWSE_ROOT', ROOT)).resolve()


def safe_browse_path(rel: str) -> Path:
    rel = unquote(rel or '').strip().lstrip('/')
    rel_path = Path(rel) if rel else Path('.')
    if '..' in rel_path.parts:
        raise ValueError('Ugyldig sti')
    target = (BROWSE_ROOT / rel_path).resolve()
    if target != BROWSE_ROOT and BROWSE_ROOT not in target.parents:
        raise ValueError('Sti uden for tilladt område')
    return target


def list_directory(rel: str) -> dict:
    target = safe_browse_path(rel)
    if not target.exists():
        raise FileNotFoundError('Mappen findes ikke')
    if not target.is_dir():
        raise NotADirectoryError('Ikke en mappe')

    rel_norm = '.' if target == BROWSE_ROOT else str(target.relative_to(BROWSE_ROOT)).replace('\\', '/')
    parent = None
    if target != BROWSE_ROOT:
        parent_path = target.parent
        parent = '.' if parent_path == BROWSE_ROOT else str(parent_path.relative_to(BROWSE_ROOT)).replace('\\', '/')

    entries = []
    try:
        children = sorted(target.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower()))
    except PermissionError as exc:
        raise PermissionError('Ingen adgang til mappen') from exc

    for child in children:
        try:
            stat = child.stat()
        except OSError:
            continue

        is_dir = child.is_dir()
        suffix = child.suffix.lower()
        entry_type = 'dir' if is_dir else ('stl' if suffix == '.stl' else 'file')
        rel_child = str(child.relative_to(BROWSE_ROOT)).replace('\\', '/')

        entries.append({
            'name': child.name,
            'path': rel_child,
            'type': entry_type,
            'size': stat.st_size,
            'modified': datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat(),
        })

    stl_count = sum(1 for e in entries if e['type'] == 'stl')
    return {
        'path': rel_norm,
        'parent': parent,
        'browseRoot': str(BROWSE_ROOT),
        'stlCount': stl_count,
        'entries': entries,
    }


class CadViewerHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, fmt, *args):
        sys.stderr.write('%s - %s\n' % (self.address_string(), fmt % args))

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == '/api/list':
            self.handle_list(parsed)
            return
        if parsed.path == '/api/browse-root':
            self.send_json({'browseRoot': str(BROWSE_ROOT)})
            return
        return super().do_GET()

    def handle_list(self, parsed):
        params = parse_qs(parsed.query)
        rel = params.get('path', [''])[0]
        try:
            payload = list_directory(rel)
            self.send_json(payload)
        except FileNotFoundError:
            self.send_json({'error': 'Mappen findes ikke'}, status=404)
        except (ValueError, NotADirectoryError, PermissionError) as exc:
            self.send_json({'error': str(exc)}, status=400)

    def send_json(self, payload, status=200):
        body = json.dumps(payload, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def guess_type(self, path):
        ctype = mimetypes.guess_type(path)[0]
        if path.endswith('.wasm'):
            return 'application/wasm'
        return ctype or 'application/octet-stream'


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
    server = ThreadingHTTPServer(('0.0.0.0', port), CadViewerHandler)
    print(f'CAD Viewer server på port {port}')
    print(f'  Browse root: {BROWSE_ROOT}')
    print(f'  Sæt STL_BROWSE_ROOT for at browse andre mapper')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nStopper…')
        server.server_close()


if __name__ == '__main__':
    main()
