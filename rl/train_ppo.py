"""Train and evaluate a PPO agent on the RIGLAB 3D ring-hook claw machine."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Callable

import numpy as np
from stable_baselines3 import PPO
from stable_baselines3.common.callbacks import EvalCallback
from stable_baselines3.common.monitor import Monitor
from stable_baselines3.common.vec_env import DummyVecEnv, SubprocVecEnv

from ring_env import RingClawEnv


def make_env(
    preset: str,
    rank: int,
    seed: int,
    action_mode: str,
    randomize: bool,
    presets: str | None = None,
    dr: dict | None = None,
) -> Callable[[], Monitor]:
    def _init() -> Monitor:
        env = RingClawEnv(
            preset=preset,
            presets=presets,
            action_mode=action_mode,
            randomize=randomize,
            domain_randomization=dr,
            seed=seed + rank * 1000,
        )
        return Monitor(env, info_keywords=("is_success", "peak"))

    return _init


def build_vec_env(
    preset: str,
    n_envs: int,
    seed: int,
    action_mode: str,
    randomize: bool,
    presets: str | None = None,
    dr: dict | None = None,
):
    fns = [make_env(preset, i, seed, action_mode, randomize, presets, dr) for i in range(n_envs)]
    return SubprocVecEnv(fns) if n_envs > 1 else DummyVecEnv(fns)


def evaluate_policy(
    model: PPO,
    preset: str,
    episodes: int = 20,
    action_mode: str = "discrete",
    randomize: bool = False,
    presets: str | None = None,
    seed: int = 999,
) -> dict:
    env = RingClawEnv(preset=preset, presets=presets, action_mode=action_mode, randomize=randomize, seed=seed)
    wins = 0
    rewards = []
    peaks = []
    try:
        for ep in range(episodes):
            obs, _ = env.reset(seed=seed + ep)
            done = False
            ep_rew = 0.0
            last_info = {}
            while not done:
                action, _ = model.predict(obs, deterministic=True)
                obs, rew, term, trunc, last_info = env.step(action)
                ep_rew += rew
                done = term or trunc
            if last_info.get("is_success"):
                wins += 1
            rewards.append(ep_rew)
            peaks.append(float(last_info.get("peak", 0.0)))
    finally:
        env.close()
    return {
        "preset": preset,
        "episodes": episodes,
        "win_rate": round(100.0 * wins / max(1, episodes), 1),
        "mean_reward": round(float(np.mean(rewards)), 3),
        "mean_peak_mm": round(float(np.mean(peaks)) * 100.0, 1),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Train PPO on RIGLAB RingClawEnv")
    parser.add_argument("--preset", default="single", help="Single preset ID from presets.js")
    parser.add_argument("--presets", default=None, help="Multi-preset mode: 'diverse', 'all', or comma-separated IDs")
    parser.add_argument("--timesteps", type=int, default=60_000, help="Total training steps")
    parser.add_argument("--n-envs", type=int, default=4, help="Parallel simulation workers")
    parser.add_argument("--action-mode", choices=["discrete", "continuous"], default="discrete")
    parser.add_argument("--randomize", action="store_true", help="Enable full domain randomization")
    parser.add_argument("--curriculum", action="store_true", help="3-stage curriculum (fixed -> yaw -> full DR)")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--out-dir", default="rl/models", help="Directory to save trained models")
    parser.add_argument("--eval-only", default=None, help="Path to saved model .zip for evaluation")
    parser.add_argument("--eval-episodes", type=int, default=20)
    args = parser.parse_args()

    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    run_tag = f"multi_{args.presets}" if args.presets else args.preset

    if args.eval_only:
        model = PPO.load(args.eval_only)
        stats = evaluate_policy(
            model,
            args.preset,
            episodes=args.eval_episodes,
            action_mode=args.action_mode,
            randomize=args.randomize,
            presets=args.presets,
            seed=args.seed,
        )
        print(json.dumps(stats, indent=2, ensure_ascii=False))
        return

    arch = [256, 256] if args.presets else [128, 128]
    policy_kwargs = dict(net_arch=dict(pi=arch, vf=arch))

    if args.curriculum:
        stages = [
            ("stage1_fixed", False, None, args.timesteps // 3),
            (
                "stage2_yaw",
                True,
                {"damping": 0, "friction": 0, "metalFriction": 0, "speed": 0, "accel": 0, "brakeAccel": 0, "mass": 0, "ringYawDeg": 90, "ringSpinDeg": 12},
                args.timesteps // 3,
            ),
            ("stage3_full_dr", True, None, args.timesteps - 2 * (args.timesteps // 3)),
        ]
    else:
        stages = [("train", args.randomize, None, args.timesteps)]

    model: PPO | None = None
    for stage_name, stage_rand, stage_dr, stage_steps in stages:
        print(f"\n=== PPO {stage_name}: target={run_tag}, steps={stage_steps}, randomize={stage_rand} ===")
        vec_env = build_vec_env(args.preset, args.n_envs, args.seed, args.action_mode, stage_rand, args.presets, stage_dr)
        eval_env = build_vec_env(args.preset, 1, args.seed + 9999, args.action_mode, stage_rand, args.presets, stage_dr)
        try:
            if model is None:
                model = PPO(
                    "MlpPolicy",
                    vec_env,
                    learning_rate=3e-4,
                    n_steps=256,
                    batch_size=64,
                    n_epochs=10,
                    gamma=0.99,
                    gae_lambda=0.95,
                    ent_coef=0.02,
                    policy_kwargs=policy_kwargs,
                    verbose=1,
                    seed=args.seed,
                )
            else:
                model.set_env(vec_env)

            cb = EvalCallback(
                eval_env,
                best_model_save_path=str(out_dir / f"{run_tag}_{stage_name}_best"),
                eval_freq=max(500, stage_steps // (6 * args.n_envs)),
                n_eval_episodes=12 if args.presets else 10,
                deterministic=True,
                verbose=1,
            )
            model.learn(total_timesteps=stage_steps, callback=cb, reset_num_timesteps=False)
        finally:
            vec_env.close()
            eval_env.close()

    assert model is not None
    final_path = out_dir / f"ppo_{run_tag}.zip"
    model.save(final_path)
    print(f"\nSaved trained model to: {final_path}")

    stats = evaluate_policy(
        model,
        args.preset,
        episodes=args.eval_episodes,
        action_mode=args.action_mode,
        randomize=args.randomize or args.curriculum,
        presets=args.presets,
        seed=args.seed + 500,
    )
    print("Final evaluation:", json.dumps(stats, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
