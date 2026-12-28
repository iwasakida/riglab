"""Analyze a trained PPO policy, diagnose accuracy/robustness, extract human-readable
strategy rules, and export a 3D browser replay JSON for RIGLAB."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
from stable_baselines3 import PPO

from ring_env import RingClawEnv


def decode_discrete_action(a: int) -> list:
    mapping = {
        0: [0, 0, False],
        1: [1, 0, False],
        2: [-1, 0, False],
        3: [0, -1, False],
        4: [0, 1, False],
        5: [0, 0, True],
    }
    return mapping.get(int(a), [0, 0, False])


def run_episode(
    model: PPO,
    preset: str,
    config_override: dict | None = None,
    randomize: bool = False,
    seed: int = 1,
    action_repeat: int = 12,
) -> dict:
    env = RingClawEnv(
        preset=preset,
        config=config_override,
        action_mode="discrete",
        action_repeat=action_repeat,
        randomize=randomize,
        fast_forward_drop=True,
        seed=seed,
    )
    tick_inputs: list[list] = []
    drop_telemetry: dict | None = None
    try:
        obs, reset_info = env.reset(seed=seed)
        sampled_cfg = reset_info.get("config", {})
        done = False
        ep_reward = 0.0
        last_info = reset_info
        prev_info = reset_info
        while not done:
            action, _ = model.predict(obs, deterministic=True)
            act_int = int(action)
            x, z, drop = decode_discrete_action(act_int)
            if drop and drop_telemetry is None:
                drop_telemetry = {
                    "carrierXmm": round(prev_info.get("pos", {}).get("x", 0.0) * 100.0, 1),
                    "carrierZmm": round(prev_info.get("pos", {}).get("z", 0.0) * 100.0, 1),
                    "ringXmm": round(prev_info.get("ringPos", {}).get("x", 0.0) * 100.0, 1),
                    "ringZmm": round(prev_info.get("ringPos", {}).get("z", 0.0) * 100.0, 1),
                    "swingAngleDeg": round(float(prev_info.get("swingAngle", 0.0)), 1),
                    "timeSec": round(float(prev_info.get("time", 0.0)), 2),
                }
            for i in range(action_repeat):
                tick_inputs.append([x, z, bool(drop and i == 0)])
            obs, rew, term, trunc, last_info = env.step(act_int)
            ep_reward += rew
            prev_info = last_info
            done = term or trunc

        return {
            "won": bool(last_info.get("is_success")),
            "phase": last_info.get("phase"),
            "reward": round(float(ep_reward), 3),
            "peakMm": round(float(last_info.get("peak", 0.0)) * 100.0, 1),
            "minHookDistMm": round(float(last_info.get("minHookDist", 0.0)) * 100.0, 1),
            "drop": drop_telemetry,
            "config": sampled_cfg,
            "inputs": tick_inputs,
        }
    finally:
        env.close()


def diagnose(nominal_wr: float, yaw_wr: float, dr_wr: float) -> list[str]:
    notes = []
    if nominal_wr >= 80:
        notes.append(f"基準条件の精度: 十分（勝率 {nominal_wr:.0f}%）")
    elif nominal_wr >= 40:
        notes.append(f"基準条件の精度: 改善余地あり（勝率 {nominal_wr:.0f}%）→ --timesteps を 120000 以上へ増やすと安定します")
    else:
        notes.append(f"基準条件の精度: 不足（勝率 {nominal_wr:.0f}%）→ 学習ステップ数不足か探索不足です")

    if yaw_wr >= 70:
        notes.append(f"リング全向き対応: 優秀（勝率 {yaw_wr:.0f}%）")
    else:
        notes.append(f"リング全向き対応: 不足（勝率 {yaw_wr:.0f}%）→ --curriculum 付きで再学習すると実機の『毎回向きが変わる台』に対応できます")

    if dr_wr >= 60:
        notes.append(f"実機誤差（DR）耐性: 高い（勝率 {dr_wr:.0f}%）")
    else:
        notes.append(f"実機誤差（DR）耐性: 低め（勝率 {dr_wr:.0f}%）→ --curriculum または --randomize で学習すると実機転移に強くなります")
    return notes


def main() -> None:
    parser = argparse.ArgumentParser(description="Analyze PPO model and export 3D replay")
    parser.add_argument("--model", required=True, help="Path to trained PPO .zip model")
    parser.add_argument("--preset", default="single", help="Preset ID")
    parser.add_argument("--multi-preset", action="store_true", help="Evaluate across 12 diverse presets")
    parser.add_argument("--dr-episodes", type=int, default=16, help="Domain randomization eval episodes")
    parser.add_argument("--out", default=None, help="Output replay JSON path")
    args = parser.parse_args()

    model = PPO.load(args.model)

    if args.multi_preset:
        diverse = [
            "single", "reverse", "narrow", "thick", "long", "triple",
            "d-ring-slope", "triangle-ring", "oval-narrow", "produce-offset",
            "laggy-cabinet", "tilted-triple",
        ]
        print(f"\n=== 汎用PPOモデル マルチプリセット診断: {args.model} ===")
        print(f"{'プリセット':<18} | {'基準(0°)':>8} | {'4向き(0/45/90/135°)':>20}")
        print("-" * 54)
        total_nom, total_yaw = 0, 0
        best_replay = None
        for idx, pid in enumerate(diverse):
            nom = run_episode(model, pid, config_override={"ringYaw": 0}, seed=100 + idx)
            yaw_results = [run_episode(model, pid, config_override={"ringYaw": y}, seed=200 + idx * 10 + j) for j, y in enumerate([0, 45, 90, 135])]
            nom_win = 1 if nom["won"] else 0
            yaw_wins = sum(1 for e in yaw_results if e["won"])
            total_nom += nom_win
            total_yaw += yaw_wins
            marks = " ".join("○" if e["won"] else "×" for e in yaw_results)
            print(f"{pid:<18} | {('○' if nom_win else '×'):>8} | {yaw_wins}/4 ({marks})")
            for ep in [nom, *yaw_results]:
                if best_replay is None or (1 if ep["won"] else 0, ep["reward"]) > (1 if best_replay[1]["won"] else 0, best_replay[1]["reward"]):
                    best_replay = (pid, ep)
        print("-" * 54)
        print(f"合計勝率: 基準 {100.0 * total_nom / len(diverse):.1f}% ({total_nom}/{len(diverse)}) / 全向き {100.0 * total_yaw / (4 * len(diverse)):.1f}% ({total_yaw}/{4 * len(diverse)})")
        if best_replay:
            pid, ep = best_replay
            out_path = Path(args.out) if args.out else Path("rl/replays") / "multi_diverse_ppo.json"
            out_path.parent.mkdir(parents=True, exist_ok=True)
            out_path.write_text(json.dumps({
                "presetId": pid, "model": str(args.model), "won": ep["won"],
                "peakMm": ep["peakMm"], "config": ep["config"], "inputs": ep["inputs"]
            }, indent=2, ensure_ascii=False))
            print(f"ベスト3Dリプレイ保存先: {out_path} (preset: {pid})")
        return

    # 1. Nominal evaluation (fixed default ringYaw)
    nominal_eps = [run_episode(model, args.preset, seed=100 + i) for i in range(5)]
    nominal_wr = 100.0 * sum(e["won"] for e in nominal_eps) / len(nominal_eps)

    # 2. Ring yaw sweep (0..165 deg every 15 deg)
    yaws = list(range(0, 180, 15))
    yaw_eps = []
    for idx, y in enumerate(yaws):
        ep = run_episode(model, args.preset, config_override={"ringYaw": y}, seed=200 + idx)
        ep["ringYaw"] = y
        yaw_eps.append(ep)
    yaw_wr = 100.0 * sum(e["won"] for e in yaw_eps) / len(yaw_eps)

    # 3. Domain randomization evaluation
    dr_eps = [run_episode(model, args.preset, randomize=True, seed=300 + i) for i in range(args.dr_episodes)]
    dr_wr = 100.0 * sum(e["won"] for e in dr_eps) / len(dr_eps)

    # Extract strategy stats from winning drops
    win_drops = [e["drop"] for e in (nominal_eps + yaw_eps + dr_eps) if e["won"] and e["drop"]]
    strategy = {}
    if win_drops:
        strategy = {
            "samples": len(win_drops),
            "avgDropTimeSec": round(float(np.mean([d["timeSec"] for d in win_drops])), 2),
            "avgCarrierXmm": round(float(np.mean([d["carrierXmm"] for d in win_drops])), 1),
            "avgCarrierZmm": round(float(np.mean([d["carrierZmm"] for d in win_drops])), 1),
            "avgSwingAngleDeg": round(float(np.mean([d["swingAngleDeg"] for d in win_drops])), 1),
        }

    # Pick best episode for 3D browser replay
    all_eps = nominal_eps + yaw_eps + dr_eps
    best_ep = max(all_eps, key=lambda e: (1 if e["won"] else 0, e["reward"]))

    out_path = Path(args.out) if args.out else Path("rl/replays") / f"{args.preset}_ppo.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    replay_payload = {
        "presetId": args.preset,
        "model": str(args.model),
        "won": best_ep["won"],
        "peakMm": best_ep["peakMm"],
        "config": best_ep["config"],
        "inputs": best_ep["inputs"],
        "evaluation": {
            "nominalWinRate": round(nominal_wr, 1),
            "allYawWinRate": round(yaw_wr, 1),
            "drWinRate": round(dr_wr, 1),
            "yawBreakdown": [{"yaw": e["ringYaw"], "won": e["won"], "peakMm": e["peakMm"]} for e in yaw_eps],
            "strategy": strategy,
        },
    }
    out_path.write_text(json.dumps(replay_payload, indent=2, ensure_ascii=False))

    print(f"\n=== PPO モデル精度診断レポート: {args.model} (preset: {args.preset}) ===")
    print(f"  1) 基準条件（固定向き）     : 勝率 {nominal_wr:5.1f}% ({sum(e['won'] for e in nominal_eps)}/{len(nominal_eps)})")
    print(f"  2) リング全向き (0〜165°)  : 勝率 {yaw_wr:5.1f}% ({sum(e['won'] for e in yaw_eps)}/{len(yaw_eps)})")
    print(f"  3) 実機誤差あり (DR)        : 勝率 {dr_wr:5.1f}% ({sum(e['won'] for e in dr_eps)}/{len(dr_eps)})")
    print("\n--- 角度別の勝敗 ---")
    print("  " + " ".join(f"{e['ringYaw']:3d}°:{'○' if e['won'] else '×'}" for e in yaw_eps))
    if strategy:
        print("\n--- 獲得エピソードから抽出したAIの攻略傾向 ---")
        print(f"  平均下降タイミング : {strategy['avgDropTimeSec']} 秒")
        print(f"  下降時の台車位置   : X = {strategy['avgCarrierXmm']} mm, Z = {strategy['avgCarrierZmm']} mm")
        print(f"  下降時の揺れ角     : 平均 {strategy['avgSwingAngleDeg']}°")
    print("\n--- 精度診断 ---")
    for line in diagnose(nominal_wr, yaw_wr, dr_wr):
        print(f"  • {line}")
    print(f"\n3DリプレイJSON保存先: {out_path}")


if __name__ == "__main__":
    main()
