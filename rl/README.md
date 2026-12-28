# RIGLAB 強化学習・攻略探索（Phase 1 & Phase 2）

## Phase 1: 高速並列タイミング最適化（Node.js）
環境構築不要ですぐに実行できます。

```bash
# プリセット一覧を表示
npm run search -- --list

# 任意のプリセットで攻略マップ＋最安定解を探索
npm run search -- --preset single
npm run search -- --preset d-ring-slope

# 毎回リングの向きが変わる条件でのロバスト解を探索
npm run search -- --preset single --random-yaw
```

出力された `UI再生用JSON` をブラウザー右上の **「▶ タイミング再生」** に貼り付けると、3Dで最適手を観察できます。

---

## Phase 2: リアルタイム強化学習（Python + Gymnasium + PPO）

### 1. Python 仮想環境のセットアップ（`uv` 推奨）
```bash
uv venv rl/.venv --python 3.11
uv pip install --python rl/.venv/bin/python -r rl/requirements.txt
```

### 2. PPO 学習の実行
```bash
# 基本学習（4並列ワーカー・6万ステップ）
rl/.venv/bin/python rl/train_ppo.py --preset single --timesteps 60000 --n-envs 4

# 3段階カリキュラム学習（固定向き → 全向きランダム → フルドメインランダマイゼーション）
rl/.venv/bin/python rl/train_ppo.py --preset d-ring-slope --curriculum --timesteps 120000 --n-envs 4

# 学習済みモデルの評価
rl/.venv/bin/python rl/train_ppo.py --preset single --eval-only rl/models/ppo_single.zip --eval-episodes 30
```
