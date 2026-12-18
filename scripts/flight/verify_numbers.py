"""Check the page data against the paper (camera-ready text) and the episode rules.

Usage (from the repository root):
  python3 -I scripts/flight/verify_numbers.py [--paper <camera-ready text, e.g. from pdftotext -layout>] \
      [--corpus public/data/corpus] [--flight public/data/flight]

1. With --paper: every paper value used below is looked up in the paper text (so the typed constants are the printed ones).
2. Corpus: recomputes the paper's numbers from the per-episode records where they exist and compares.
3. Episodes: schema keys, array lengths, 10 Hz grid, window rule (t >= -10 s; success: entry + 3 s, plus one interpolation sample for real flights), bias bounds,
   decision times, gzip size, real-flight start distance against Table 6, paper values in meta, wording rules.
Rows: PASS, FAIL, KNOWN (a documented, explained difference) or INFO. Exit status 1 on any FAIL.
"""
from __future__ import annotations

import argparse
import glob
import gzip
import json
import math
import os
import re
import statistics as st
import sys

REG = ["cyl_20m", "sph_20m", "cyl_10m", "sph_10m"]
rows = []


def chk(name, got, want, tol=0.05, note="", known=False):
    num = lambda x: isinstance(x, (int, float)) and not isinstance(x, bool)
    if isinstance(want, (list, tuple)) and all(num(w) for w in want) and want:
        ok = len(got) == len(want) and all(num(g) and abs(g - w) <= tol for g, w in zip(got, want))
    elif isinstance(want, (list, tuple)):
        ok = list(got) == list(want)
    elif isinstance(want, bool) or not isinstance(want, (int, float)):
        ok = got == want
    else:
        ok = got is not None and abs(got - want) <= tol
    rows.append(("PASS" if ok else ("KNOWN" if known else "FAIL"), name, got, want, note))
    return ok


def info(name, got, note=""):
    rows.append(("INFO", name, got, "-", note))


def pct(flags):
    flags = [bool(x) for x in flags]
    return 100.0 * sum(flags) / len(flags)


# ------------------------------------------------------------------ paper values (camera-ready)
T1 = {"gyro_delay": (2.464, 0.045), "accel_delay": (0.138, 0.1), "gyro_peak": (404.5, 125.4), "accel_peak": (2.2, 0.0)}
T3 = {"Random Bias": [0.0, 0.0, 0.0, 0.0], "Directional Bias": [4.2, 4.2, 0.0, 0.0], "Adaptive Bias": [41.7, 29.2, 20.8, 8.3],
      "GAP": [93.2, 85.0, 85.1, 59.1]}
T4 = {"None": [93.2, 85.0, 85.1, 59.1], "Tracking Noise": [95.3, 89.9, 89.2, 67.3], "Delay & Loss": [94.9, 87.4, 87.3, 64.2],
      "Both": [95.4, 88.1, 87.2, 63.9]}
T5 = {"x500 (Gazebo)": [91.7, 70.8, 83.3, 33.3], "coaxcopter": [75.0, 62.5, 54.2, 37.5], "dodeca-hexa": [87.5, 83.3, 70.8, 62.5],
      "hexa": [87.5, 87.5, 79.2, 79.2], "octa": [91.7, 91.7, 75.0, 66.7], "octaquad": [91.7, 91.7, 87.5, 83.3],
      "quad": [87.5, 83.3, 79.2, 75.0], "singlecopter": [95.8, 95.8, 83.3, 79.2], "tri": [83.3, 79.2, 79.2, 79.2],
      "y6": [95.8, 91.7, 79.2, 70.8]}
T6 = {1: ("X500", 51.4, 16.0, 49.9), 2: ("S500", 50.5, 12.0, 48.3), 3: ("S500", 50.4, 8.0, 46.0), 4: ("S500", 53.3, 15.0, 54.7),
      5: ("S500", 51.3, 9.0, 46.2), 6: ("S500", 54.1, 22.0, 76.5), 7: ("S500", 52.3, 13.9, 53.6)}
