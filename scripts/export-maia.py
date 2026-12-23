"""Builds public/maia3-5m.onnx: the Maia-3 5M graph without its weights.

The graph points at byte offsets inside the original checkpoint (maia3-5m.pt),
so the weights are downloaded from the authors and never stored in this repository.
Needed only when the checkpoint or the graph changes:

    pip install torch onnx onnxruntime onnxscript python-chess
    git clone https://github.com/CSSLab/maia3
    python scripts/export-maia.py path/to/maia3 path/to/maia3-5m.pt

It also writes tests/maia-reference.json with answers of the original PyTorch model.
"""

import json
import math
import sys
import zipfile
from collections import deque
from pathlib import Path
from types import SimpleNamespace

import onnx
import torch

maia_repo, checkpoint = Path(sys.argv[1]), Path(sys.argv[2])
sys.path.insert(0, str(maia_repo))
import chess  # noqa: E402
from maia3.dataset import get_historical_tokens, get_legal_moves_mask, tokenize_board  # noqa: E402
from maia3.model_registry import resolve_model_spec  # noqa: E402
from maia3.uci import load_model  # noqa: E402
from maia3.utils import get_all_possible_moves, mirror_move  # noqa: E402

root = Path(__file__).resolve().parent.parent
target = root / "public" / "maia3-5m.onnx"

cfg = SimpleNamespace(**resolve_model_spec("maia3-5m").config, device="cpu", checkpoint_path=str(checkpoint))
model = load_model(cfg)


def rms_norm(self, x):
    eps = self.eps if self.eps is not None else torch.finfo(x.dtype).eps
    return x * torch.rsqrt(x.pow(2).mean(-1, keepdim=True) + eps) * self.weight


class PolicyAndValue(torch.nn.Module):
    def __init__(self):
        super().__init__()
        self.model = model

    def forward(self, tokens, self_elo, oppo_elo):
        policy, value, _ = self.model(tokens, self_elo, oppo_elo)
        return policy, value


example = (torch.zeros(1, 64, 12 * cfg.history), torch.tensor([1100.0]), torch.tensor([1100.0]))
# The exporter does not know RMSNorm, so it gets the same formula in simple steps.
original_norm = torch.nn.RMSNorm.forward
torch.nn.RMSNorm.forward = rms_norm
torch.onnx.export(
    PolicyAndValue().eval(),
    example,
    str(target),
    input_names=["tokens", "self_elo", "oppo_elo"],
    output_names=["policy", "value"],
    opset_version=17,
    do_constant_folding=False,
    dynamo=False,
)
torch.nn.RMSNorm.forward = original_norm

# Point every weight at its bytes inside the checkpoint, which is an uncompressed zip.
storages = {}
raw = checkpoint.read_bytes()
with zipfile.ZipFile(checkpoint) as archive:
    for info in archive.infolist():
        if "/data/" not in info.filename:
            continue
        assert info.compress_type == zipfile.ZIP_STORED
        header = info.header_offset
        start = header + 30 + int.from_bytes(raw[header + 26 : header + 28], "little") + int.from_bytes(raw[header + 28 : header + 30], "little")
        storages[raw[start : start + info.file_size]] = start

graph = onnx.load(target)
for tensor in graph.graph.initializer:
    data = onnx.numpy_helper.to_array(tensor).tobytes()
    if len(data) < 256:
        continue
    offset = storages[data]
    tensor.ClearField("raw_data")
    tensor.ClearField("float_data")
    tensor.data_location = onnx.TensorProto.EXTERNAL
    for key, value in (("location", checkpoint.name), ("offset", offset), ("length", len(data))):
        tensor.external_data.add(key=key, value=str(value))
onnx.save(graph, target)
print(f"{target}: {target.stat().st_size} bytes")

# Reference answers for the TypeScript port.
moves = get_all_possible_moves()
index = {move: i for i, move in enumerate(moves)}
cases = [
    ("", 1100, 1100),
    ("e2e4", 1100, 1500),
    ("e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 d2d4 e5d4 e1g1 f6e4", 1100, 1100),
    ("d2d4 d7d5 c1f4 g8f6 e2e3 c7c5 c2c3 b8c6 g1f3", 1900, 1100),
    ("a2a4 b7b5 a4b5 a7a6 b5a6 c8b7 a6b7 h7h6", 1100, 1100),
]
reference = []
with torch.no_grad():
    for line, self_elo, oppo_elo in cases:
        board = chess.Board()
        history = deque([tokenize_board(board)], maxlen=cfg.history)
        fens = [board.fen(en_passant="fen")]
        for move in line.split():
            board.push_uci(move)
            history.append(tokenize_board(board))
            fens.append(board.fen(en_passant="fen"))
        tokens = get_historical_tokens(history, cfg, 0.0, 0.0, 0.0, 0.0).unsqueeze(0)
        policy, value = PolicyAndValue()(tokens, torch.tensor([self_elo]), torch.tensor([oppo_elo]))
        logits = policy[0].masked_fill(~get_legal_moves_mask(board, index), -math.inf)
        top = torch.topk(torch.softmax(logits, -1), 5)
        loss, draw, win = torch.softmax(value[0], -1).tolist()
        reference.append(
            {
                "fens": fens,
                "self": self_elo,
                "opponent": oppo_elo,
                "top": [
                    [moves[i] if board.turn else mirror_move(moves[i]), round(p, 5)]
                    for p, i in zip(top.values.tolist(), top.indices.tolist())
                ],
                "result": {"win": round(win, 5), "draw": round(draw, 5), "loss": round(loss, 5)},
            }
        )
(root / "tests" / "maia-reference.json").write_text(json.dumps(reference, indent=1) + "\n")
