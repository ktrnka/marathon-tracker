#!/usr/bin/env python3
"""Check that each camera's still image and HLS playlist still answer.

Polite by design: one request at a time, a pause between requests (default 1 s), header-only
requests for stills, and only shown cameras unless --all. A full run over the shown cameras is
about 25 requests. It reports; it doesn't edit data/cameras.csv.

Usage: python3 scripts/check_cameras.py [--all] [--delay 1.0]
"""
import argparse, csv, sys, time, urllib.request, urllib.error

ROOT = __file__.rsplit("/scripts/", 1)[0]
UA = "marathon-tracker camera check (https://github.com/ktrnka/marathon-tracker)"
ORIGIN = "https://ktrnka.github.io"


def request(url, method="GET"):
    req = urllib.request.Request(url, method=method, headers={"User-Agent": UA, "Origin": ORIGIN})
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            if method == "GET":
                r.read(65536)
            return r.status, r.headers.get("Access-Control-Allow-Origin")
    except urllib.error.HTTPError as e:
        return e.code, None
    except Exception as e:  # timeouts, DNS, TLS
        return type(e).__name__, None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--all", action="store_true", help="also check show=no cameras")
    ap.add_argument("--delay", type=float, default=1.0, help="seconds between requests (min 0.5)")
    args = ap.parse_args()
    delay = max(0.5, args.delay)

    rows = list(csv.DictReader(open(f"{ROOT}/data/cameras.csv", newline="")))
    rows = [r for r in rows if args.all or r["show"] == "yes"]
    bad = 0
    print(f"{'mile':>6}  {'id':<20} {'still':<6} {'stream':<6} cors")
    for r in rows:
        still = stream = cors = "-"
        if r["still_url"].lower().endswith((".jpg", ".jpeg", ".png")):
            still, _ = request(r["still_url"], "HEAD")
            time.sleep(delay)
        if r["hls_url"]:
            stream, cors = request(r["hls_url"])
            cors = cors or "none"
            time.sleep(delay)
        ok = still in ("-", 200) and stream in ("-", 200) and cors in ("-", "*", ORIGIN)
        bad += not ok
        print(f"{float(r['mile']):>6.2f}  {r['id']:<20} {str(still):<6} {str(stream):<6} {cors}{'' if ok else '   <-- check'}")
    print(f"\n{len(rows)} cameras checked, {bad} need a look")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