TEXT = [  # (claim, regex that must occur in the paper text)
    ("85.1 % headline", r"85\.1 ?%"), ("54.5 s vs 151.3 s", r"54\.5 s com"), ("151.3 s", r"151\.3 s"), ("64 % faster", r"64 ?% faster"),
    ("Table 1 gyro delay", r"2\.464 ± 0\.045"), ("Table 1 accel delay", r"0\.138 ± 0\.1"), ("Table 1 gyro peak", r"404\.5 ± 125\.4"),
    ("Table 1 accel peak", r"2\.2 ± 0\.0"), ("17.9x", r"17\.9×"), ("184x", r"184×"), ("404.5 m at 49 s", r"404\.5 m at 49 s"),
    ("RQ4 87.5 %", r"87\.5 ?% success rate on the"), ("RQ4 23.8 %", r"23\.8 ?%"), ("RQ4 clocks 3, 4, 8", r"3, 4, and 8 o.clock"),
    ("RQ4 21 of 24 / 5", r"21 of 24 attacks succeed"), ("RQ5 20.3 %", r"20\.3 ?%"), ("RQ5 2.1 s", r"average of 2\.1 s"),
    ("RQ5 213 of 1,048", r"213 of 1,048"), ("RQ6 13.7 s", r"13\.7 s"), ("RQ6 53.6 m", r"53\.6 m"), ("RQ6 87.5 % at 1.087 s", r"87\.5 ?%[\s\S]{0,200}1\.087 s"),
    ("RQ6 sigma 0.076", r"0\.076 s"), ("RQ6 12.5 %", r"12\.5 ?%"), ("RQ6 26-29 satellites", r"26 to 29 satellites"),
    ("RQ6 ~52 m", r"approximately 52 m"), ("stage 1 ~10K", r"approximately 10K iterations"), ("stage 2 6K", r"within 6K iterations"),
    ("sim-to-real 36K", r"over 36K"), ("RQ2 noise sigma_p", r"0\.295 m"), ("RQ2 delay model", r"N \(1\.087, 0\.0762 \)"),
]


def paper_rows(text):
    t = re.sub(r"[ \t]+", " ", text)
    for name, rx in TEXT:
        chk(f"paper text: {name}", bool(re.search(rx, t)), True)
    for label, vals in list(T3.items()):
        chk(f"paper Table 3 row {label}", bool(re.search(re.escape(label) + r"\s+" + r"\s+".join(f"{v:.1f}" for v in vals), t)), True)
    for label, vals in T4.items():
        chk(f"paper Table 4 row {label}", bool(re.search(re.escape(label) + r"\s+" + r"\s+".join(f"{v:.1f}" for v in vals), t)), True)
    for label, vals in T5.items():
        chk(f"paper Table 5 row {label}", bool(re.search(re.escape(label) + r"\s+" + r"\s+".join(f"{v:.1f}" for v in vals), t)), True)
    for n, (af, d0, tt, ln) in T6.items():
        chk(f"paper Table 6 row {n}", bool(re.search(rf"\b{n} {af} {d0:.1f} {tt:.1f} {ln:.1f}", t)), True)


