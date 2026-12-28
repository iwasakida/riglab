"""Export a trained Stable-Baselines3 SAC actor MLP to a compact JSON file
for zero-dependency, real-time inference directly in the browser."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
import torch
from stable_baselines3 import SAC


def export_sac_actor(model_path: str, out_path: str) -> None:
    model = SAC.load(model_path, device="cpu")
    actor = model.actor
    actor.eval()

    layers = []
    # Extract Linear layers from latent_pi (MLP trunk) + mu (deterministic mean head)
    for module in actor.latent_pi:
        if isinstance(module, torch.nn.Linear):
            layers.append(
                {
                    "w": np.round(module.weight.detach().cpu().numpy(), 4).tolist(),
                    "b": np.round(module.bias.detach().cpu().numpy(), 4).tolist(),
                    "act": "relu",
                }
            )
    mu = actor.mu
    layers.append(
        {
            "w": np.round(mu.weight.detach().cpu().numpy(), 4).tolist(),
            "b": np.round(mu.bias.detach().cpu().numpy(), 4).tolist(),
            "act": "tanh",
        }
    )

    obs_dim = int(model.observation_space.shape[0])
    # Numerical sanity check against SB3 deterministic predict()
    rng = np.random.default_rng(0)
    test_obs = rng.uniform(-0.5, 0.5, size=(1, obs_dim)).astype(np.float32)
    sb3_act, _ = model.predict(test_obs, deterministic=True)

    x = test_obs[0].astype(np.float64)
    for layer in layers:
        w = np.asarray(layer["w"], dtype=np.float64)
        b = np.asarray(layer["b"], dtype=np.float64)
        x = w @ x + b
        if layer["act"] == "relu":
            x = np.maximum(0.0, x)
        elif layer["act"] == "tanh":
            x = np.tanh(x)
    max_err = float(np.max(np.abs(x - sb3_act[0])))
    assert max_err < 5e-4, f"Export mismatch: max_err={max_err}"

    payload = {
        "format": "riglab-sac-actor-v1",
        "sourceModel": str(model_path),
        "obsDim": obs_dim,
        "actionDim": 3,
        "layers": layers,
        "testObs": np.round(test_obs[0], 6).tolist(),
        "testAction": np.round(sb3_act[0], 6).tolist(),
    }
    out = Path(out_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(payload, separators=(",", ":")))
    size_kb = out.stat().st_size / 1024.0
    print(f"Exported SAC actor to {out} ({size_kb:.1f} KB, max_err={max_err:.2e})")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", default="rl/models/sac_universal_all.zip")
    parser.add_argument("--out", default="public/ai-policy.json")
    args = parser.parse_args()
    export_sac_actor(args.model, args.out)
