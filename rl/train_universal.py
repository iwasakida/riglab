"""Train a Universal SAC (Soft Actor-Critic) agent across diverse ring-hook presets
and varying ring orientations, then output a human-readable strategy guide and 3D replays."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Callable

import numpy as np
from stable_baselines3 import SAC
from stable_baselines3.common.callbacks import BaseCallback
from stable_baselines3.common.monitor import Monitor
from stable_baselines3.common.vec_env import DummyVecEnv, SubprocVecEnv

from contextual_env import ContextualRingEnv

DIVERSE_PRESETS = [
    "single",
    "reverse",
    "narrow",
    "thick",
    "long",
    "triple",
    "d-ring-slope",
    "triangle-ring",
    "oval-narrow",
    "produce-offset",
    "laggy-cabinet",
    "tilted-triple",
]


def make_env(
    presets: str,
    rank: int,
    seed: int,
    randomize_yaw: bool,
    randomize_physics: bool,
) -> Callable[[], Monitor]:
    def _init() -> Monitor:
        env = ContextualRingEnv(
            presets=presets,
            randomize_yaw=randomize_yaw,
            randomize_physics=randomize_physics,
            seed=seed + rank * 1000,
        )
        return Monitor(env, info_keywords=("is_success", "peak"))

    return _init


def linear_schedule(initial_lr: float, final_lr: float) -> Callable[[float], float]:
    def _sched(progress_remaining: float) -> float:
        return final_lr + (initial_lr - final_lr) * progress_remaining

    return _sched


class BestUniversalCallback(BaseCallback):
    """Periodically evaluate across all presets and save the highest win-rate checkpoint."""

    def __init__(self, preset_ids: list[str], eval_every: int, best_path: Path, verbose: int = 1):
        super().__init__(verbose)
        self.preset_ids = preset_ids
        self.eval_every = eval_every
        self.best_path = best_path
        self.best_wr = -1.0
        self.next_eval = eval_every

    def _on_training_start(self) -> None:
        self.next_eval = self.num_timesteps + self.eval_every

    def _on_step(self) -> bool:
        if self.num_timesteps < self.next_eval:
            return True
        self.next_eval += self.eval_every
        env = ContextualRingEnv(presets=self.preset_ids, randomize_yaw=False, randomize_physics=False, seed=888)
        wins, total = 0, 0
        try:
            for pid in self.preset_ids:
                for y in (0, 45, 90, 135):
                    obs, _ = env.reset(options={"preset": pid, "config": {"ringYaw": y, "ringSpin": 0}})
                    act, _ = self.model.predict(obs, deterministic=True)
                    _, _, _, _, info = env.step(act, record_inputs=False)
                    if info.get("won"):
                        wins += 1
                    total += 1
        finally:
            env.close()
        wr = 100.0 * wins / max(1, total)
        print(f"\n[Checkpoint Eval @ {self.num_timesteps} eps] 12台×4向き 勝率: {wr:.1f}% ({wins}/{total}) | Best: {max(wr, self.best_wr):.1f}%", flush=True)
        latest_path = self.best_path.with_name(self.best_path.name.replace("_best.zip", "_latest.zip"))
        self.model.save(latest_path)
        if wr >= self.best_wr:
            self.best_wr = wr
            self.model.save(self.best_path)
            print(f"  -> New best model saved to {self.best_path}", flush=True)
        return True


def evaluate_universal(
    model: SAC,
    preset_ids: list[str],
    yaws: list[int],
    replay_dir: Path,
) -> dict:
    env = ContextualRingEnv(presets=preset_ids, randomize_yaw=False, randomize_physics=False, seed=777)
    replay_dir.mkdir(parents=True, exist_ok=True)
    summary = []
    total_wins = 0
    total_eps = 0
    try:
        print(f"\n=== 汎用SACモデル 攻略評価レポート ({len(preset_ids)}台 × {len(yaws)}向き = {len(preset_ids)*len(yaws)}試行) ===")
        print(f"{'プリセット':<16} | {'勝率':>6} | {'向き別(0/30/60/90/120/150°)':<28} | {'AI推奨オフセット & 待機'}")
        print("-" * 92)
        for pid in preset_ids:
            wins = 0
            marks = []
            win_offsets = []
            best_ep = None
            for idx, y in enumerate(yaws):
                obs, _ = env.reset(options={"preset": pid, "config": {"ringYaw": y, "ringSpin": 0}})
                action, _ = model.predict(obs, deterministic=True)
                _, rew, _, _, info = env.step(action, record_inputs=(idx == 0))
                if info.get("won"):
                    wins += 1
                    win_offsets.append((info["offsetMm"]["x"], info["offsetMm"]["z"], info["timing"]["waitSec"]))
                    marks.append("○")
                else:
                    marks.append("×")
                if best_ep is None or (1 if info.get("won") else 0, rew) > (1 if best_ep[0].get("won") else 0, best_ep[1]):
                    best_ep = (info, rew, y, action)
            total_wins += wins
            total_eps += len(yaws)
            wr = 100.0 * wins / len(yaws)

            # Re-run best episode with input recording to save a 3D browser replay
            best_info, _, best_yaw, best_act = best_ep
            if "inputs" not in best_info:
                env.reset(options={"preset": pid, "config": {"ringYaw": best_yaw, "ringSpin": 0}})
                _, _, _, _, best_info = env.step(best_act, record_inputs=True)
            replay_path = replay_dir / f"sac_{pid}.json"
            replay_path.write_text(
                json.dumps(
                    {
                        "presetId": pid,
                        "won": best_info["won"],
                        "peakMm": round(best_info["peak"] * 100.0, 1),
                        "timing": best_info["timing"],
                        "offsetMm": best_info["offsetMm"],
                        "config": best_info["config"],
                        "inputs": best_info["inputs"],
                    },
                    indent=2,
                    ensure_ascii=False,
                )
            )

            if win_offsets:
                ax = round(float(np.mean([o[0] for o in win_offsets])))
                az = round(float(np.mean([o[1] for o in win_offsets])))
                aw = round(float(np.mean([o[2] for o in win_offsets])), 2)
                tip = f"X:{ax:+d}mm, Z:{az:+d}mm, wait:{aw:.2f}s"
            else:
                tip = f"(未獲得: peak {best_info['peak']*100:.0f}mm)"

            print(f"{pid:<16} | {wr:5.1f}% | {' '.join(marks):<28} | {tip}")
            summary.append(
                {
                    "presetId": pid,
                    "winRate": round(wr, 1),
                    "wins": wins,
                    "total": len(yaws),
                    "tip": tip,
                    "replay": str(replay_path),
                }
            )
        overall = 100.0 * total_wins / max(1, total_eps)
        print("-" * 92)
        print(f"総合勝率: {overall:.1f}% ({total_wins}/{total_eps})   3Dリプレイ保存先: {replay_dir}/sac_*.json")
        return {"overallWinRate": round(overall, 1), "totalWins": total_wins, "totalEpisodes": total_eps, "presets": summary}
    finally:
        env.close()


def main() -> None:
    parser = argparse.ArgumentParser(description="Train Universal Contextual SAC on RIGLAB")
    parser.add_argument("--presets", default="diverse", help="'diverse', 'all', or comma-separated preset IDs")
    parser.add_argument("--episodes", type=int, default=12000, help="Total training episodes (1 step = 1 full trial)")
    parser.add_argument("--n-envs", type=int, default=6, help="Parallel Node.js physics workers")
    parser.add_argument("--randomize-physics", action="store_true", help="Also randomize friction/damping/mass")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--out-dir", default="rl/models")
    parser.add_argument("--replay-dir", default="rl/replays")
    parser.add_argument("--resume", default=None, help="Path to existing SAC .zip model to continue training")
    parser.add_argument("--gradient-steps", type=int, default=12, help="Gradient updates per parallel step")
    parser.add_argument("--eval-every", type=int, default=6000, help="Checkpoint eval interval in episodes")
    parser.add_argument("--eval-only", default=None, help="Path to saved SAC .zip model")
    args = parser.parse_args()

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    replay_dir = Path(args.replay_dir)

    preset_ids = DIVERSE_PRESETS if args.presets in ("diverse", "all", "hard_focus", "procedural_mix") else [p.strip() for p in args.presets.split(",")]
    eval_yaws = [0, 30, 60, 90, 120, 150]

    if args.eval_only:
        model = SAC.load(args.eval_only)
        evaluate_universal(model, preset_ids, eval_yaws, replay_dir)
        return

    print(f"\n=== Universal Contextual SAC 学習開始: presets={args.presets}, episodes={args.episodes}, workers={args.n_envs} ===")
    fns = [make_env(args.presets, i, args.seed, True, args.randomize_physics) for i in range(args.n_envs)]
    vec_env = SubprocVecEnv(fns) if args.n_envs > 1 else DummyVecEnv(fns)

    model_path = out_dir / f"sac_universal_{args.presets.replace(',', '_')}.zip"
    best_path = out_dir / f"sac_universal_{args.presets.replace(',', '_')}_best.zip"
    try:
        if args.resume:
            print(f"既存モデルから継続学習: {args.resume}")
            model = SAC.load(args.resume, env=vec_env)
            model.gradient_steps = args.gradient_steps
            model.learning_rate = linear_schedule(1.2e-4, 2.5e-5)
            model._setup_lr_schedule()
            model.target_entropy = -4.5
        else:
            # 1-step contextual bandit: gamma=0.0 makes Q(s, a) learn the exact immediate expected return
            # with zero bootstrapping variance!
            model = SAC(
                "MlpPolicy",
                vec_env,
                learning_rate=linear_schedule(3e-4, 5e-5),
                buffer_size=max(80_000, args.episodes * 2),
                learning_starts=min(1000, max(200, args.episodes // 20)),
                batch_size=256,
                gamma=0.0,
                train_freq=(1, "step"),
                gradient_steps=args.gradient_steps,
                ent_coef="auto",
                target_entropy=-4.0,
                policy_kwargs=dict(net_arch=[384, 384]),
                verbose=1,
                seed=args.seed,
            )
        cb = BestUniversalCallback(preset_ids, args.eval_every, best_path) if args.eval_every > 0 else None
        model.learn(total_timesteps=args.episodes, log_interval=400, reset_num_timesteps=not bool(args.resume), callback=cb)
        model.save(model_path)
        print(f"\n最終モデルを保存: {model_path}")
    finally:
        vec_env.close()

    # Evaluate final model and best checkpoint; export replays from whichever scores higher
    final_report = evaluate_universal(model, preset_ids, eval_yaws, replay_dir)
    best_report = None
    if best_path.exists():
        print(f"\n--- ベストチェックポイント ({best_path}) を評価中 ---")
        best_model = SAC.load(best_path)
        best_report = evaluate_universal(best_model, preset_ids, eval_yaws, replay_dir)
        if best_report["overallWinRate"] < final_report["overallWinRate"]:
            # Re-export replays from the stronger final model
            evaluate_universal(model, preset_ids, eval_yaws, replay_dir)
            report = final_report
        else:
            # Copy best checkpoint to main model path as well so default path is always best
            best_model.save(model_path)
            report = best_report
    else:
        report = final_report
    report_path = out_dir / f"sac_universal_{args.presets.replace(',', '_')}_report.json"
    report_path.write_text(json.dumps(report, indent=2, ensure_ascii=False))
    print(f"評価レポート保存先: {report_path}")


if __name__ == "__main__":
    main()