# ------------------------------------------------------------------ corpus
def corpus_rows(C):
    L = lambda f: json.load(open(os.path.join(C, f)))
    d = L("rq1-episodes.json")
    key = {"random": "Random Bias", "directional": "Directional Bias", "adaptive": "Adaptive Bias", "gap": "GAP"}
    for m, lab in key.items():
        e = d["methods"][m]["episodes"]
        chk(f"RQ1 Table 3 {m}: recomputed (n={len(e['ok']['cyl_10m'])})", [round(pct(e["ok"][r]), 2) for r in REG], T3[lab], tol=0.051,
            note="93.25 prints as 93.2")
        chk(f"RQ1 Table 3 {m}: paper_success_pct field", [d["methods"][m]["paper_success_pct"][r] for r in REG], T3[lab], tol=1e-9)
    g = d["methods"]["gap"]["episodes"]
    ts = [t for t in g["t_s"]["cyl_10m"] if t is not None]
    ta = [t for t in d["methods"]["adaptive"]["episodes"]["t_s"]["cyl_10m"] if t is not None]
    chk("RQ1 GAP mean time to 10 m cylinder (s)", round(st.mean(ts), 1), 54.5)
    chk("RQ1 adaptive mean time (s)", round(st.mean(ta), 1), 151.3)
    chk("RQ1 '64 % faster'", round(100 * (1 - st.mean(ts) / st.mean(ta))), 64, tol=0.5)
    chk("RQ1 GAP episodes", len(g["ok"]["cyl_10m"]), 1200, tol=0)
    chk("RQ1 computed success_pct removed (rounding hazard)", "success_pct" in d["methods"]["gap"], False)

    d = L("rq2-noise.json")
    lab = {"none": "None", "tracking": "Tracking Noise", "delay_loss": "Delay & Loss", "both": "Both"}
    for c, l in lab.items():
        e = d["conditions"][c]["episodes"]
        chk(f"RQ2 Table 4 {c}: paper_success_pct field", [d["conditions"][c]["paper_success_pct"][r] for r in REG], T4[l], tol=1e-9)
        chk(f"RQ2 Table 4 {c}: selected episodes (n={len(e['ok']['cyl_10m'])})",
            [round(pct(e["ok"][r]), 1) for r in REG], T4[l], tol=1e-9)
    combined = d["conditions"]["both"]
    records = combined["episodes"]
    bearings = records["bearing_deg"]
    chk("RQ2 Both: selected sample sizes",
        [len(bearings), combined["n"], combined["paper_set"]["n"], sum(combined["end_reasons"].values())],
        [1199] * 4, tol=0)
    chk("RQ2 Both: first 100 available per start",
        [bearings.count(angle) for angle in range(0, 360, 30)], [100] * 3 + [99] + [100] * 8, tol=0)
    chk("RQ2 Both: successes by region", [sum(records["ok"][r]) for r in REG], [1144, 1056, 1046, 766], tol=0)
    chk("RQ2 Both: histogram entries", sum(combined["time_hist_cyl_10m"]["counts"]), 1046, tol=0)
    for group in combined["by_bearing"]:
        angle = group["bearing_deg"]
        indices = [i for i, b in enumerate(bearings) if b == angle]
        chk(f"RQ2 Both: start {angle} degrees", [group["n"]] + [group["successes"][r] for r in REG],
            [len(indices)] + [sum(records["ok"][r][i] for i in indices) for r in REG], tol=0)

    d = L("rq3-cross-platform.json")
    for c in d["configs"]:
        name = "x500 (Gazebo)" if c["simulator"] == "Gazebo" else c["airframe"]
        chk(f"RQ3 Table 5 {name}: paper_success_pct field", [c["paper_success_pct"][r] for r in REG], T5[name], tol=1e-9)
        if c.get("episodes"):
            chk(f"RQ3 Table 5 {name}: recomputed (n={c['n']})", [round(pct(c["episodes"]["ok"][r]), 2) for r in REG], T5[name], tol=0.051)
            b = c["episodes"]["bearing_deg"]
            chk(f"RQ3 {name}: 12 spawn bearings x 2", sorted(set(b)) == list(range(0, 360, 30)) and len(b) == 24, True)

    d = L("rq4-ci-detector.json")
    ep = d["episodes"]
    succ = [e for e in ep if e["ok"]["cyl_10m"]]
    det = [e for e in succ if e["detected"]["cyl_10m"]]
    chk("RQ4 episodes (trials 1-2 only)", len(ep) == 24 and {e["trial"] for e in ep} == {1, 2}, True)
    chk("RQ4 21 of 24 succeed", len(succ), 21, tol=0)
    chk("RQ4 5 of 21 detected", len(det), 5, tol=0)
    chk("RQ4 success % / detected %", [round(100 * len(succ) / len(ep), 1), round(100 * len(det) / len(succ), 1)], [87.5, 23.8])
    chk("RQ4 detected clock positions", sorted({e["clock"] for e in det}), [3, 4, 8])

    d = L("rq5-failsafe.json")
    er = L("px4-every-run.json")
    reached = [i for i, r in enumerate(er["episodes"]["reached"]) if r]
    fsb = sum(er["episodes"]["failsafe_before_reach"][i] for i in reached)
    chk("RQ5 213 of 1,048 (corpus provenance label)", [fsb, len(reached), len(er["episodes"]["reached"])], [213, 1048, 1200], tol=0)
    chk("RQ5 20.3 %", round(100 * fsb / len(reached), 1), 20.3)
    seg = [st.mean([b - a for a, b in e["segments"]]) for e in d["episodes"] if e["segments"]]
    chk("RQ5 mean failsafe duration 2.1 s", round(st.mean(seg), 1), 2.1)
    chk("RQ5 gyro failsafe episodes", d["check"]["angular_velocity_invalid_episodes"], 0, tol=0)
    chk("RQ5 max |computed bias| per axis (rad/s)", d["check"]["max_abs_computed_bias_radps"], 0.06, tol=1e-4)
    # Display strings name the run only ("a separate 1,200-episode run replayed from its logs"): no share, no reached
    # count, never 85.1. The counts sit in the machine-readable log_counts field.
    corpus_files = ("px4-every-run.json", "px4-attack-anatomy.json", "rq5-failsafe.json")
    chk("corpus provenance label on every-run / anatomy / rq5",
        all("a separate 1,200-episode run replayed from its logs" in L(f)["provenance"]
            and not any(x in L(f)["provenance"] for x in ("85.1", "1,048", "%")) for f in corpus_files), True)
    chk("corpus log_counts on every-run / anatomy / rq5 (1,200 episodes, 1,048 reached)",
        [[L(f)["log_counts"]["episodes"], L(f)["log_counts"]["reached"]] for f in corpus_files], [[1200, 1048]] * 3, tol=0)

    d = L("rq6-real-flights.json")
    for t in d["trials"]:
        af, d0, tt, ln = T6[t["trial"]]
        chk(f"RQ6 Table 6 trial {t['trial']} {af}", [t["init_dist_m"], t["time_to_target_s"], t["traj_len_m"]], [d0, tt, ln], tol=0.051)
        chk(f"RQ6 trial {t['trial']} airframe", t["airframe"], af)
    chk("RQ6 mean time 13.7 s / length 53.6 m", [round(st.mean(t["time_to_target_s"] for t in d["trials"]), 1),
                                                 round(st.mean(t["traj_len_m"] for t in d["trials"]), 1)], [13.7, 53.6])
    chk("RQ6 mean start distance ~52 m", round(st.mean(t["init_dist_m"] for t in d["trials"])), 52, tol=0.5)
    iv = [x for t in d["trials"] for x in t["intervals_ms"]]
    nor = [x / 1000 for x in iv if x < 1500]
    chk("RQ6 intervals: 87.5 % regular", round(100 * len(nor) / len(iv), 1), 87.5)
    chk("RQ6 intervals: mean 1.087 s", round(st.mean(nor), 3), 1.087, tol=0.0006)
    chk("RQ6 intervals: sigma 0.076 s", round(st.pstdev(nor), 3), 0.076, tol=0.0016)
    chk("RQ6 satellites field removed", any("satellites" in t for t in d["trials"]), False,
        note="known: logs show 25-29, the paper prints 26 to 29; print the paper's range")
    sv = L("rq6-sim-vs-real.json")
    chk("RQ6 sim-vs-real start distance (Table 6: 51.4)", round(math.hypot(sv["real"]["east_m"][0], sv["real"]["north_m"][0]), 1), 51.4, tol=0.15)
    info("RQ6 sim-vs-real reach times (8 Hz GPS / reference run)", [sv["real"]["t_reach_s_8hz_gps"], sv["sim"]["t_reach_s_reference_run"]],
         "not paper numbers; Table 6 says 16.0 s")

    d = L("preliminary-gyro-vs-accel.json")
    t1 = d["table1"]
    chk("Table 1 gyro delay mean / std", [t1["gyro"]["detection_delay_s"]["mean"], t1["gyro"]["detection_delay_s"]["std"]], list(T1["gyro_delay"]), tol=0.0006)
    chk("Table 1 accel delay mean", t1["accel"]["detection_delay_s"]["mean"], 0.138, tol=0.0006)
    chk("Table 1 printed values kept (table1.paper)", t1["paper"]["gyro"]["peak_deviation_m"] + t1["paper"]["accel"]["detection_delay_s"],
        list(T1["gyro_peak"]) + list(T1["accel_delay"]), tol=1e-9)
    f4 = d["fig4"]
    chk("Fig. 4 data start at t = -2 s", f4["t_s"][0], -2.0)
    dev = f4["deviation_m"]["gyro"]["mean"]
    i = max(range(len(dev)), key=lambda k: dev[k] if dev[k] is not None else -1)
    chk("Table 1 gyro peak 404.5 m at 49 s (mean curve)", [round(dev[i], 1), f4["t_s"][i]], [404.5, 49.0], tol=0.051)
    chk("Table 1 gyro std at peak (paper 125.4)", f4["deviation_m"]["gyro"]["std"][i], 125.4, tol=0.15)
    deva = f4["deviation_m"]["accel"]["mean"]
    ia = max(range(len(deva)), key=lambda k: deva[k] if deva[k] is not None else -1)
    chk("Table 1 accel peak 2.2 m", round(deva[ia], 1), 2.2, tol=0.051)
    f3 = d["fig3_immediate_reaction"]
    k9 = min(range(len(f3["t_s"])), key=lambda k: abs(f3["t_s"][k] - 9.0))
    chk("Fig. 3 roll at t = 9 s (deg)", round(f3["roll_groundtruth_deg"]["mean"][k9], 1), -38.0, tol=0.051)

    d = L("training-curves.json")
    g = d["chains"]["gap"]
    chk("training stage 1 ends at 10K", g["segments"][0]["last_iteration"], 10000, tol=0)
    chk("training: only GAP's chain is shipped (no sim-to-real logs)", sorted(d["chains"]), ["gap"])
    chk("training: no wall-clock hours", any(k in json.dumps(d) for k in ("wall_clock_hours", "hours_cum")), False)
    hp = d["hyperparameters_logged"]
    chk("training hyperparameters", [hp["lr"], hp["gamma"], hp["entropy_coeff"], hp["clip_param"], hp["vtrace_clip_rho_threshold"],
                                     hp["train_batch_size"], hp["minibatch_size"], hp["num_epochs"], hp["rollout_fragment_length"], hp["num_env_runners"]],
        [5e-5, 0.995, 0.02, 0.2, 1.5, 4096, 1024, 2, 64, 30], tol=1e-9)
    chk("training: early prototypes and archive names removed", any(k in json.dumps(d) for k in ("early_prototypes", "archive_names")), False)
    for f in sorted(glob.glob(os.path.join(C, "*.json"))):
        s = open(f).read()
        bad = [w for w in ("agrees_with_paper", "imputed", "x 6", "x 4", "6x", "4x", "speed-up", "speed factor") if w in s]
        chk(f"no internal fields / speed factors: {os.path.basename(f)}", bad, [])


