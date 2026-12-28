"""Gymnasium 1-step Contextual Continuous Control environment for RIGLAB.

Given 22D machine + ring + hook features, the agent outputs a 3D continuous action:
  a[0] in [-1, 1] -> offsetX in [-95, +95] mm relative to hook apex
  a[1] in [-1, 1] -> offsetZ in [-95, +95] mm relative to hook apex
  a[2] in [-1, 1] -> waitSec in [0.0, 1.1] s before drop

Each step runs a full 180 Hz Rapier3D physical trial with variable-length wire winch.
"""

from __future__ import annotations

import json
import subprocess
from pathlib import Path
from typing import Any

import gymnasium as gym
import numpy as np
from gymnasium import spaces

BRIDGE_SCRIPT = Path(__file__).resolve().parent / "contextual-bridge.js"


class ContextualRingEnv(gym.Env):
    metadata = {"render_modes": []}

    def __init__(
        self,
        presets: list[str] | str = "diverse",
        randomize_yaw: bool = True,
        randomize_physics: bool = False,
        seed: int = 1,
    ) -> None:
        super().__init__()
        self.presets = presets
        self.randomize_yaw = randomize_yaw
        self.randomize_physics = randomize_physics
        self._seed = seed

        self.observation_space = spaces.Box(
            low=-np.inf, high=np.inf, shape=(25,), dtype=np.float32
        )
        self.action_space = spaces.Box(
            low=np.array([-1.0, -1.0, -1.0], dtype=np.float32),
            high=np.array([1.0, 1.0, 1.0], dtype=np.float32),
            dtype=np.float32,
        )

        self._proc: subprocess.Popen[str] | None = None
        self._start_bridge()

    def _start_bridge(self) -> None:
        self._proc = subprocess.Popen(
            ["node", str(BRIDGE_SCRIPT)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            bufsize=1,
        )
        res = self._rpc(
            {
                "cmd": "init",
                "presets": self.presets,
                "randomizeYaw": self.randomize_yaw,
                "randomizePhysics": self.randomize_physics,
                "seed": self._seed,
            }
        )
        if not res.get("ok"):
            raise RuntimeError(f"Contextual bridge init failed: {res}")

    def _rpc(self, payload: dict[str, Any]) -> dict[str, Any]:
        assert self._proc is not None and self._proc.stdin and self._proc.stdout
        self._proc.stdin.write(json.dumps(payload) + "\n")
        self._proc.stdin.flush()
        line = self._proc.stdout.readline()
        if not line:
            err = self._proc.stderr.read() if self._proc.stderr else ""
            raise RuntimeError(f"Contextual bridge terminated unexpectedly: {err}")
        return json.loads(line)

    def reset(
        self,
        *,
        seed: int | None = None,
        options: dict[str, Any] | None = None,
    ) -> tuple[np.ndarray, dict[str, Any]]:
        super().reset(seed=seed)
        msg: dict[str, Any] = {"cmd": "reset"}
        if seed is not None:
            msg["seed"] = int(seed)
        if options:
            if "preset" in options:
                msg["preset"] = options["preset"]
            if "config" in options:
                msg["config"] = options["config"]
        res = self._rpc(msg)
        if not res.get("ok"):
            raise RuntimeError(f"Contextual bridge reset failed: {res}")
        return np.asarray(res["obs"], dtype=np.float32), res.get("info", {})

    def step(
        self, action: Any, record_inputs: bool = False
    ) -> tuple[np.ndarray, float, bool, bool, dict[str, Any]]:
        arr = np.asarray(action, dtype=np.float32).reshape(-1)
        res = self._rpc(
            {
                "cmd": "step",
                "action": [float(arr[0]), float(arr[1]), float(arr[2])],
                "recordInputs": record_inputs,
            }
        )
        if not res.get("ok"):
            raise RuntimeError(f"Contextual bridge step failed: {res}")
        return (
            np.asarray(res["obs"], dtype=np.float32),
            float(res["reward"]),
            bool(res["terminated"]),
            bool(res["truncated"]),
            res.get("info", {}),
        )

    def close(self) -> None:
        if self._proc is not None:
            try:
                if self._proc.poll() is None and self._proc.stdin:
                    self._proc.stdin.write(json.dumps({"cmd": "close"}) + "\n")
                    self._proc.stdin.flush()
                    self._proc.wait(timeout=2)
            except Exception:
                self._proc.kill()
            finally:
                self._proc = None

    def __del__(self) -> None:
        self.close()
