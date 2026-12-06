"""
Haptic Knob Lab - live server.

  python server.py            then open http://127.0.0.1:8794
  python server.py --no-browser

Serves the same screen as the simulator (../app) plus a small JSON API, and starts the
real-time worker process (rt_worker.py) that owns the drive link. Listens on this PC only.
Nothing talks to the drive until the screen asks for stage 1 (Connect).
"""
import argparse
import json
import multiprocessing as mp
import os
import sys
import threading
import time
import webbrowser
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.normpath(os.path.join(HERE, '..', 'app'))
sys.path.insert(0, HERE)

import rt_worker  # noqa: E402
import drive_link  # noqa: E402

ALLOWED = {'settings', 'mode', 'zero', 'resetI', 'newNut', 'stop', 'enable', 'hand', 'connect', 'listen', 'feel',
           'back', 'disconnect', 'faultReset', 'measureStart', 'measureEnd', 'test', 'reverse',
           'record', 'restoreSettings', 'lock',
           'dirCheck', 'pairFree', 'game'}   # v0.6.0 Games   # v0.3.3: 'lock' was missing, so Safe Dial never re-locked on the drive


class State:
    boot = '%.3f' % time.time()
    polled = False                # an already-open page has checked in (it reloads itself; no new tab)   # changes every time the server starts: the page reloads itself on a new one
    q = None
    tel = None
    hb = None
    proc = None


def make_handler():
    class H(SimpleHTTPRequestHandler):
        # v0.6.0: the Marble Maze loads three.js as a module, which browsers refuse unless it is served as
        # JavaScript; some Windows registries map .js to text/plain, so say it here
        extensions_map = dict(SimpleHTTPRequestHandler.extensions_map, **{'.js': 'text/javascript', '.mjs': 'text/javascript'})

        def __init__(self, *a, **kw):
            super().__init__(*a, directory=APP, **kw)

        def log_message(self, *a):
            pass

        def end_headers(self):
            self.send_header('Cache-Control', 'no-store')
            super().end_headers()

        def _json(self, obj, code=200):
            body = json.dumps(obj).encode()
            self.send_response(code)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            if self.path.startswith('/api/status'):
                State.polled = True
                State.hb.value = time.perf_counter()
                raw = State.tel.read()
                alive = State.proc.is_alive()
                if raw is None:
                    return self._json({'stage': 'starting', 'workerAlive': alive, 'boot': State.boot})
                d = json.loads(raw)
                d['workerAlive'] = alive
                d['boot'] = State.boot
                return self._json(d)
            if self.path.startswith('/api/adapters'):
                return self._json(drive_link.list_adapters())
            return super().do_GET()

        def do_POST(self):
            if not self.path.startswith('/api/cmd'):
                return self._json({'error': 'not found'}, 404)
            # Only accept requests from this page (a web page on another site can't post JSON here).
            if self.headers.get('Content-Type', '').split(';')[0] != 'application/json':
                return self._json({'error': 'json only'}, 415)
            n = int(self.headers.get('Content-Length', '0') or 0)
            try:
                m = json.loads(self.rfile.read(min(n, 65536)) or b'{}')
            except ValueError:
                return self._json({'error': 'bad json'}, 400)
            if not isinstance(m, dict) or m.get('cmd') not in ALLOWED:
                return self._json({'error': 'unknown command'}, 400)
            State.hb.value = time.perf_counter()
            State.q.put(m)
            return self._json({'ok': True})
    return H


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=8794)
    ap.add_argument('--no-browser', action='store_true')
    ap.add_argument('--fake-cpr', type=int, default=131072)
    args = ap.parse_args()

    State.q = mp.Queue()
    State.tel = rt_worker.TelemetryBuffer(create=True)
    State.hb = mp.Value('d', 0.0, lock=False)
    State.proc = mp.Process(target=rt_worker.main, name='hk-rt',
                            args=(State.q, State.tel.name, State.hb, {'fake_cpr': args.fake_cpr}), daemon=True)
    State.proc.start()

    srv = ThreadingHTTPServer(('127.0.0.1', args.port), make_handler())
    url = 'http://127.0.0.1:%d/' % args.port
    print('Haptic Knob Lab LIVE server at', url)
    print('Close this window (or press Ctrl+C) to stop. The drive is switched off on exit.')
    if not args.no_browser:
        # an app tab left open from before polls every 0.5 s and reloads itself: only open a tab if none did
        threading.Timer(2.0, lambda: None if State.polled else webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        print('Shutting down: drive off, link closed...')
        try:
            State.q.put({'cmd': 'disconnect'})
            State.q.put({'cmd': 'quit'})
            State.proc.join(3)
        finally:
            if State.proc.is_alive():
                State.proc.terminate()
            State.tel.close(unlink=True)
            srv.server_close()


if __name__ == '__main__':
    mp.freeze_support()
    main()