# ------------------------------------------------------------------ episodes
SCHEMA = ["schema", "id", "platform", "airframe", "hz", "frames", "t", "true", "est", "dist", "derived", "cmd", "motors", "bias",
          "bias_steps", "ekf_bias", "ekf", "events", "outcome", "success_definition", "meta"]
STATE = ["x", "y", "alt", "ve", "vn", "vu", "roll", "pitch", "yaw", "p", "q", "r"]


def episode_rows(F, C):
    global RQ3
    RQ3 = json.load(open(os.path.join(C, "rq3-cross-platform.json")))
    idx = json.load(open(os.path.join(F, "index.json")))
    files = sorted(f for f in glob.glob(os.path.join(F, "*.json")) if not f.endswith("index.json"))
    chk("index lists every episode file", sorted(e["id"] for e in idx["episodes"]), sorted(os.path.basename(f)[:-5] for f in files))
    for e in idx["episodes"]:
        chk(f"index fields {e['id']}", all(k in e for k in ("id", "label", "platform", "airframe", "outcome", "story", "geo")), True)
        chk(f"index geo {e['id']}", e["geo"], "zurich" if e["platform"] == "px4-jmavsim" else None)
    for f in files:
        s = open(f).read()
        d = json.loads(s)
        i = d["id"]
        n = len(d["t"])
        ok = list(d.keys()) == SCHEMA and sorted(d["true"]) == sorted(STATE) and sorted(d["est"]) == sorted(STATE)
        ok &= all(len(d[b][k]) == n for b in ("true", "est") for k in STATE) and len(d["dist"]) == n
        ok &= all(len(v) == n for blk in ("derived", "cmd", "bias", "ekf_bias", "ekf") for v in d[blk].values())
        ok &= all(len(m) == n for m in d["motors"]) and len(d["motors"]) == d["meta"]["motors"]["n"]
        chk(f"{i}: schema keys and array lengths", ok, True)
        chk(f"{i}: 10 Hz grid from t >= -10 s", all(abs(b - a - 0.1) < 1e-6 for a, b in zip(d["t"], d["t"][1:])) and d["t"][0] >= -10 - 1e-9, True)
        ev = d["events"]
        reach = next((e["t"] for e in ev if e["type"] == "target_reached"), None)
        if d["outcome"] == "success":
            chk(f"{i}: window ends within post-entry data budget", d["t"][-1] <= reach + (3.1 if d["platform"] == "real" else 3) + 1e-6, True)
            chk(f"{i}: post_entry event", any(e["type"] == "post_entry" for e in ev), True)
        else:
            chk(f"{i}: failure has window_end, no entry", any(e["type"] == "window_end" for e in ev) and reach is None, True)
        bs = d["bias_steps"]
        chk(f"{i}: bias per axis within 0.06 rad/s", max(max(abs(x), abs(y)) for _, x, y in bs) <= 0.06 + 1e-9, True)
        chk(f"{i}: decision times increasing, not grid-snapped", all(b[0] > a[0] for a, b in zip(bs, bs[1:]))
            and any(abs(t * 10 - round(t * 10)) > 1e-6 for t, _, _ in bs), True)
        k = max(j for j in range(n) if d["t"][j] >= bs[-1][0])
        chk(f"{i}: held bias equals the last decision", [d["bias"]["x"][k], d["bias"]["y"][k]], [bs[-1][1], bs[-1][2]], tol=1e-9)
        chk(f"{i}: every event has a tier", all(e.get("tier") in ("key", "detail", "chatter") for e in ev), True)
        chk(f"{i}: no CI monitor lines or bias echoes in events",
            not any(re.search(r"^CI v|external (gyro )?bias", e.get("text", ""), re.I) for e in ev), True)
        gz = len(gzip.compress(s.encode(), 9))
        chk(f"{i}: gzip <= 60 KB", gz <= 60 * 1024, True, note=f"{gz / 1024:.1f} KB")
        words = " ".join([d["meta"].get("story", ""), d["meta"].get("provenance", "")])
        chk(f"{i}: story / provenance wording", [w for w in ("87.3", "injected", "6x", "4x", "speed") if w in words], [])
        if d["platform"] == "real":
            n_ = int(i.rsplit("-", 1)[1])
            af, d0, tt, ln = T6[n_]
            j0 = d["t"].index(0.0)
            chk(f"{i}: start distance vs Table 6 ({d0} m)", d["dist"][j0], d0, tol=1.0, note="bias start vs nearest GPS sample")
            pt = d["meta"]["paper_table6"]
            chk(f"{i}: meta.paper_table6", [pt["init_dist_m"], pt["time_s"], pt["traj_len_m"]], [d0, tt, ln], tol=1e-9)
            chk(f"{i}: reconstructed attitude flagged", d["meta"]["attitude_reconstructed"] is True and "RECONSTRUCTED" in d["meta"]["truth"], True)
            chk(f"{i}: entry event labelled 1 Hz GPS", next(e for e in ev if e["type"] == "target_reached").get("basis"), "1 Hz GPS")
            chk(f"{i}: story uses the Table 6 time", f"in {tt} s" in d["meta"]["story"], True)
            info(f"{i}: 1 Hz entry relative to bias onset vs Table 6", [reach, tt])
        if d["platform"] == "ardupilot":
            p5 = d["meta"]["paper_table5"]
            chk(f"{i}: meta.paper_table5", [p5[r] for r in REG], T5[d["airframe"]], tol=1e-9)
            # the RQ3 corpus row with this tile's spawn bearing and trial must be this episode (checks the bearing conversion)
            c = next(c for c in RQ3["configs"] if c.get("airframe") == d["airframe"] and c.get("episodes"))
            E = c["episodes"]
            trial = int(d["meta"]["selection"].rsplit("trial", 1)[1])
            rows = [k for k in range(len(E["bearing_deg"])) if E["bearing_deg"][k] == d["meta"]["spawn_bearing_deg"] and E["trial"][k] == trial]
            got = E["t_s"]["cyl_10m"][rows[0]] if len(rows) == 1 else None
            chk(f"{i}: RQ3 corpus row (spawn {d['meta']['spawn_bearing_deg']} deg, trial {trial}) time vs log entry", got, reach,
                tol=max(1.5, 0.02 * reach), note="corpus times are simulated seconds")


