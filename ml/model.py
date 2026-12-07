import torch
from torch import nn

from ml.data_engine import CLASSES

DEFAULT_CONFIG = dict(vocab_size=2048, length=72, width=384, heads=6, layers=5, expansion=4, dropout=0.08)


class EncoderBlock(nn.Module):
    def __init__(self, width, heads, expansion, dropout):
        super().__init__()
        self.heads = heads
        self.head_size = width // heads
        self.norm1 = nn.LayerNorm(width)
        self.norm2 = nn.LayerNorm(width)
        self.qkv = nn.Linear(width, width * 3)
        self.mix = nn.Linear(width, width)
        self.ffn = nn.Sequential(nn.Linear(width, width * expansion), nn.GELU(), nn.Linear(width * expansion, width))
        self.drop = nn.Dropout(dropout)

    def forward(self, x, keep):
        n, length, width = x.shape
        qkv = self.qkv(self.norm1(x)).reshape(n, length, 3, self.heads, self.head_size)
        q, k, v = qkv.permute(2, 0, 3, 1, 4).unbind(0)
        scores = (q @ k.transpose(-1, -2)) * (self.head_size ** -0.5)
        weights = self.drop(scores.masked_fill(~keep[:, None, None, :], -1e4).softmax(-1))
        context = (weights @ v).transpose(1, 2).reshape(n, length, width)
        x = x + self.drop(self.mix(context))
        return x + self.drop(self.ffn(self.norm2(x)))


class TideEncoder(nn.Module):
    def __init__(self, vocab_size, length, width, heads, layers, expansion, dropout):
        super().__init__()
        if width % heads:
            raise ValueError('Model width must be a multiple of attention heads')
        self.embedding = nn.Embedding(vocab_size, width, padding_idx=0)
        self.position = nn.Parameter(torch.empty(1, length, width))
        self.blocks = nn.ModuleList(EncoderBlock(width, heads, expansion, dropout) for _ in range(layers))
        self.final = nn.LayerNorm(width)
        self.readouts = nn.ModuleList(nn.Linear(width, len(labels)) for labels in CLASSES)
        self.apply(self.initialize)
        nn.init.normal_(self.position, std=0.02)
        with torch.no_grad():
            self.embedding.weight[0].zero_()

    @staticmethod
    def initialize(module):
        if isinstance(module, (nn.Embedding, nn.Linear)):
            nn.init.normal_(module.weight, std=0.02)
            if isinstance(module, nn.Linear) and module.bias is not None:
                nn.init.zeros_(module.bias)

    def forward(self, input_ids):
        keep = input_ids != 0
        x = self.embedding(input_ids) + self.position[:, :input_ids.shape[1]]
        for block in self.blocks:
            x = block(x, keep)
        pooled = self.final(x[:, 0])
        return tuple(readout(pooled) for readout in self.readouts)


class LexicalBaseline(nn.Module):
    def __init__(self, vocab_size):
        super().__init__()
        self.scores = nn.Embedding(vocab_size, sum(map(len, CLASSES)), padding_idx=0)
        nn.init.zeros_(self.scores.weight)

    def forward(self, input_ids):
        scores = self.scores(input_ids).sum(1)
        return scores.split([len(labels) for labels in CLASSES], dim=-1)
