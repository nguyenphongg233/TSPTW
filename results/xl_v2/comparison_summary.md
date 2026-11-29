# TSPTW Benchmark Comparison Summary

Generated at: `2026-11-29 07:47:14` | Output dir: `results/xl_v2`

## AFG (50 instances)

| Solver | Evaluated | Feasible | <= Ref/BKS | Avg Gap (%) | Avg TTB (s) | Avg Peak RAM (MB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `alns_v2_60s` | 50 | 50/50 | 50/50 | -0.0001% | 0.22s | 3.23 |
| `alns_v1_60s` | 50 | 50/50 | 47/50 | +0.0008% | 2.54s | – |
| `gvns_60s` | 50 | 50/50 | 49/50 | +0.0001% | 1.35s | – |

**Head-to-Head (`alns_v2_60s` vs `alns_v1_60s`)**: Win=3, Tie=47, Loss=0

| Instance | `alns_v1_60s` | `alns_v2_60s` | Ref/BKS | Outcome |
| --- | ---: | ---: | ---: | --- |
| `rbg193` | 12536 | 12535 | 12535 | **WIN** |
| `rbg233` | 14994 | 14992 | 14992 | **WIN** |
| `rbg233.2` | 14495 | 14491 | 14492 | **WIN** |

## SilvaUrrutia (125 instances)

| Solver | Evaluated | Feasible | <= Ref/BKS | Avg Gap (%) | Avg TTB (s) | Avg Peak RAM (MB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `alns_v1_60s` | 125 | 125/125 | 125/125 | -0.0002% | 1.01s | – |
| `gvns_60s` | 125 | 125/125 | 118/125 | +0.0031% | 2.85s | – |

## Dumas (135 instances)

| Solver | Evaluated | Feasible | <= Ref/BKS | Avg Gap (%) | Avg TTB (s) | Avg Peak RAM (MB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `alns_v1_60s` | 135 | 135/135 | 135/135 | +0.0000% | 0.01s | – |
| `gvns_60s` | 135 | 135/135 | 135/135 | +0.0000% | 0.01s | – |

## GendreauDumasExtended (130 instances)

| Solver | Evaluated | Feasible | <= Ref/BKS | Avg Gap (%) | Avg TTB (s) | Avg Peak RAM (MB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `alns_v1_60s` | 130 | 130/130 | 130/130 | +0.0000% | 0.39s | – |
| `gvns_60s` | 130 | 130/130 | 130/130 | +0.0000% | 0.12s | – |

## OhlmannThomas (25 instances)

| Solver | Evaluated | Feasible | <= Ref/BKS | Avg Gap (%) | Avg TTB (s) | Avg Peak RAM (MB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `alns_v1_60s` | 25 | 25/25 | 25/25 | +0.0000% | 1.90s | – |
| `gvns_60s` | 25 | 25/25 | 25/25 | +0.0000% | 0.28s | – |

## Generated_N1000 (15 instances)

| Solver | Evaluated | Feasible | <= Ref/BKS | Avg Gap (%) | Avg TTB (s) | Avg Peak RAM (MB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `alns_v2_60s` | 15 | 14/15 | 14/15 | -9.5013% | 3.60s | 10.18 |
| `alns_v1_60s` | 15 | 15/15 | 15/15 | -10.3810% | 13.91s | – |
| `gvns_60s` | 15 | 10/15 | 10/15 | -8.3788% | 10.47s | – |
| `cpsat_60s` | 15 | 0/15 | 0/15 | +0.0000% | 0.00s | – |

**Head-to-Head (`alns_v2_60s` vs `alns_v1_60s`)**: Win=0, Tie=13, Loss=2

| Instance | `alns_v1_60s` | `alns_v2_60s` | Ref/BKS | Outcome |
| --- | ---: | ---: | ---: | --- |
| `n1000_wide_03` | 46561 | INFEAS | 60222 | **LOSS** |
| `n1000_wide_04` | 45492 | 45500 | 60452 | **LOSS** |

## Generated_Other (60 instances)

| Solver | Evaluated | Feasible | <= Ref/BKS | Avg Gap (%) | Avg TTB (s) | Avg Peak RAM (MB) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `alns_v1_60s` | 60 | 60/60 | 60/60 | -5.7633% | 1.35s | – |
| `gvns_60s` | 60 | 60/60 | 60/60 | -5.7326% | 3.35s | – |
| `cpsat_60s` | 60 | 45/60 | 45/60 | -1.7306% | 12.49s | – |