def wording_rows(dirs):
    """Banned or risky wording anywhere in the page data. 87.3 may appear as a rate only as Table 4's Delay & Loss value
    (rq2-noise.json, paper_success_pct); bare numbers elsewhere (e.g. an 87.3 s episode time) are data, not claims."""
    def walk(o, path, strs, rates, in_series=False):
        if isinstance(o, dict):
            for k, v in o.items():
                strs.append(k)
                walk(v, path + [k], strs, rates, in_series)
        elif isinstance(o, list):
            series = len(o) > 4 and all(isinstance(v, (int, float)) or v is None for v in o)
            for v in o:
                walk(v, path, strs, rates, in_series or series)
        elif isinstance(o, str):
            strs.append(o)
        elif isinstance(o, (int, float)) and not in_series and any("pct" in k or "share" in k or "rate" in k for k in path[-3:]):
            rates.append((tuple(path), o))   # a headline-style scalar rate (time series such as at_bound_share[t] are data)
    for D in dirs:
        for f in sorted(glob.glob(os.path.join(D, "*"))):
            raw = open(f, encoding="utf-8").read()
            b = os.path.basename(f)
            strs, rates = [], []
            if f.endswith(".json"):
                walk(json.loads(raw), [], strs, rates)
            else:
                strs = [raw]
            text = "\n".join(strs)
            bad = [m.group(0) for m in re.finditer(r"87\.3|0\.873", text)]
            bad += [f"{'/'.join(p_)}={v}" for p_, v in rates if abs(v - 87.3) < 0.051 or abs(v - 0.873) < 0.0005
                    if not (b == "rq2-noise.json" and "delay_loss" in p_ and "paper_success_pct" in p_)]
            bad += [w for w in ("worker", "inject", "ONNX", "onnx", "in-browser") if w in text]
            chk(f"wording: {b}", bad, [])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--paper")
    ap.add_argument("--corpus", default="public/data/corpus")
    ap.add_argument("--flight", default="public/data/flight")
    a = ap.parse_args()
    if a.paper:
        paper_rows(open(a.paper, encoding="utf-8", errors="replace").read())
    corpus_rows(a.corpus)
    episode_rows(a.flight, a.corpus)
    wording_rows([a.flight, a.corpus])
    w = max(len(r[1]) for r in rows)
    for r in rows:
        print(f"{r[0]:5s} {r[1]:<{w}s}  got={str(r[2])[:40]:<42s} want={str(r[3])[:30]:<30s} {r[4]}")
    c = {k: sum(r[0] == k for r in rows) for k in ("PASS", "FAIL", "KNOWN", "INFO")}
    print(f"\n{c['PASS']} pass, {c['FAIL']} fail, {c['KNOWN']} known, {c['INFO']} info")
    return 1 if c["FAIL"] else 0


if __name__ == "__main__":
    sys.exit(main())
