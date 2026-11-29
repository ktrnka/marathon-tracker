#!/usr/bin/env python3
"""Offline smoke test: loads the pages in headless Chrome with ALL external hosts blocked,
so it never touches camera servers or the tracker. Checks the DOM the app renders.

Usage: npm run smoke   (or python3 scripts/smoke.py [--chrome PATH])
"""
import argparse, functools, html, http.server, re, shutil, subprocess, sys, tempfile, threading

ROOT = __file__.rsplit("/scripts/", 1)[0]


def serve():
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    handler = functools.partial(Quiet, directory=ROOT)
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{srv.server_address[1]}"


def load(chrome, url, budget_ms=3000):
    with tempfile.TemporaryDirectory() as prof:
        p = subprocess.run(
            [chrome, "--headless=new", "--disable-gpu", "--no-first-run", f"--user-data-dir={prof}",
             "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
             "--enable-logging=stderr", "--v=0", f"--virtual-time-budget={budget_ms}", "--dump-dom", url],
            capture_output=True, text=True, timeout=60)
    errors = [l for l in p.stderr.splitlines() if "Uncaught" in l]
    return p.stdout, errors


def text(dom, el_id):
    m = re.search(r'id="' + el_id + r'"[^>]*>(.*?)</(span|h1|h2|div|a|option)>', dom, re.S)
    return html.unescape(re.sub("<[^>]+>", "", m.group(1))).strip() if m else None


def hidden(dom, el_id):
    return re.search(r'id="' + el_id + r'"[^>]*\shidden', dom) is not None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--chrome", default=shutil.which("google-chrome") or shutil.which("chromium"))
    args = ap.parse_args()
    if not args.chrome:
        sys.exit("smoke: no Chrome/Chromium found; pass --chrome PATH")
    srv, base = serve()
    failures = []

    def check(name, cond, detail=""):
        print(("ok   " if cond else "FAIL ") + name + (f"  ({detail})" if detail and not cond else ""))
        if not cond: failures.append(name)

    K = "name=Keith&goal=4:35&sel=9406136"

    dom, err = load(args.chrome, f"{base}/")
    check("setup form loads", "Open the camera page" in dom and not err, err)
    check("setup form lists waves", dom.count("<option") == 4)

    dom, err = load(args.chrome, f"{base}/watch.html?{K}&now=10:27")
    check("watch: no script errors", not err, err)
    check("watch: title has runner", text(dom, "title") == "Keith at the 2026 Seattle Marathon", text(dom, "title"))
    check("watch: 10:27 → Fremont", text(dom, "name") == "Fremont Ave N & N 34th St NS", text(dom, "name"))
    check("watch: status says now", text(dom, "status") == "Keith expected here now", text(dom, "status"))
    check("watch: tracker panel shown", not hidden(dom, "trackerPanel") and "sel=9406136" in dom)

    dom, err = load(args.chrome, f"{base}/watch.html")
    check("watch, no params: notice shown", not hidden(dom, "notice") and not err)
    check("watch, no params: tracker hidden", hidden(dom, "trackerPanel"))

    dom, err = load(args.chrome, f"{base}/watch.html?name=%3Cimg%20src%3Dx%3E&goal=4:35&now=10:27")
    check("watch: name is escaped", "&lt;img" in dom and "<img src=\"x\"" not in dom and "<img src=x" not in dom)

    # From 07:05 at 600x for ~6 s the clock reaches ~8:05, so the camera must have changed
    # from the first one and the test clock must have moved past 7:05.
    dom, err = load(args.chrome, f"{base}/watch.html?{K}&test=07:05&speed=600", budget_ms=6000)
    check("watch: test clock advances", (text(dom, "testclock") or "").split(" ")[0] not in ("7:05", "7:06"),
          text(dom, "testclock"))
    check("watch: auto-advance moves on", text(dom, "name") != "5th Ave N & Broad St", text(dom, "name"))

    # Mangled params: no injected markup, readable notices, no broken clock.
    dom, err = load(args.chrome, f"{base}/watch.html?{K}&now=garbage")
    check("watch: bad now= ignored", "Invalid" not in (text(dom, "clock") or "") and "ignoring now" in (text(dom, "notice") or ""),
          f"{text(dom, 'clock')} / {text(dom, 'notice')}")
    dom, err = load(args.chrome, f"{base}/watch.html?{K}&test=07:05&speed=-50", budget_ms=3000)
    check("watch: negative speed clamped", (text(dom, "testclock") or "").split(" ")[0] not in ("7:04", "7:03", "7:02"),
          text(dom, "testclock"))
    dom, err = load(args.chrome, f"{base}/watch.html?name=K&goal=4:35&sel=1%22%3E%3Cscript%3Ealert(1)%3C/script%3E")
    check("watch: bad sel rejected, not injected", "<script>alert" not in dom and "tracker ID" in (text(dom, "notice") or "")
          and hidden(dom, "trackerPanel"))
    dom, err = load(args.chrome, f"{base}/watch.html?name=K&goal=4:35&wave=%3Cb%3Ex%3C/b%3E")
    check("watch: bad wave rejected, not injected", "<b>x</b>" not in dom and "unknown wave" in (text(dom, "notice") or ""))

    dom, err = load(args.chrome, f"{base}/about.html")
    check("about page loads", "About this page" in dom and not err)

    srv.shutdown()
    print(f"\n{len(failures)} failed" if failures else "\nall smoke checks passed")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
