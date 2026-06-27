"""SimpleKT model adapted from pykt-toolkit.

Source: /home/johnsmithlyi/实训设计/references/knowledge_tracing/pykt-toolkit/pykt/models/simplekt.py
Adaptations:
  - Removed training-only code paths (loss helpers, multi-task outputs).
  - Inference-only forward() returns per-step sigmoid probabilities.
  - Uses a device property rather than a module-level global.
  - GPU semaphore is held externally by kt_engine.py.
"""
from __future__ import annotations

import math
from enum import IntEnum

import numpy as np
import torch
import torch.nn.functional as F
from torch import nn
from torch.nn.init import constant_, xavier_uniform_


class Dim(IntEnum):
    batch = 0
    seq = 1
    feature = 2


# ─── Building blocks ────────────────────────────────────────────────────────

class CosinePositionalEmbedding(nn.Module):
    def __init__(self, d_model: int, max_len: int = 512) -> None:
        super().__init__()
        pe = 0.1 * torch.randn(max_len, d_model)
        position = torch.arange(0, max_len).unsqueeze(1).float()
        div_term = torch.exp(
            torch.arange(0, d_model, 2).float() * -(math.log(10000.0) / d_model)
        )
        pe[:, 0::2] = torch.sin(position * div_term)
        pe[:, 1::2] = torch.cos(position * div_term)
        self.weight = nn.Parameter(pe.unsqueeze(0), requires_grad=False)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.weight[:, : x.size(Dim.seq), :]


class MultiHeadAttention(nn.Module):
    def __init__(
        self,
        d_model: int,
        d_feature: int,
        n_heads: int,
        dropout: float,
        kq_same: bool = True,
    ) -> None:
        super().__init__()
        self.d_model = d_model
        self.d_k = d_feature
        self.h = n_heads
        self.kq_same = kq_same

        self.v_linear = nn.Linear(d_model, d_model)
        self.k_linear = nn.Linear(d_model, d_model)
        if not kq_same:
            self.q_linear = nn.Linear(d_model, d_model)
        self.dropout = nn.Dropout(dropout)
        self.out_proj = nn.Linear(d_model, d_model)
        self._reset_parameters()

    def _reset_parameters(self) -> None:
        xavier_uniform_(self.k_linear.weight)
        xavier_uniform_(self.v_linear.weight)
        if not self.kq_same:
            xavier_uniform_(self.q_linear.weight)
        constant_(self.k_linear.bias, 0.0)
        constant_(self.v_linear.bias, 0.0)
        if not self.kq_same:
            constant_(self.q_linear.bias, 0.0)
        constant_(self.out_proj.bias, 0.0)

    def forward(
        self,
        q: torch.Tensor,
        k: torch.Tensor,
        v: torch.Tensor,
        mask: torch.Tensor,
        zero_pad: bool,
    ) -> torch.Tensor:
        bs = q.size(0)
        device = q.device

        k_proj = self.k_linear(k).view(bs, -1, self.h, self.d_k)
        q_proj = (self.k_linear(q) if self.kq_same else self.q_linear(q)).view(
            bs, -1, self.h, self.d_k
        )
        v_proj = self.v_linear(v).view(bs, -1, self.h, self.d_k)

        k_proj = k_proj.transpose(1, 2)
        q_proj = q_proj.transpose(1, 2)
        v_proj = v_proj.transpose(1, 2)

        # Scaled dot-product attention
        scores = torch.matmul(q_proj, k_proj.transpose(-2, -1)) / math.sqrt(self.d_k)
        bs_, head, seqlen, _ = scores.shape
        scores = scores.masked_fill(mask == 0, -1e32)
        scores = F.softmax(scores, dim=-1)
        if zero_pad:
            pad_zero = torch.zeros(bs_, head, 1, seqlen, device=device)
            scores = torch.cat([pad_zero, scores[:, :, 1:, :]], dim=2)
        scores = self.dropout(scores)
        output = torch.matmul(scores, v_proj)

        concat = output.transpose(1, 2).contiguous().view(bs, -1, self.d_model)
        return self.out_proj(concat)


class TransformerLayer(nn.Module):
    def __init__(
        self,
        d_model: int,
        d_feature: int,
        d_ff: int,
        n_heads: int,
        dropout: float,
        kq_same: bool = True,
    ) -> None:
        super().__init__()
        self.masked_attn_head = MultiHeadAttention(
            d_model, d_feature, n_heads, dropout, kq_same=kq_same
        )
        self.layer_norm1 = nn.LayerNorm(d_model)
        self.dropout1 = nn.Dropout(dropout)
        self.linear1 = nn.Linear(d_model, d_ff)
        self.activation = nn.ReLU()
        self.dropout_ff = nn.Dropout(dropout)
        self.linear2 = nn.Linear(d_ff, d_model)
        self.layer_norm2 = nn.LayerNorm(d_model)
        self.dropout2 = nn.Dropout(dropout)

    def forward(
        self,
        mask: int,
        query: torch.Tensor,
        key: torch.Tensor,
        values: torch.Tensor,
        apply_pos: bool = True,
    ) -> torch.Tensor:
        device = query.device
        seqlen = query.size(1)
        nopeek = np.triu(np.ones((1, 1, seqlen, seqlen)), k=mask).astype("uint8")
        src_mask = (torch.from_numpy(nopeek) == 0).to(device)

        query2 = self.masked_attn_head(
            query, key, values, mask=src_mask, zero_pad=(mask == 0)
        )
        query = self.layer_norm1(query + self.dropout1(query2))
        if apply_pos:
            query2 = self.linear2(self.dropout_ff(self.activation(self.linear1(query))))
            query = self.layer_norm2(query + self.dropout2(query2))
        return query


class Architecture(nn.Module):
    def __init__(
        self,
        n_question: int,
        n_blocks: int,
        d_model: int,
        d_feature: int,
        d_ff: int,
        n_heads: int,
        dropout: float,
        kq_same: bool,
        seq_len: int,
    ) -> None:
        super().__init__()
        self.blocks = nn.ModuleList(
            [
                TransformerLayer(
                    d_model=d_model,
                    d_feature=d_feature,
                    d_ff=d_ff,
                    n_heads=n_heads,
                    dropout=dropout,
                    kq_same=kq_same,
                )
                for _ in range(n_blocks)
            ]
        )
        self.position_emb = CosinePositionalEmbedding(d_model=d_model, max_len=seq_len)

    def forward(
        self, q_embed: torch.Tensor, qa_embed: torch.Tensor
    ) -> torch.Tensor:
        q_embed = q_embed + self.position_emb(q_embed)
        qa_embed = qa_embed + self.position_emb(qa_embed)
        x, y = q_embed, qa_embed
        for block in self.blocks:
            x = block(mask=0, query=x, key=x, values=y, apply_pos=True)
        return x


# ─── Main model ─────────────────────────────────────────────────────────────

class SimpleKT(nn.Module):
    """Inference-only SimpleKT model.

    Outputs per-step sigmoid probabilities tensor of shape (batch, seq_len).
    """

    def __init__(
        self,
        n_question: int,
        n_pid: int,
        d_model: int = 128,
        n_blocks: int = 2,
        dropout: float = 0.1,
        d_ff: int = 256,
        num_attn_heads: int = 8,
        seq_len: int = 200,
        kq_same: bool = True,
        final_fc_dim: int = 512,
        final_fc_dim2: int = 256,
    ) -> None:
        super().__init__()
        self.n_question = n_question
        self.n_pid = n_pid

        embed_l = d_model
        # Concept embeddings
        self.q_embed = nn.Embedding(n_question + 1, embed_l)
        # Response embeddings (correct / incorrect)
        self.qa_embed = nn.Embedding(2, embed_l)

        # Optional question-difficulty components
        if n_pid > 0:
            self.difficult_param = nn.Embedding(n_pid + 1, embed_l)
            self.q_embed_diff = nn.Embedding(n_question + 1, embed_l)
            nn.init.constant_(self.difficult_param.weight, 0.0)

        self.arch = Architecture(
            n_question=n_question,
            n_blocks=n_blocks,
            d_model=d_model,
            d_feature=d_model // num_attn_heads,
            d_ff=d_ff,
            n_heads=num_attn_heads,
            dropout=dropout,
            kq_same=kq_same,
            seq_len=seq_len,
        )

        self.out = nn.Sequential(
            nn.Linear(d_model + embed_l, final_fc_dim),
            nn.ReLU(),
            nn.Dropout(dropout),
            nn.Linear(final_fc_dim, final_fc_dim2),
            nn.ReLU(),
            nn.Dropout(dropout),
            nn.Linear(final_fc_dim2, 1),
        )

    @torch.no_grad()
    def forward(
        self,
        concept_ids: torch.Tensor,   # (batch, seq_len)  long
        question_ids: torch.Tensor,  # (batch, seq_len)  long
        responses: torch.Tensor,     # (batch, seq_len)  long  {0,1}
    ) -> torch.Tensor:
        """Return (batch, seq_len) tensor of mastery probabilities."""
        target = torch.cat((responses[:, 0:1], responses[:, :-1]), dim=1)

        q_embed = self.q_embed(concept_ids)
        qa_embed = self.qa_embed(target) + q_embed

        if self.n_pid > 0:
            q_diff = self.q_embed_diff(concept_ids)
            pid_emb = self.difficult_param(question_ids)
            q_embed = q_embed + pid_emb * q_diff

        d_output = self.arch(q_embed, qa_embed)
        concat_q = torch.cat([d_output, q_embed], dim=-1)
        preds = torch.sigmoid(self.out(concat_q).squeeze(-1))
        return preds
